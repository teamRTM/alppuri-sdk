// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검사 실행 — 규칙 카탈로그 순회와 로그 조립.
 *
 * 다섯 가지가 계약이다.
 * 1. **규칙 목록은 카탈로그가 정한다.** `rulesEvaluatedBy('local')` 이 실행 목록이고, 이 파일에
 *    규칙 번호를 다시 나열하지 않는다. 카탈로그에 규칙이 늘면 `RULE_EVALUATORS` 가 컴파일
 *    시점에 누락을 잡는다(`Record<RuleId, ...>` 전수 대입).
 * 2. **`evaluatedBy: server` 4건은 `server_only`** 로 남긴다. 로컬이 "검사했다"고 위장하지
 *    않는 것이 이 표기의 존재 이유다. `ScannerPort` 를 주입하면 R10 만 실제로 실행된다.
 * 3. **pass 도 남긴다.** 실행한 규칙 중 fail 이 없는 것은 `status: pass` 로 로그에 들어간다 —
 *    무엇을 검사했는지가 로그 자체로 드러나야 서버 재검이 대조할 수 있다.
 * 4. **사각지대는 pass 가 아니다.** 사각지대에는 **축이 둘**이고 규칙마다 어느 축을 읽어야
 *    하는지가 다르다(`RULE_BLIND_AXES`). 원문 스캔 축(`raw`)에 구멍이 있으면 원문 스캔에
 *    의존하는 규칙이, 정본 선언 축(`declaration`)에 구멍이 있으면 선언을 파싱해야 판정하는
 *    규칙이 `pass` 대신 `server_only` 다. 축을 하나로 뭉치면 한쪽이 반드시 새는데, 실제로
 *    **선언 축이 판정에 전혀 연결되지 않아** 8MiB 넘는 `manifest.json` 하나만 둔 대상이
 *    정본을 한 번도 파싱하지 않고 `verdict: pass` 와 exit 0 을 받았다.
 * 5. **읽어 보지 못한 것과 읽어 봤더니 어긋난 것을 가른다.** 파싱에 실패한 `.json`(malformed)은
 *    R01 **fail** 이다 — 읽었고 JSON 이 아니었다. 반면 크기 초과나 읽기 실패로 **한 번도 읽지
 *    못한** `.json` 은 `server_only` 다: 이 지점이 판정하지 못했다는 사실만 참이다.
 *    이 갈래를 fail 로 올리면 **읽지 못한 파일 하나가 대상 전체를 영구히 거부**시킨다(서버
 *    게이트에서는 그 repo 의 모든 다음 커밋이 막히고, 파일을 지우는 것도 커밋이라 회복 경로가
 *    없다). `server_only` 는 커밋을 막지 않는 대신 **규격 통과 주장도 막는다**(4번의 축 승격이
 *    문서 의존 규칙 전부를 `pass` 에서 끌어내린다).
 * 6. **결정성.** 마지막에 `dedupeFindings` 를 거쳐 (ruleId, path, pointer) 순으로 닫는다.
 *
 * pass 판정은 개별 검사기의 결과가 아니라 **전체 fail 집합**을 보고 낸다. R01 검사기가 오류
 * 위치에 따라 R02, R03 으로 귀속시키기 때문이다(같은 규칙에 pass 와 fail 이 동시에 나오면 안 된다).
 */
import type { RepoKind, Rule, RuleId, StandardBundle } from '@alppuri/standards';
import {
  artifactRepoKind,
  declarationRepoKind,
  isManifestV0File,
  RULES,
  rulesEvaluatedBy,
  STANDARD_BUNDLES,
} from '@alppuri/standards';

import { checkChaining } from './checks/chaining/index.js';
import { checkLabels } from './checks/labels.js';
import { checkLicense } from './checks/license.js';
import { checkManifestRefs } from './checks/manifest-refs.js';
import { checkManifestV0, checkStandardDeclared, validManifestV0 } from './checks/manifest-v0.js';
import { checkMandatoryInterfaces } from './checks/mandatory-interfaces.js';
import { checkMetaInvariant } from './checks/meta-invariant.js';
import { checkPii } from './checks/pii.js';
import { checkSchema } from './checks/schema-check.js';
import { checkSecrets } from './checks/secrets.js';
import { checkStandardFit } from './checks/standard-fit.js';
import type { ScanOptions } from './checks/text-scan.js';
import { scanSkips } from './checks/text-scan.js';
import {
  checkCoverageBoundary,
  checkDataQualityRecord,
  checkDocumentFormat,
  checkMetricAlignment,
  checkSemanticId,
  checkVocabulary,
} from './checks/warnings.js';
import type { TargetDocument } from './documents.js';
import { isManifestDocument, isRecord, parseTargetDocuments } from './documents.js';
import type { Finding } from './findings.js';
import {
  compareStrings,
  dedupeFindings,
  makeFinding,
  redactPath,
  redactRevision,
} from './findings.js';
import type { LogFileEntry, LogRepoType, LogTarget, ValidationLog } from './log-format.js';
import { serializeLog } from './log-format.js';
import { LOG_FILES_MAX_ITEMS, LOG_FINDINGS_MAX_ITEMS } from './log-schema.js';
import type { FileSource, ScannerPort, ScanSkip } from './ports.js';
import { recordedStandardVersionOf } from './standard-version.js';
import { attemptFileAccess } from './ports.js';

/**
 * 대상 repo 의 정본 좌표(허브만 안다). `declarationRequired` 는 소유 org 의 "선언 필수" 설정이고 줄 때만
 * 선언 필수 org 의 v0 은퇴(M01 `manifest-v0-retired`)를 판정한다.
 */
export type RepoContext = {
  readonly kind: RepoKind;
  readonly namespace: string;
  readonly declarationRequired?: boolean;
};

export type RunInput = {
  readonly files: FileSource;
  /** 미주입이면 R10 은 `server_only` 로 남는다. */
  readonly scanner?: ScannerPort;
  /** 검사 시점 리비전 식별자. 알 수 없으면 빈 문자열. */
  readonly revision?: string;
  /** 원문 스캔 상한(바이트). 미주입이면 `SCAN_MAX_BYTES`. 경계 검증을 위해 주입 가능하다. */
  readonly scanMaxBytes?: number;
  /** 로그에 실을 파일 항목 수 상한. 미주입이면 `FILES_MAX_ITEMS`. 경계 검증을 위해 주입 가능하다. */
  readonly maxFiles?: number;
  /**
   * 대상 repo 의 종류와 namespace. **허브만 안다**(로컬 SDK 는 미주입). 주면 v0 선언의 `kind` 와
   * `owner` 를 repo 와 대조한다(M01). 값은 호출자 쪽 정본(repo 행)에서 와야 한다 — 선언에서
   * 읽은 값을 다시 넣으면 대조가 항등이 된다.
   */
  readonly repo?: RepoContext;
  /**
   * 판정에 쓰는 표준 번들. 미주입이면 검증기가 싣은 번들(`STANDARD_BUNDLES`)이다 — 발행 전후 갈래를
   * 실린 번들을 바꾸지 않고 시험하려고 주입할 수 있다(M01 v0 은퇴, M03 표준 적합).
   */
  readonly standardBundles?: readonly StandardBundle[];
};

/**
 * 로그에 실을 파일 항목 수 상한. **로그 스키마의 `maxItems` 와 같은 상수다** — 두 벌로 적으면
 * 어긋나서, 파일이 더 많은 대상에서 자기 발행 스키마를 어기는 로그가 나온다.
 */
export const FILES_MAX_ITEMS = LOG_FILES_MAX_ITEMS;

/**
 * 로그에 실을 findings 수 상한. **로그 스키마의 `maxItems` 와 같은 상수다** — 두 벌로 적으면
 * 어긋나서, 검출이 더 많은 대상에서 자기 발행 스키마를 어기는 로그가 나온다.
 */
export const FINDINGS_MAX_ITEMS = LOG_FINDINGS_MAX_ITEMS;

export type RuleContext = {
  readonly files: FileSource;
  readonly documents: readonly TargetDocument[];
  /** JSON 으로 읽히지 않은 `.json` 경로. 본문은 담지 않는다. */
  readonly malformed: readonly string[];
  readonly scanner: ScannerPort | undefined;
  /**
   * 원문을 온전히 스캔하지 못한 파일과 사유(경로 순). **판정과 로그가 같은 값을 본다** —
   * 로그의 파일 항목이 이 사유를 싣고, 같은 목록이 `raw` 축 승격을 정한다.
   */
  readonly rawSkips: readonly ScanSkip[];
  /**
   * 읽지 못한 정본 선언(`.json`)과 사유(경로 순). `rawSkips` 와 **따로 둔다** — 축을 합치면
   * "바이너리 가중치 파일 1개"와 "정본 선언을 못 읽음"이 같은 값이 되어, 선언을 한 번도 파싱하지
   * 못한 대상이 문서 의존 규칙에서 `pass` 를 받는다.
   */
  readonly unreadable: readonly ScanSkip[];
  /** 원문 스캔 상한(바이트). 미주입이면 검사기 기본값. */
  readonly scanMaxBytes?: number;
  /** 로그에 실을 파일 항목 수 상한. 미주입이면 `FILES_MAX_ITEMS`. */
  readonly maxFiles?: number;
  /** 대상 repo 의 종류와 namespace(허브만 준다). */
  readonly repo?: RepoContext;
  /** 판정에 쓰는 표준 번들(실행 입력 그대로). */
  readonly standardBundles: readonly StandardBundle[];
};

/** 원문 스캔 옵션. `exactOptionalPropertyTypes` 때문에 미주입을 값으로 흘리지 않는다. */
const scanOptions = (context: RuleContext): ScanOptions =>
  context.scanMaxBytes === undefined ? {} : { maxBytes: context.scanMaxBytes };

export type RuleEvaluator = (context: RuleContext) => readonly Finding[];

const perDocument =
  (check: (document: TargetDocument) => readonly Finding[]): RuleEvaluator =>
  (context) =>
    context.documents.flatMap((document) => check(document));

/**
 * 파싱 실패한 `.json` 은 스키마 검증 이전 단계 실패이므로 R01 이 받는다. 루트 선언 파일
 * (`manifest.json`, `manifest.yaml`)은 제외한다 — 그 자리가 깨지면 선언 문법(M01, 차단)이 받는다.
 */
const malformedJson: RuleEvaluator = (context) =>
  context.malformed
    .filter((path) => !isManifestV0File(path))
    .map((path) => makeFinding('R01', 'fail', { path, detail: { kind: 'json-parse-error' } }));

/** M01 — 선언 문법. repo 종류와 namespace 는 허브가 줄 때만 대조한다. */
const manifestGrammar: RuleEvaluator = (context) =>
  checkManifestV0(
    {
      paths: context.files.list(),
      documents: context.documents,
      malformed: context.malformed,
      ...(context.repo === undefined
        ? {}
        : {
            repoKind: context.repo.kind,
            namespace: context.repo.namespace,
            ...(context.repo.declarationRequired === undefined
              ? {}
              : { declarationRequired: context.repo.declarationRequired }),
          }),
    },
    undefined,
    context.standardBundles,
  );

/**
 * 읽지 못한 `.json` 도 R01 이 받되 **`server_only`** 다 — 스키마 만족을 확인하지 못한 것은 맞지만
 * 그것은 "어긋났다"가 아니라 "보지 못했다"이다. fail 로 올리면 안 되는 이유는 파일 머리말(5번
 * 계약)에 적었다. 이 표기가 곧 사각지대 축(`declaration`)의 근거이기도 하다.
 */
const unreadableDeclarations: RuleEvaluator = (context) =>
  context.unreadable.map((skip) =>
    makeFinding('R01', 'server_only', {
      path: skip.path,
      detail: { kind: 'unreadable-declaration', reason: skip.reason },
    }),
  );

/** R10. 스캐너가 주입됐을 때만 돈다(미주입이면 애초에 실행 목록에 들어가지 않는다). */
const scannerScan: RuleEvaluator = (context) => {
  const scanner = context.scanner;
  if (scanner === undefined) {
    return [];
  }
  return scanner.scan([...context.files.list()].sort()).map((scanFinding) =>
    makeFinding('R10', 'fail', {
      path: scanFinding.path,
      detail: { kind: 'scanner', code: scanFinding.code, severity: scanFinding.severity },
    }),
  );
};

/** 허브 컨텍스트(승인 기록, CLA 대장, 워크스페이스 그래프)가 필요해 로컬에서 돌지 않는다. */
const noLocalEvaluation: RuleEvaluator = () => [];

/** 규칙 → 검사기. `Record<RuleId, ...>` 라서 카탈로그에 규칙이 늘면 컴파일 에러가 된다. */
export const RULE_EVALUATORS: Readonly<Record<RuleId, RuleEvaluator>> = {
  M01: manifestGrammar,
  M02: (context) => checkManifestRefs(validManifestV0(context.documents), context.files.list()),
  M03: (context) => checkStandardFit(context.documents, context.standardBundles),
  M04: (context) => checkStandardDeclared(context.documents),
  R01: (context) => [
    ...malformedJson(context),
    ...unreadableDeclarations(context),
    ...perDocument((d) => checkSchema(d))(context),
  ],
  R02: perDocument(checkMetaInvariant),
  R03: perDocument(checkLabels),
  R04: perDocument(checkMandatoryInterfaces),
  R05: (context) => checkChaining(context.documents),
  R06: (context) => checkSecrets(context.files, context.documents, scanOptions(context)),
  R07: noLocalEvaluation,
  R08: noLocalEvaluation,
  R09: (context) => checkPii(context.files, context.documents, scanOptions(context)),
  R10: scannerScan,
  R11: noLocalEvaluation,
  R12: (context) => checkLicense(context.files, context.documents),
  W13: perDocument(checkSemanticId),
  W14: (context) => checkVocabulary(context.documents),
  W15: (context) => checkDataQualityRecord(context.documents),
  W16: perDocument(checkMetricAlignment),
  W17: (context) => checkDocumentFormat(context.files),
  W18: perDocument(checkCoverageBoundary),
};

const SCANNER_RULE_ID: RuleId = 'R10';

/** 이 실행에서 실제로 판정하는 규칙 목록. 스캐너를 주입하면 R10 이 추가된다. */
export const evaluatedRules = (hasScanner: boolean): readonly Rule[] => [
  ...rulesEvaluatedBy('local'),
  ...(hasScanner ? RULES.filter((rule) => rule.id === SCANNER_RULE_ID) : []),
];

/** 판정하지 않고 로그에만 남기는 규칙 목록. */
export const serverOnlyRules = (hasScanner: boolean): readonly Rule[] => {
  const evaluated = new Set(evaluatedRules(hasScanner).map((rule) => rule.id));
  return RULES.filter((rule) => rule.evaluatedBy === 'server' && !evaluated.has(rule.id));
};

/** 사각지대 목록을 경로 순, 경로당 1건으로 합친다(결정성). */
const mergeSkips = (
  first: readonly ScanSkip[],
  second: readonly ScanSkip[],
): readonly ScanSkip[] => {
  const seen = new Set<string>();
  return [...first, ...second]
    .filter((skip) => !seen.has(skip.path) && (seen.add(skip.path), true))
    .sort((left, right) => compareStrings(left.path, right.path));
};

/** 실행 입력 → 규칙 문맥. 대상 문서 파싱과 사각지대 수집은 실행당 한 번만 한다. */
const buildContext = (input: RunInput): RuleContext => {
  const parsed = parseTargetDocuments(input.files);
  const withoutSkips: RuleContext = {
    files: input.files,
    documents: parsed.documents,
    malformed: parsed.malformed,
    scanner: input.scanner,
    rawSkips: [],
    unreadable: parsed.unreadable,
    ...(input.scanMaxBytes === undefined ? {} : { scanMaxBytes: input.scanMaxBytes }),
    ...(input.maxFiles === undefined ? {} : { maxFiles: input.maxFiles }),
    ...(input.repo === undefined ? {} : { repo: input.repo }),
    standardBundles: input.standardBundles ?? STANDARD_BUNDLES,
  };
  return {
    ...withoutSkips,
    rawSkips: scanSkips(input.files, parsed.documents, scanOptions(withoutSkips)),
  };
};

/**
 * 사각지대의 축. **판정에 필요한 입력이 무엇이었는가**로 가른다.
 * - `raw`: 원문을 온전히 못 봤다(크기 초과, 바이너리, 읽기 실패).
 * - `declaration`: 정본 선언(`.json`)을 읽지 못했다.
 */
type BlindAxis = 'raw' | 'declaration';

/**
 * 규칙별로 **판정에 읽어야 하는 축**. 그 축에 사각지대가 있으면 이 지점에서 `pass` 를 주장하지
 * 않는다. `Record<RuleId, ...>` 라 카탈로그에 규칙이 늘면 컴파일 에러가 된다 — 표에서 빠진 규칙은
 * 곧 거짓 `pass` 이므로 누락을 런타임까지 끌고 가지 않는다.
 *
 * 빈 배열은 로컬이 애초에 판정하지 않는 규칙(서버 전용)이거나, 주입된 포트가 판정을 책임지는
 * 규칙(R10)이다.
 */
const RULE_BLIND_AXES: Readonly<Record<RuleId, readonly BlindAxis[]>> = {
  M01: ['declaration'],
  M02: ['declaration'],
  M03: ['declaration'],
  M04: ['declaration'],
  R01: ['declaration'],
  R02: ['declaration'],
  R03: ['declaration'],
  R04: ['declaration'],
  R05: ['declaration'],
  // R06, R09 는 선언의 문자열 잎과 원문 양쪽을 훑는다.
  R06: ['declaration', 'raw'],
  R07: [],
  R08: [],
  R09: ['declaration', 'raw'],
  R10: [],
  R11: [],
  // 선언에서 declared 라이선스를, 원문에서 파일 헤더를 읽는다.
  R12: ['declaration', 'raw'],
  W13: ['declaration'],
  W14: ['declaration'],
  W15: ['declaration'],
  W16: ['declaration'],
  // W17 은 선언이 아니라 `.md` 원문만 본다.
  W17: ['raw'],
  W18: ['declaration'],
};

/** 이 실행에서 구멍이 난 축. */
const blindAxes = (context: RuleContext): ReadonlySet<BlindAxis> =>
  new Set<BlindAxis>([
    ...(context.rawSkips.length > 0 ? (['raw'] as const) : []),
    ...(context.unreadable.length > 0 ? (['declaration'] as const) : []),
  ]);

/**
 * 잘렸다는 표기(규칙당 `server_only` 1건)를 위해 비워 두는 자리. 표기는 규칙마다 최대 1건이므로
 * 규칙 수가 그대로 상한이다.
 */
const TRUNCATION_MARKER_RESERVE = RULES.length;

const isFailure = (finding: Finding): boolean => finding.status === 'fail';

/**
 * 상한을 넘는 findings 를 자른다. 계약이 둘이다.
 *
 * 1. **fail 을 우선 보존한다.** pass 와 server_only 는 "무엇을 검사했는가"이고 fail 은 판정
 *    자체다. 순서를 반대로 두면 검출이 많은 대상에서 정작 실패가 로그 밖으로 밀려난다.
 * 2. **조용히 자르지 않는다.** 잘린 규칙은 `server_only` 로 남긴다 — 이 코드베이스에서
 *    "이 지점에서 판정하지 않았다"를 말하는 표기가 그것이고, 서버 재검이 그 규칙을 다시 본다.
 *    자른 사실이 로그에 없으면 판정 누락이 아무 데도 드러나지 않는다(로컬은 exit 1 이고 서버는
 *    같은 대상에서 더 많은 fail 을 보는데, 그 차이가 위조처럼 보인다).
 *
 * 표기 자리는 **미리 비워 둔다**. 자른 뒤에 더하면 결과가 다시 상한을 넘어 같은 문제가 된다.
 */
const truncateFindings = (findings: readonly Finding[]): readonly Finding[] => {
  if (findings.length <= FINDINGS_MAX_ITEMS) {
    return findings;
  }
  const budget = FINDINGS_MAX_ITEMS - TRUNCATION_MARKER_RESERVE;
  const ordered = [
    ...findings.filter(isFailure),
    ...findings.filter((finding) => !isFailure(finding)),
  ];
  const dropped = new Set(ordered.slice(budget).map((finding) => finding.ruleId));
  return dedupeFindings([
    ...ordered.slice(0, budget),
    ...[...dropped].map((ruleId) => makeFinding(ruleId, 'server_only')),
  ]);
};

/**
 * 규칙 카탈로그를 순회해 findings 를 모은다. 정렬, 중복 제거, **상한 적용**까지 끝난 값을 낸다.
 */
const collectFrom = (context: RuleContext): readonly Finding[] => {
  const evaluated = evaluatedRules(context.scanner !== undefined);
  // 검사기가 **항목별로** 낸 결과(fail 과 항목 단위 `server_only`). 그 규칙은 아래에서 규칙 단위
  // 표기를 다시 붙이지 않는다 — 같은 규칙에 항목 결과와 뭉뚱그린 `pass` 가 함께 남으면 안 된다.
  const reported = evaluated.flatMap((rule) => RULE_EVALUATORS[rule.id](context));
  const reportedRules = new Set(reported.map((finding) => finding.ruleId));
  const blind = blindAxes(context);
  return truncateFindings(
    dedupeFindings([
      ...reported,
      ...evaluated
        .filter((rule) => !reportedRules.has(rule.id))
        .map((rule) =>
          // 사각지대가 있으면 "검사했고 깨끗하다"가 아니라 "이 지점에서 판정하지 않았다"가 참이다.
          makeFinding(
            rule.id,
            RULE_BLIND_AXES[rule.id].some((axis) => blind.has(axis)) ? 'server_only' : 'pass',
          ),
        ),
      ...serverOnlyRules(context.scanner !== undefined).map((rule) =>
        makeFinding(rule.id, 'server_only'),
      ),
    ]),
  );
};

/** 규칙 카탈로그 순회의 공개 진입점. */
export const collectFindings = (input: RunInput): readonly Finding[] =>
  collectFrom(buildContext(input));

/**
 * 대상 종류. v0 선언이 있으면 그 `kind` 가 사는 repo 종류이고, 없으면 정본 선언 파일이 루트에
 * 정확히 한 종류 있을 때 그것이며, 아니면 `unknown` 이다(파일 이름을 추측하지 않는다 — 종류를
 * 잘못 말하는 것보다 모른다고 말하는 것이 낫다).
 */
export const detectRepoType = (
  files: FileSource,
  documents: readonly TargetDocument[] = parseTargetDocuments(files).documents,
): LogRepoType => {
  const v0 = documents.filter(isManifestDocument);
  if (v0.length > 0) {
    const [first] = v0;
    const kind = isRecord(first?.value) ? first.value.kind : undefined;
    return (typeof kind === 'string' ? artifactRepoKind(kind) : undefined) ?? 'unknown';
  }
  const kinds = [
    ...new Set(
      [...files.list()]
        .filter((path) => !path.includes('/'))
        .flatMap((path) => declarationRepoKind(path) ?? []),
    ),
  ].sort();
  const [only, ...rest] = kinds;
  return only !== undefined && rest.length === 0 ? only : 'unknown';
};

/**
 * 검사한 파일 목록. 해시와 크기는 전부 남기고, 온전히 읽지 못한 파일에만 사유 코드를 붙인다 —
 * 판정에 사각지대가 있다는 사실이 로그 자체로 드러나야 서버 재검이 대조할 수 있다.
 *
 * 두 가지가 **생산 측이 자기 발행 스키마를 지키는** 지점이다.
 * 1. 경로도 `redactPath` 를 지난다. 제어 문자를 담은 파일명 하나면 우리가 낸 로그가 우리 스키마의
 *    `pattern` 을 어기고, 서버가 `log_schema_invalid` 로 거부하는데 실패 지점은 로컬
 *    어디에도 보이지 않는다. 사람이 읽는 요약의 위조 통로이기도 하다.
 * 2. 항목 수 상한이 스키마의 `maxItems` 와 **같은 상수**다. 판정(findings)은 모든 파일을 보고
 *    난 뒤이므로, 상한이 걸리는 것은 로그의 목록 표기뿐이다.
 */
const targetFiles = (context: RuleContext): readonly LogFileEntry[] => {
  // 판정과 로그가 **같은 목록**을 본다 — 따로 계산하면 둘이 어긋나 로그가 사각지대를 숨길 수 있다.
  const skipped = new Map(
    mergeSkips(context.rawSkips, context.unreadable).map((skip) => [skip.path, skip.reason]),
  );
  return [...context.files.list()]
    .sort(compareStrings)
    .flatMap((path): readonly LogFileEntry[] => {
      // 목록 조회와 stat 사이에 파일이 사라질 수 있다. 그 한 건으로 런 전체를 죽이지 않는다.
      const meta = attemptFileAccess(() => context.files.stat(path));
      if (!meta.ok) {
        return [];
      }
      const entry = { ...meta.value, path: redactPath(meta.value.path) };
      const reason = skipped.get(path);
      return [reason === undefined ? entry : { ...entry, scanSkipped: reason }];
    })
    .slice(0, context.maxFiles ?? FILES_MAX_ITEMS);
};

/** 검사 1회 = 로그 1건. `summary` 는 findings 에서 계산된다(입력으로 받지 않는다). */
export const runValidation = (input: RunInput): ValidationLog => {
  const context = buildContext(input);
  const target: LogTarget = {
    repoType: detectRepoType(input.files, context.documents),
    // 호출자가 건네는 값이라 경로와 **같은 관문**(길이, 제어 문자)을 지나야 한다 — 안 지나면
    // 300자 태그 이름 하나로 우리 로그가 우리 발행 스키마를 어긴다.
    revision: redactRevision(input.revision ?? ''),
    files: targetFiles(context),
  };
  return serializeLog({
    target,
    findings: collectFrom(context),
    // 판정 기록의 표준 버전은 서버 기록 지점과 같은 함수로 정한다 — 로컬 로그와 서명 보고서가
    // 서버 run 과 다른 이름표(옛 상수)를 달지 않게.
    standardVersion: recordedStandardVersionOf(input.files),
  });
};
