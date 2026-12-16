// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검사 결과 구조체 — `Finding` 과 그 파생값.
 *
 * 세 가지가 계약이다.
 * 1. **문구는 카탈로그에서 온다.** `finding` 을 만드는 유일한 경로가 `makeFinding` 이고, 그것이
 *    `RULES` 에서 `tc`, `level`, `messageKo` 를 끌어온다. 검사기 소스에 사유 문구를 적을 수 없다.
 * 2. **결정성.** 정렬 키는 (ruleId, path, pointer) 이고 그 뒤 detail 직렬화로 완전히 닫는다.
 *    Map, Set 순회 결과를 그대로 내보내지 않고 항상 이 비교자를 거친다. 문자열 비교는 이 파일의
 *    `compareStrings` 하나로 모은다(`localeCompare` 는 이 패키지 어디에도 쓰지 않는다).
 * 3. **verdict 는 파생값.** `computeVerdict(findings)` 가 유일한 출처다 — 로그의 `verdict`
 *    필드를 손으로 고쳐도 재계산이 우선한다. `info`(참고) 등급 실패는 verdict 에 들어가지 않는다.
 *
 * `detail` 에는 사유, 경로, JSON Pointer, 패턴 id 만 담는다. 검사 대상 **본문**이나 검출된
 * 시크릿, 개인정보 **값 자체**는 절대 담지 않는다. 그 계약을 선언이 아니라 **집행**으로 만드는 것이
 * `redactDetailValue` 다 — `makeFinding` 이 유일한 생성 경로이므로 검사기가 무엇을 넣어도 걸러진다.
 */
import type { ProductLevel, Rule, RuleId, RuleLevel, StandardStatus } from '@alppuri/standards';
import { findRuleById, standardFitLevelOf } from '@alppuri/standards';

import { escapePointerSegment, unescapePointerSegment } from './documents.js';
import { isRedactionMarker, redactionMarker } from './marker.js';
import type { ScanSeverity, ScanSkipReason } from './ports.js';
import { isDetectable, isJudgedDetectable } from './scan-patterns.js';

/** 항목별 판정. `server_only` 는 이 지점에서 판정하지 않았다는 뜻이다(실패가 아니다). */
export type FindingStatus = 'pass' | 'fail' | 'server_only';

/** 업로드 전체 판정. 3번째 값은 없다. */
export type Verdict = 'pass' | 'pass_with_warnings' | 'reject';

/**
 * 사유 코드 목록을 데이터로 둔다 — 로그 스키마의 `enum` 이 이 배열에서 나온다.
 * 타입을 배열에서 파생시켜 두 벌(TS 유니온과 JSON 스키마)이 어긋날 수 없게 한다.
 */
export const META_INVARIANT_REASONS = [
  'missing_field',
  'timestamp_outside_window',
  'self_referencing_source',
] as const;

export type MetaInvariantReason = (typeof META_INVARIANT_REASONS)[number];

export const LABEL_REASONS = [
  'undeclared',
  'malformed_label',
  'label_out_of_declared_set',
] as const;

export type LabelReason = (typeof LABEL_REASONS)[number];

export const SIGNATURE_REASONS = ['missing_field', 'frozen_incompatible_change'] as const;

export type SignatureReason = (typeof SIGNATURE_REASONS)[number];

export const PROCESSING_MISMATCH_REASONS = ['unknown_function', 'version_mismatch'] as const;

export type ProcessingMismatchReason = (typeof PROCESSING_MISMATCH_REASONS)[number];

/** M03 표준 적합 사유. */
export const STANDARD_FIT_REASONS = [
  'value-not-in-codelist',
  'deprecated-value',
  'count-below-min',
  'count-above-max',
  'required-missing',
  'integer-out-of-range',
  'wrong-type',
] as const;

export type StandardFitReason = (typeof STANDARD_FIT_REASONS)[number];

/** M03 detail. 값이 없는 자리는 `null` 이다(로그 스키마가 모든 필드를 필수로 둔다). */
export type StandardFitDetail = {
  readonly kind: 'standard-fit';
  readonly reason: StandardFitReason;
  /** 실제로 쓴 표준 버전(`0.1.0`). */
  readonly standardVersion: string;
  readonly standardStatus: StandardStatus;
  readonly codelist: string | null;
  /** 목록 밖 값 또는 폐기 값(노출 규약을 지난다). */
  readonly value: string | null;
  /** 비슷한 목록 값 또는 폐기 대체 값. */
  readonly suggestion: string | null;
  readonly min: number | null;
  readonly max: number | null;
  /** 실제 개수 또는 정수 값. */
  readonly actual: number | null;
};

/** 규칙별 구조체. `kind` 가 분기 축이고 전부 JSON 직렬화 가능하다. */
export type FindingDetail =
  | { readonly kind: 'none' }
  | { readonly kind: 'schema-error'; readonly keyword: string; readonly schemaPath: string }
  | { readonly kind: 'json-parse-error' }
  | { readonly kind: 'manifest-parse-error' }
  | { readonly kind: 'manifest-duplicate' }
  | { readonly kind: 'manifest-required' }
  | { readonly kind: 'manifest-v0-retired' }
  | { readonly kind: 'manifest-kind-mismatch'; readonly repoKind: 'model' | 'dataset' | 'function' }
  | { readonly kind: 'manifest-owner-mismatch' }
  | { readonly kind: 'unknown-manifest-version' }
  | { readonly kind: 'unknown-standard-version' }
  | { readonly kind: 'unknown-codelist'; readonly codelist: string }
  | StandardFitDetail
  | { readonly kind: 'referenced-file-missing'; readonly field: string }
  | { readonly kind: 'unreadable-declaration'; readonly reason: ScanSkipReason }
  | {
      readonly kind: 'meta-invariant';
      readonly reason: MetaInvariantReason;
      readonly field: string;
    }
  | { readonly kind: 'label'; readonly reason: LabelReason; readonly labels: readonly string[] }
  | {
      readonly kind: 'signature';
      readonly functionId: string;
      readonly reason: SignatureReason;
      readonly expectedFields: readonly string[];
      readonly declaredFields: readonly string[];
    }
  | { readonly kind: 'chaining-cycle'; readonly cycle: readonly string[] }
  | { readonly kind: 'chaining-undeclared-path'; readonly from: string; readonly to: string }
  | {
      readonly kind: 'chaining-product-downgrade';
      readonly declaredLevel: ProductLevel;
      readonly computedLevel: ProductLevel;
      readonly sources: readonly string[];
    }
  | {
      readonly kind: 'chaining-processing-mismatch';
      readonly functionId: string;
      readonly version: string;
      readonly reason: ProcessingMismatchReason;
      readonly declaredVersions: readonly string[];
    }
  | {
      readonly kind: 'chaining-lineage';
      readonly sourceUnitId: string;
      readonly missingMetaFields: readonly string[];
      readonly droppedLineage: readonly string[];
    }
  | { readonly kind: 'pattern-match'; readonly patternId: string; readonly occurrences: number }
  | { readonly kind: 'license-undeclared' }
  | {
      readonly kind: 'license-header-mismatch';
      readonly declared: string;
      readonly found: string | null;
    }
  | { readonly kind: 'dependency-direction'; readonly from: string; readonly to: string }
  | { readonly kind: 'scanner'; readonly code: string; readonly severity: ScanSeverity }
  | { readonly kind: 'vocabulary'; readonly found: string; readonly preferred: string }
  | { readonly kind: 'missing-record'; readonly missing: readonly string[] }
  | {
      readonly kind: 'metrics-misaligned';
      readonly task: string;
      readonly misaligned: readonly string[];
    }
  | { readonly kind: 'doc-format'; readonly issues: readonly string[] };

/** 결과 로그 스키마가 허용하는 `detail.kind` 목록. 아래 타입 단언이 누락을 컴파일 에러로 만든다. */
export const FINDING_DETAIL_KINDS = [
  'none',
  'schema-error',
  'json-parse-error',
  'manifest-parse-error',
  'manifest-duplicate',
  'manifest-required',
  'manifest-v0-retired',
  'manifest-kind-mismatch',
  'manifest-owner-mismatch',
  'unknown-manifest-version',
  'unknown-standard-version',
  'unknown-codelist',
  'standard-fit',
  'referenced-file-missing',
  'unreadable-declaration',
  'meta-invariant',
  'label',
  'signature',
  'chaining-cycle',
  'chaining-undeclared-path',
  'chaining-product-downgrade',
  'chaining-processing-mismatch',
  'chaining-lineage',
  'pattern-match',
  'license-undeclared',
  'license-header-mismatch',
  'dependency-direction',
  'scanner',
  'vocabulary',
  'missing-record',
  'metrics-misaligned',
  'doc-format',
] as const;

type MissingDetailKind = Exclude<FindingDetail['kind'], (typeof FINDING_DETAIL_KINDS)[number]>;

/**
 * `FINDING_DETAIL_KINDS` 가 `FindingDetail` 을 전수 덮는다는 컴파일 시점 증거.
 * 새 detail 을 추가하고 배열에 넣지 않으면 이 대입이 타입 에러가 된다.
 */
export const DETAIL_KINDS_COMPLETE: MissingDetailKind extends never ? true : never = true;

export type Finding = {
  readonly ruleId: RuleId;
  /** 적합성 TC 식별자. 리포트는 "조항 위반"이 아니라 "TC 실패"로 말한다. */
  readonly tc: string;
  readonly level: RuleLevel;
  readonly status: FindingStatus;
  /** 규칙 카탈로그의 사유 문구. 이 필드를 직접 채우는 경로는 없다. */
  readonly messageKo: string;
  /** 검사 대상 루트 기준 상대 경로. 대상 전체를 가리키면 빈 문자열. */
  readonly path: string;
  /** RFC 6901 JSON Pointer. 문서 전체를 가리키면 빈 문자열. */
  readonly pointer: string;
  readonly detail: FindingDetail;
};

export class UnknownRuleError extends Error {
  readonly code = 'unknown_rule';

  constructor(ruleId: string) {
    super(`unknown_rule: ${ruleId}`);
    this.name = 'UnknownRuleError';
  }
}

export type FindingInput = {
  readonly path?: string;
  readonly pointer?: string;
  readonly detail?: FindingDetail;
};

/** `detail` 문자열 값의 길이 상한. 로그 스키마의 `maxLength` 가 같은 값을 쓴다. */
export const DETAIL_VALUE_MAX_LENGTH = 64;

/**
 * `detail` 에 원문으로 노출해도 되는 값의 형태.
 *
 * 통과 조건은 **식별자 형태의 짧은 값**이다: 문자, 숫자, 결합 표시와 식별자에 쓰이는 기호 몇 개.
 * 공백, `=`, 인용부호, 제어 문자는 통과하지 못한다. `detail` 의 여러 필드(레이블, 필드 이름,
 * 라이선스 식별자, 모델 id, 지표 이름)는 **검사 대상 문서에서 읽은 문자열**이라, 그대로 실으면
 * R06, R09 가 가려 놓은 시크릿과 개인정보가 다른 규칙을 통해 같은 로그에 평문으로 들어간다. 그
 * 로그는 터미널, CI 로그, 허브에 업로드되어 영구 저장되는 값까지 전파되므로 사후 정리가 불가능하다.
 *
 * 한계는 명시해 둔다: 형태를 지키는 **짧은** 값은 그대로 노출된다(그 값 자체의 검출은 R06, R09 몫).
 * 이 좁힘이 막는 것은 임의 길이, 임의 문자의 본문 조각이 로그로 흘러나가는 통로다.
 */
const DETAIL_SAFE_VALUE = new RegExp(
  `^[\\p{L}\\p{N}\\p{M}#$§./:@_-]{0,${DETAIL_VALUE_MAX_LENGTH}}$`,
  'u',
);

/**
 * 규약을 만족하는 값만 원문으로 남긴다. 관문이 **둘**이다.
 * 1. 형태 — 식별자 형태의 짧은 값인가(임의 길이 본문 조각을 막는다).
 * 2. **검출 형태가 아닌가** — 짧고 얌전해도 AWS 액세스 키, 주민등록번호, 이메일, 토큰 형태면
 *    원문으로 남기지 않는다. 1번만 있으면 정확히 그런 값들이 통과해서, R06, R09 가 가려 놓은 값이
 *    다른 규칙의 `detail` 을 타고 같은 로그에 평문으로 들어간다(그 로그는 허브에 영구 저장된다).
 */
export const redactDetailValue = (value: string): string =>
  isRedactionMarker(value) || (DETAIL_SAFE_VALUE.test(value) && !isDetectable(value))
    ? value
    : redactionMarker(value);

/**
 * 1번 관문(형태)만 적용한다. **2번 관문을 호출자가 더 넓은 문자열에 이미 걸었을 때만** 쓴다 —
 * 그 조건은 `redactPointer` 가 지킨다(거기 근거를 적었다).
 */
const redactShapeOnly = (value: string): string =>
  isRedactionMarker(value) || DETAIL_SAFE_VALUE.test(value) ? value : redactionMarker(value);

/** 내부 출처 값의 길이 상한. 노출 위험이 없으므로 형태는 보지 않고 길이만 막는다. */
export const INTERNAL_VALUE_MAX_LENGTH = 256;

/**
 * 닫힌 어휘 필드의 길이 상한. 실제 SPDX 표현식은 62~73자대에 걸치므로 일반 규약(64)으로는
 * 정상 업로더가 밟는다. 문법으로 받되 길이는 여기서 닫는다.
 */
export const CLOSED_VOCABULARY_MAX_LENGTH = 128;

/**
 * **내부 출처** 필드 — 값이 우리 코드나 우리 스키마에서 생성되므로 검사 대상 원문이 들어올 수 없다.
 * 형태 화이트리스트를 걸면 `#/$defs/.../properties/kind/const` 같은 정당한 값이 버려져 리포트가
 * "무엇이 왜 틀렸는지"를 말하지 못한다(순손실이다). 그래서 길이만 막는다.
 */
const INTERNAL_DETAIL_KEYS: ReadonlySet<string> = new Set([
  'keyword',
  'schemaPath',
  'reason',
  'patternId',
  'code',
  'severity',
  'declaredLevel',
  'computedLevel',
  'expectedFields',
  'missingMetaFields',
  'missing',
  'preferred',
  'issues',
  'field',
]);

/**
 * SPDX 표현식 형태. 라이선스 필드는 `Apache-2.0 WITH LLVM-exception`, `MIT OR Apache-2.0` 처럼
 * **공백을 담은 정당한 값**이 있어서 식별자 형태 화이트리스트로는 통째로 버려진다. 닫힌 문법으로
 * 받고, 문법을 벗어나면 일반 규약으로 떨어뜨린다.
 */
const SPDX_EXPRESSION = /^[A-Za-z0-9.+-]{1,64}(?: (?:WITH|OR|AND) [A-Za-z0-9.+-]{1,64}){0,8}$/;

/** 지표 이름 토큰의 길이 상한. 표준 지표 어휘(`rmse`, `roc_auc`, `iou@0.5`)는 이 안에 다 든다. */
const METRIC_NAME_MAX_LENGTH = 32;

/**
 * 지표 이름 형태 — **ASCII 토큰 하나**다(공백도 유니코드 문자도 없다).
 *
 * `misaligned` 값은 정의상 업로더가 임의로 쓴 문자열이라, 이 자리는 자유 텍스트가 로그로 들어오는
 * 통로다. 지표 이름과 자유 텍스트를 가르는 문법은 존재하지 않으므로(`mean squared` 와
 * `Kim Chulsoo` 는 같은 모양이다) **표준 지표 어휘가 실제로 쓰는 형태만** 남기고 나머지는 전부
 * 좁힌다. 문법을 조금이라도 넓히면 정확히 그 틈으로 개인정보가 나간다 — 공백을 열면
 * `Kim Chulsoo`(이름)와 `123 Teheran-ro Gangnam Seoul`(주소)이, 유니코드 문자를 열면
 * `김철수(담당)` 과 `서울시강남구테헤란로123` 이 원문으로 실린다. 라벨 없는 한국어 이름과 주소는
 * R06, R09 어느 패턴에도 안 걸려 검출 관문(`isDetectable`)도 막지 못한다.
 *
 * 대가는 명시해 둔다: `재현율(macro)`, `top-5 accuracy` 처럼 한국어이거나 공백을 담은 지표
 * 이름은 좁혀진다. 무엇이 어긋난 자리인지는 pointer(`/metrics`)와 `task` 가 여전히 말해 준다.
 */
const METRIC_NAME = new RegExp(
  `^[A-Za-z0-9][A-Za-z0-9()._%@/+-]{0,${String(METRIC_NAME_MAX_LENGTH - 1)}}$`,
);

/**
 * 지표 이름 자리인가. 이 자리에서는 **문법이 유일한 관문**이다 — 문법 밖 값을 일반 규약으로
 * 떨어뜨리면 공백 없는 자유 텍스트(`서울시강남구테헤란로123`)가 식별자 형태를 만족해 통째로
 * 통과한다(다른 자리와 달리 여기서 원문을 살릴 이유가 없다. 값은 업로더가 쓴 임의 문자열이다).
 */
const isMetricNameField = (kind: string, key: string): boolean =>
  kind === 'metrics-misaligned' && key === 'misaligned';

/** 닫힌 어휘로 받는 필드인가. **문법이 아니라 자리**만 본다(상한 계산이 값 없이도 되게 한다). */
const isClosedVocabularyField = (kind: string, key: string): boolean =>
  kind === 'license-header-mismatch' && (key === 'declared' || key === 'found');

/** 닫힌 어휘로 받는 필드. 어휘를 만족하면 원문, 아니면 일반 규약으로 떨어진다. */
const closedVocabulary = (kind: string, key: string, value: string): boolean =>
  isClosedVocabularyField(kind, key) &&
  value.length <= CLOSED_VOCABULARY_MAX_LENGTH &&
  SPDX_EXPRESSION.test(value);

/**
 * `detail` 문자열 필드 하나의 길이 상한. **생산 측 좁힘과 발행 스키마가 함께 읽는 단일 출처**다 —
 * 두 벌로 적으면 로컬이 낸 로그를 서버가 거부하는데 실패 지점이 아무에게도 보이지 않는다.
 */
export const detailStringMaxLength = (kind: string, key: string): number => {
  if (INTERNAL_DETAIL_KEYS.has(key)) {
    return INTERNAL_VALUE_MAX_LENGTH;
  }
  return isClosedVocabularyField(kind, key)
    ? CLOSED_VOCABULARY_MAX_LENGTH
    : DETAIL_VALUE_MAX_LENGTH;
};

/**
 * 출처에 따라 노출 규약을 고른다. 네 계층이다 — 내부 출처(길이만), 지표 이름(문법이 유일한 관문),
 * 닫힌 어휘(문법 통과면 원문, 아니면 일반 규약), 열린 입력(형태 + 검출 형태 배제).
 */
const redactByProvenance = (kind: string, key: string, value: string): string => {
  if (isRedactionMarker(value)) {
    return value;
  }
  if (INTERNAL_DETAIL_KEYS.has(key)) {
    return value.length <= INTERNAL_VALUE_MAX_LENGTH ? value : redactionMarker(value);
  }
  if (isMetricNameField(kind, key)) {
    return METRIC_NAME.test(value) && !isDetectable(value) ? value : redactionMarker(value);
  }
  if (closedVocabulary(kind, key, value) && !isDetectable(value)) {
    return value;
  }
  return redactDetailValue(value);
};

/**
 * `detail` 목록 필드의 항목 수 상한. **생산 측 좁힘과 발행 스키마가 함께 읽는 단일 출처**다.
 *
 * 상한을 스키마에만 두면 항목이 더 많은 대상(예: 규약을 어긴 레이블 2000개)에서 **자기 발행
 * 스키마를 어기는 로그**가 나온다. 로컬은 exit 0 인데 서버 재검이 `log_schema_invalid` 로
 * 거부하므로, 실패 지점이 아무에게도 보이지 않는다.
 */
export const DETAIL_LIST_MAX_ITEMS = 1000;

/**
 * `detail` 에 그대로 남길 수 있는 비문자열 값. `FindingDetail` 의 비문자열 자리는 숫자와 `null`
 * 뿐이다.
 */
const isPlainDetailValue = (value: unknown): boolean =>
  value === null || typeof value === 'number' || typeof value === 'boolean';

/**
 * 형태가 규약 밖인 값이 남기는 자리. **값이 아니라 자리를 남기는 것이 요점**이다 —
 * 함수, `undefined`, symbol 은 `JSON.stringify` 가 **키째로 지우므로**, 그대로 두면 우리 로그가
 * 자기 발행 스키마의 `required` 를 어기고 그 실패는 서버가 거부할 때까지 안 보인다(실측: 어휘 표
 * 조회가 프로토타입 멤버를 집어 `preferred` 가 함수가 됐다). 객체도 문자열 자리에서는 `type` 위반이다.
 */
const UNSUPPORTED_DETAIL_VALUE = redactionMarker('unsupported-detail-value');

const redactDetailField = (kind: string, key: string, value: unknown): unknown => {
  if (typeof value === 'string') {
    return redactByProvenance(kind, key, value);
  }
  if (Array.isArray(value)) {
    return value.slice(0, DETAIL_LIST_MAX_ITEMS).map((item) => redactDetailField(kind, key, item));
  }
  return isPlainDetailValue(value) ? value : UNSUPPORTED_DETAIL_VALUE;
};

/**
 * `detail` 의 모든 문자열 필드를 노출 규약으로 좁힌다. `kind` 는 이 파일이 정한 닫힌 목록이라
 * 그대로 둔다. 새 detail 종류가 늘어도 이 순회가 자동으로 덮으므로 규칙별 누락이 생기지 않는다.
 */
const redactDetail = (detail: FindingDetail): FindingDetail =>
  Object.fromEntries(
    Object.entries(detail).map(([key, value]) => [
      key,
      key === 'kind' ? value : redactDetailField(detail.kind, key, value),
    ]),
  ) as FindingDetail;

/** 경로 표기 상한. 경로는 `detail` 보다 넓은 문자 집합이 필요하지만 길이와 제어 문자는 막는다. */
export const PATH_MAX_LENGTH = 1024;

/**
 * 경로 표기 규약: **제어 문자 금지**, 길이 상한.
 *
 * 제어 문자를 막는 이유가 두 개다. (1) 사람이 읽는 요약에 파일명이 그대로 찍히므로 `ESC[2K`(줄
 * 지우기)와 `ESC[nA`(커서 위로)를 담은 파일명 하나로 **판정 줄을 덮어써 위조**할 수 있다.
 * (2) 로그가 허브 화면으로 렌더링되는 지점에서 같은 값이 injection 이 된다.
 */
const SAFE_PATH = new RegExp(`^[^\\p{C}]{0,${PATH_MAX_LENGTH}}$`, 'u');

/**
 * 파일 경로를 노출 규약으로 좁힌다. 관문이 **둘**이다.
 * 1. 표기 — 제어 문자 금지, 길이 상한.
 * 2. **판정 축의 검출 형태가 아닌가** — 파일 **이름 자체**가 시크릿이나 개인정보인 경우가 있다
 *    (`검사결과_999999-1000002.txt`, `AKIAIOSFODNN7EXAMPLE.md`). 한국 제조 현장에서 파일명에
 *    개인 식별 정보를 넣는 것은 오타가 아니라 흔한 관행이고, 좁히지 않으면 그 값이 로그와
 *    터미널에 원문으로 영구 저장된다(파일명도 R06, R09 의 스캔 축이다).
 *
 * **관문 2 가 `redactPointer` 와 다른 집합을 쓰는 것이 의도다.** 여기서는 판정 축
 * (`isJudgedDetectable`)만 본다 — 경로는 리포트가 "어느 파일인가"를 말하는 **좌표**라, 대응
 * finding 없이 지우면 정보만 사라지고 남는 것이 없다. 노출 전용 형태(이메일, 토큰)까지 넣었을 때
 * 실제로 그 일이 벌어졌다: R06, R09 가 모두 pass 인 파일의 경로가 통째로 좁혀졌고 무관한 W17
 * finding 의 경로까지 지워졌다(어느 것도 설명하는 finding 이 없다). 그래서 **좁혀진 경로마다 그
 * 좁힘을 설명하는 R06, R09 finding 이 같은 로그에 있다**가 참이 되도록 축을 맞춘다.
 *
 * `detail` 값과 pointer 세그먼트는 좌표가 아니라 **문서 내용**이므로 반대다 — 거기서는 넓은
 * 노출 축을 그대로 쓴다(설명할 finding 이 없어도 원문을 남길 이유가 없다).
 */
export const redactPath = (value: string): string =>
  isRedactionMarker(value) || (SAFE_PATH.test(value) && !isJudgedDetectable(value))
    ? value
    : redactionMarker(value);

/**
 * 리비전 식별자 상한(git sha, 태그 이름을 담을 만큼). 로그 스키마의 `maxLength` 가 같은 값을 쓴다.
 */
export const REVISION_MAX_LENGTH = 256;

/** 리비전 표기 규약: 제어 문자 금지, 길이 상한. 좁힘 표기도 이 규약을 만족한다(멱등). */
const SAFE_REVISION = new RegExp(`^[^\\p{C}]{0,${REVISION_MAX_LENGTH}}$`, 'u');

/**
 * 리비전 식별자를 노출 규약으로 좁힌다.
 *
 * `revision` 은 **호출자가 그대로 건네는 문자열**이라 아무 관문도 지나지 않으면 300자 태그 이름
 * 하나, `ESC[2K` 를 담은 브랜치 이름 하나로 (1) 우리가 낸 로그가 우리 발행 스키마를 어기고
 * (2) 사람이 읽는 요약의 판정 줄이 덮어써진다. `redactPath` 와 같은 두 축(길이, 제어 문자)을
 * 건다. 검출 관문은 걸지 않는다 — 경로와 달리 revision 에는 대응 finding 이라는 개념이 없어,
 * 좁히면 재현성 좌표만 사라지고 설명이 남지 않는다.
 */
export const redactRevision = (value: string): string =>
  SAFE_REVISION.test(value) ? value : redactionMarker(value);

/**
 * pointer 세그먼트 수 상한. 로그 스키마의 `pattern` 이 같은 값을 쓴다.
 *
 * 길이 상한만으로는 부족하다 — 1024자 pointer 를 1자 세그먼트 512개로 쪼개면 세그먼트마다
 * 노출 규약이 돌아 비용이 곱해진다. 실제 문서의 중첩 깊이는 이 값 근처에도 오지 않는다.
 */
export const POINTER_MAX_SEGMENTS = 64;

/**
 * 좁혀진 pointer 표기. **pointer 문법을 지켜야 한다** — 좁힘 표기를 그대로 쓰면
 * (`<redacted:len=9>`) 우리가 발행한 스키마의 pointer `pattern` 을 우리 로그가 어긴다.
 * 세그먼트 하나짜리 pointer 로 감싸면 문법도 지키고 좁힘도 멱등이다.
 */
const redactedPointer = (value: string): string => `/${redactionMarker(value)}`;

/**
 * 세그먼트 하나의 좁힘. `clean` 은 **검출 관문을 포인터 통째로 이미 통과했다**는 뜻이다 —
 * 그때는 escape 왕복도 필요 없으므로(좁힘 표기에는 `~`, `/` 가 없다) 형태 관문만 남는다.
 */
const redactPointerSegment = (segment: string, clean: boolean): string => {
  if (segment.length === 0) {
    return segment;
  }
  if (clean && !segment.includes('~')) {
    return redactShapeOnly(segment);
  }
  return escapePointerSegment(redactDetailValue(unescapePointerSegment(segment)));
};

/**
 * JSON Pointer 를 노출 규약으로 좁힌다.
 *
 * 포인터 세그먼트는 **검사 대상 문서의 키**에서 조립되므로 그 자체가 문서 내용이다. 키가 시크릿이나
 * 개인정보면(`{"작업자 김철수 900101-1234567": ...}`) 포인터가 그 값을 로그와 터미널로 옮겨 적는다.
 * 구분자 `/` 는 구조이므로 남기고, 세그먼트마다 규약을 적용한다(`~0`, `~1` escape 는 보존).
 *
 * **검출 관문은 포인터 통째로 한 번만 건다.** 어느 세그먼트에 검출 형태가 있으면 세그먼트를 `/` 로
 * 이어 붙인 문자열에도 반드시 있다 — 검출 패턴 중 `/` 를 삼키는 것이 하나도 없고(`/` 는 어느 값
 * 문자 집합에도 없다), 경계 조건(`\b`, `(?<![0-9])`, `(?![가-힣])`)은 이웃이 문자열 끝이든 `/` 든
 * 똑같이 성립하기 때문이다. 그래서 이어 붙인 문자열이 깨끗하면 세그먼트도 전부 깨끗하고, 그때만
 * 세그먼트별 재훑기를 건너뛴다. 이 앞당김이 없으면 비용이 **세그먼트 수만큼 곱해져**, 스키마를
 * 완전히 만족하는(= 거부되지도 않는) 정상 로그 하나가 재검을 멈춘다.
 *
 * **좁힘은 길이를 늘린다** — 1자 세그먼트가 22자 표기가 되므로, 입력이 두 상한(세그먼트 수, 길이)을
 * 모두 지켜도 조립 결과는 길이 상한을 넘을 수 있다(깊이 45 × 1자면 입력 90자가 출력 1035자다).
 * 그래서 상한을 **조립 후에 한 번 더** 본다. 세그먼트 수 상한을 표기 길이에서 파생시켜 44 로
 * 낮추는 길도 있지만, 그러면 좁힐 것이 없는 정상 pointer 까지 45단부터 통째로 지워진다 —
 * 좁힘이 실제로 길이를 밀어낸 경우에만 통째 폴백이 걸리게 둔다.
 */
export const redactPointer = (value: string): string => {
  const segments = value.split('/');
  if (!SAFE_PATH.test(value) || segments.length > POINTER_MAX_SEGMENTS + 1) {
    return redactedPointer(value);
  }
  const clean = !isDetectable(value);
  const redacted = segments.map((segment) => redactPointerSegment(segment, clean)).join('/');
  return redacted.length <= PATH_MAX_LENGTH ? redacted : redactedPointer(value);
};

/**
 * finding 의 등급. 카탈로그 등급이 기본이고, M03(표준 적합)만 detail 이 정한다 — 폐기 값은 카탈로그의
 * `deprecatedValueLevel`(warn), 그 밖은 선언한 표준 버전의 status 가 draft 면 `draftLevel`(info), 아니면
 * 카탈로그 등급(reject)이다. 등급 값은 카탈로그 한 곳에 있다(표준 문서 7장이 같은 값을 그린다). 등급을
 * 가르는 입력이 detail 안에 있으므로 로그를 재구성해도 같은 값이 나온다(`log-format` 이 status 를 번들과
 * 다시 대조한다).
 */
const levelOf = (rule: Rule, detail: FindingDetail): RuleLevel => {
  if (detail.kind !== 'standard-fit') {
    return rule.level;
  }
  return standardFitLevelOf(rule, {
    draft: detail.standardStatus === 'draft',
    deprecatedValue: detail.reason === 'deprecated-value',
  });
};

/**
 * finding 을 만드는 유일한 경로. `tc`, `level`, `messageKo` 는 규칙 카탈로그에서만 오고,
 * `detail` 의 문자열은 노출 규약(`redactDetailValue`)을 지난 값만 남는다.
 */
export const makeFinding = (
  ruleId: RuleId,
  status: FindingStatus,
  input: FindingInput = {},
): Finding => {
  const rule = findRuleById(ruleId);
  if (rule === undefined) {
    throw new UnknownRuleError(ruleId);
  }
  const detail = input.detail ?? { kind: 'none' };
  return {
    ruleId: rule.id,
    tc: rule.tc,
    level: levelOf(rule, detail),
    status,
    messageKo: rule.messageKo,
    path: redactPath(input.path ?? ''),
    pointer: redactPointer(input.pointer ?? ''),
    detail: redactDetail(detail),
  };
};

/**
 * 코드 유닛 비교자 — 이 패키지의 **모든** 문자열 정렬이 이것 하나를 쓴다.
 *
 * `localeCompare` 를 쓰지 않는 것이 결정성 계약의 일부다. 두 가지 이유가 있다.
 * 1. 결과가 실행 환경에 달려 있다(ICU 데이터 유무, 기본 로케일).
 * 2. **서로 다른 문자열에 0 을 돌려준다**(NFC/NFD 로 달리 표기한 같은 글자). 0 이 나오면 전순서가
 *    깨져 정렬이 `Map` 삽입 순서로 되돌아가고, 그러면 사이클 탐색의 시작점 같은 순회 순서가
 *    입력 순서에 따라 달라져 같은 대상이 다른 로그를 낸다.
 *
 * 코드 유닛 비교는 사람이 읽기 좋은 순서가 아니지만, 로그는 사람이 아니라 **재검이 대조하는 값**
 * 이므로 환경 독립성이 우선이다.
 */
export const compareStrings = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

/** 완전 순서를 만드는 비교자. 앞 세 키가 같으면 detail 직렬화로 닫는다. */
export const compareFindings = (left: Finding, right: Finding): number => {
  const keys: readonly [string, string][] = [
    [left.ruleId, right.ruleId],
    [left.path, right.path],
    [left.pointer, right.pointer],
    [left.status, right.status],
    [JSON.stringify(left.detail), JSON.stringify(right.detail)],
  ];
  for (const [a, b] of keys) {
    const order = compareStrings(a, b);
    if (order !== 0) {
      return order;
    }
  }
  return 0;
};

/** 결정성 계약의 집행 지점. 항상 새 배열을 낸다(입력을 변이하지 않는다). */
export const sortFindings = (findings: readonly Finding[]): readonly Finding[] =>
  [...findings].sort(compareFindings);

/** 같은 (ruleId, path, pointer, status, detail) finding 을 1건으로 줄인다. */
export const dedupeFindings = (findings: readonly Finding[]): readonly Finding[] => {
  const seen = new Set<string>();
  return sortFindings(findings).filter((finding) => {
    const key = `${finding.ruleId}\u0000${finding.path}\u0000${finding.pointer}\u0000${finding.status}\u0000${JSON.stringify(finding.detail)}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

const isRejectFailure = (finding: Finding): boolean =>
  finding.level === 'reject' && finding.status === 'fail';

const isWarnFailure = (finding: Finding): boolean =>
  finding.level === 'warn' && finding.status === 'fail';

/** 참고(`info`) 등급 실패. 표준 v0.1-draft 기준이라 **verdict 에 반영하지 않는다**(표시 전용). */
const isInfoFailure = (finding: Finding): boolean =>
  finding.level === 'info' && finding.status === 'fail';

/**
 * verdict 는 findings 에서 계산되는 **파생값**이다. 별도 입력이 아니다 —
 * 로그를 손으로 고쳐 verdict 만 `pass` 로 바꾸는 위조가 재검에서 바로 드러나게 하는 설계다.
 */
export const computeVerdict = (findings: readonly Finding[]): Verdict => {
  if (findings.some(isRejectFailure)) {
    return 'reject';
  }
  return findings.some(isWarnFailure) ? 'pass_with_warnings' : 'pass';
};

export type FindingSummary = {
  readonly verdict: Verdict;
  readonly rejectCount: number;
  readonly warnCount: number;
  /** 참고 등급 실패 건수. verdict 와 무관하다. */
  readonly infoCount: number;
  readonly serverOnlyCount: number;
};

/** 로그 `summary` 블록. `server_only` 는 rejectCount 에 들어가지 않는다. */
export const summarize = (findings: readonly Finding[]): FindingSummary => ({
  verdict: computeVerdict(findings),
  rejectCount: findings.filter(isRejectFailure).length,
  warnCount: findings.filter(isWarnFailure).length,
  infoCount: findings.filter(isInfoFailure).length,
  serverOnlyCount: findings.filter((finding) => finding.status === 'server_only').length,
});

/** 실패한 규칙 id 목록(등급 기준, 정렬됨). 코퍼스 전수 테스트가 이걸로 대조한다. */
export const failingRuleIds = (findings: readonly Finding[], level: RuleLevel): readonly RuleId[] =>
  [
    ...new Set(
      findings
        .filter((finding) => finding.level === level && finding.status === 'fail')
        .map((finding) => finding.ruleId),
    ),
  ].sort();
