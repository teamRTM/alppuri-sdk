// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `Finding[]` ↔ 결과 로그 직렬화.
 *
 * 외부 SDK 회신 형식의 실물이 나오면 **이 파일 하나만** 바꾸면 되도록, 검사 결과 구조체
 * (`Finding`)와 로그 형식을 분리한다. 검사기는 로그를 모르고, 이 모듈은 검사를 모른다.
 *
 * 역직렬화는 입력 로그를 **신뢰하지 않는다**. 두 겹으로 닫는다.
 * 1. `summary` 는 findings 에서 다시 계산해 덮는다(verdict 만 `pass` 로 고치는 위조가 막힌다).
 * 2. **findings 를 재구성한다.** 입력의 `tc`, `level`, `messageKo` 를 그대로 통과시키지 않고
 *    (ruleId, status, 위치, detail) 만 받아 `makeFinding` 으로 다시 만든다. 그래서 등급과 문구는
 *    규칙 카탈로그에서만 오고, `level` 을 reject→warn 으로 바꿔 verdict 를 위조하는 경로와
 *    공격자가 쓴 `messageKo` 가 허브 화면에 그려지는 경로가 함께 닫힌다. 카탈로그에 없는
 *    `ruleId` 는 사유 코드만 남기고 거부한다.
 *
 * ⚠ 복구할 수 없는 축이 하나 있다: `status`. 그것은 카탈로그에 없는 **판정 결과**이므로 로그만
 * 보고 위조를 가릴 수 없다(fail 을 pass 로 바꾼 로그는 형식상 정상이다). 로그는 업로더의 주장이고,
 * 그 주장의 검증은 **서버가 같은 입력으로 다시 검사해 findings 를 대조하는 것**이다.
 */
import type { JsonSchemaDocument } from '@alppuri/standards';
import { STANDARD_VERSION, standardBundleOfVersion } from '@alppuri/standards';
import { Ajv2020 } from 'ajv/dist/2020.js';

import type { Finding, FindingDetail } from './findings.js';
import { compareStrings, makeFinding, sortFindings, summarize } from './findings.js';
import { canonicalMarkers } from './marker.js';
import type { LOG_REPO_TYPES } from './log-schema.js';
import { LOG_VERSION, VALIDATION_LOG_SCHEMA } from './log-schema.js';
import type { FileMeta, ScanSkipReason } from './ports.js';
import { VALIDATOR_VERSION } from './version.js';

export type LogRepoType = (typeof LOG_REPO_TYPES)[number];

/**
 * 로그의 파일 항목. `FileMeta` 에 **스캔 제외 사유**를 더한 것이다.
 * 해시와 크기는 그대로 남기고, 원문 패턴 검사를 건너뛴 파일만 사유 코드를 갖는다 — 검사 사각지대가
 * 로그에서 드러나야 서버 재검이 "왜 이 파일에는 R06, R09 판정이 없는가"를 대조할 수 있다.
 */
export type LogFileEntry = FileMeta & {
  readonly scanSkipped?: ScanSkipReason;
};

export type LogTarget = {
  readonly repoType: LogRepoType;
  readonly revision: string;
  readonly files: readonly LogFileEntry[];
};

export type ValidationLog = {
  readonly logVersion: typeof LOG_VERSION;
  readonly standardVersion: string;
  readonly validatorVersion: string;
  readonly target: LogTarget;
  readonly summary: ReturnType<typeof summarize>;
  readonly findings: readonly Finding[];
};

/** 로그 경계 오류. 메시지에 로그 본문을 담지 않고 사유 코드와 위치(스키마 경로)만 남긴다. */
export type ValidationLogErrorCode = 'log_json_malformed' | 'log_schema_invalid';

export class ValidationLogError extends Error {
  readonly code: ValidationLogErrorCode;
  /** 스키마 위반 위치(JSON Pointer + 키워드) 목록. 값은 담지 않는다. */
  readonly locations: readonly string[];

  constructor(code: ValidationLogErrorCode, locations: readonly string[] = []) {
    super(`${code}${locations.length > 0 ? `: ${locations.join(', ')}` : ''}`);
    this.name = 'ValidationLogError';
    this.code = code;
    this.locations = locations;
  }
}

let compiled: ((value: unknown) => boolean) | undefined;
let compiledErrors: () => readonly string[] = () => [];

/**
 * 보고하는 위반 위치의 최대 개수. 경계 검증의 목적은 **거부**이고 진단은 부수적이다.
 * 이 상한이 없으면 오류 목록 자체가 증폭 통로가 된다.
 */
const ERROR_LOCATION_LIMIT = 20;

/**
 * 로그 스키마 검증기. 한 번만 컴파일해 재사용한다(원격 조회 없음).
 *
 * `allErrors: false` 인 이유가 성능이 아니라 **가용성**이다. `detail` 이 `kind` 별 20 variant
 * `oneOf` 라서 `allErrors: true` 면 finding 1건이 오류 수십 건을 만들고, 그것을 배열로 모아
 * 메시지까지 조립하면 입력 크기에 초선형으로 커진다(1MB 로그로 30초 CPU 를 쓴다).
 * 신뢰할 수 없는 입력을 받는 지점이라 첫 위반에서 멈추고 위치 목록도 상한을 둔다.
 */
const logValidator = (): ((value: unknown) => boolean) => {
  if (compiled === undefined) {
    const ajv = new Ajv2020({ strict: false, allErrors: false });
    const validate = ajv.compile(VALIDATION_LOG_SCHEMA as unknown as JsonSchemaDocument);
    compiled = validate as (value: unknown) => boolean;
    compiledErrors = (): readonly string[] =>
      (validate.errors ?? [])
        .slice(0, ERROR_LOCATION_LIMIT)
        .map((error) => `${error.instancePath}:${error.keyword}`);
  }
  return compiled;
};

/**
 * `Finding[]` 을 로그로 조립한다. summary 는 여기서도 findings 로부터만 나온다.
 *
 * **발행 경계**이기도 하다 — 좁힘 표기의 판별자를 이 로그 안의 순번으로 다시 매긴다(`marker.ts`
 * 머리말에 이유를 적었다). 순번 매기기는 순서를 보존하므로 정렬은 그대로 유지된다.
 */
export const serializeLog = (input: {
  readonly target: LogTarget;
  readonly findings: readonly Finding[];
  readonly standardVersion?: string;
  readonly validatorVersion?: string;
}): ValidationLog => {
  const findings = sortFindings(input.findings);
  return canonicalMarkers({
    logVersion: LOG_VERSION,
    standardVersion: input.standardVersion ?? STANDARD_VERSION,
    validatorVersion: input.validatorVersion ?? VALIDATOR_VERSION,
    target: {
      repoType: input.target.repoType,
      revision: input.target.revision,
      files: [...input.target.files].sort((left, right) => compareStrings(left.path, right.path)),
    },
    summary: summarize(findings),
    findings,
  });
};

/** 로그 텍스트를 값으로 만든다. 실패는 예외 대신 값으로 받아 cause chain 을 잇지 않는다. */
const safeJsonParse = (
  text: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
};

/**
 * M03 의 등급을 가르는 `standardStatus` 는 로그의 주장을 믿지 않고 검증기가 싣은 번들에서 다시 읽는다.
 * 모르는 버전은 published 로 본다(fail-closed — draft 라고 적어 차단을 참고로 내리는 위조를 닫는다).
 */
const trustedDetail = (detail: FindingDetail): FindingDetail =>
  detail.kind === 'standard-fit'
    ? {
        ...detail,
        standardStatus: standardBundleOfVersion(detail.standardVersion)?.status ?? 'published',
      }
    : detail;

/**
 * findings 를 카탈로그 기준으로 다시 만든다. 입력에서 살아남는 것은 (ruleId, status, path,
 * pointer, detail) 뿐이고, `tc`, `level`, `messageKo` 는 `makeFinding` 이 카탈로그에서 채운다.
 * `detail` 문자열도 노출 규약을 다시 지난다(그 좁힘은 멱등이다).
 */
const rebuildFindings = (findings: readonly Finding[]): readonly Finding[] =>
  findings.map((finding) =>
    makeFinding(finding.ruleId, finding.status, {
      path: finding.path,
      pointer: finding.pointer,
      detail: trustedDetail(finding.detail),
    }),
  );

/** 카탈로그에 없는 `ruleId` 는 형식이 아니라 내용 위반이다. 사유 코드만 남긴다(본문 금지). */
const rebuildOrReject = (findings: readonly Finding[]): readonly Finding[] => {
  try {
    return rebuildFindings(findings);
  } catch {
    throw new ValidationLogError('log_schema_invalid', ['/findings:unknown_rule']);
  }
};

/**
 * 로그를 경계 검증한 뒤 **findings 를 재구성하고 summary 를 재계산해** 정규화한다.
 * 입력의 `summary`, `tc`, `level`, `messageKo` 는 어떤 값이어도 결과에 남지 않는다.
 */
export const parseValidationLog = (value: unknown): ValidationLog => {
  const validate = logValidator();
  if (!validate(value)) {
    throw new ValidationLogError('log_schema_invalid', compiledErrors());
  }
  const log = value as ValidationLog;
  const findings = sortFindings(rebuildOrReject(log.findings));
  // 재구성이 새 좁힘을 만들 수 있으므로(손으로 고친 로그) 발행 경계를 여기서도 지난다. 이미
  // 순번인 표기에는 항등이라 정상 로그의 왕복은 값이 그대로다.
  return canonicalMarkers({
    logVersion: LOG_VERSION,
    standardVersion: log.standardVersion,
    validatorVersion: log.validatorVersion,
    target: log.target,
    summary: summarize(findings),
    findings,
  });
};

/** 로그 텍스트 → 정규화된 로그. JSON 파싱 실패는 사유 코드만 남긴다(본문을 담지 않는다). */
export const parseValidationLogText = (text: string): ValidationLog => {
  const parsed = safeJsonParse(text);
  if (!parsed.ok) {
    throw new ValidationLogError('log_json_malformed');
  }
  return parseValidationLog(parsed.value);
};

/** 서버 재검 대조용 — 로그에서 findings 만 꺼낸다(정렬 보장). */
export const logFindings = (log: ValidationLog): readonly Finding[] => sortFindings(log.findings);

/** 로그가 스키마를 만족하는지. 검증 실패 위치 목록을 준다(값은 담지 않는다). */
export const validationLogViolations = (value: unknown): readonly string[] =>
  logValidator()(value) ? [] : compiledErrors();
