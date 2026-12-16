// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 결과 로그 형식 스키마.
 *
 * 정본은 이 모듈이고, `schemas/validation-log.schema.json` 은 **다른 언어 검증기와 서버 게이트가
 * 그대로 읽는 발행본**이다. 두 벌이 어긋나지 않는다는 것은 `test/log-format.test.ts` 의 drift
 * 테스트가 강제한다(스키마를 고치면 같은 커밋에서 JSON 도 갱신해야 통과한다).
 *
 * 파일을 읽어 오지 않고 여기서 조립하는 이유: 이 패키지는 `FileSource` 주입 밖에서 파일시스템을
 * 만지지 않는다. 단위 런이 파일시스템 없이 도는 것이 수용 기준이다.
 */
import type { JsonSchemaDocument } from '@alppuri/standards';
import { PRODUCT_LEVELS, STANDARD_STATUSES } from '@alppuri/standards';

import {
  DETAIL_LIST_MAX_ITEMS,
  detailStringMaxLength,
  FINDING_DETAIL_KINDS,
  LABEL_REASONS,
  META_INVARIANT_REASONS,
  PATH_MAX_LENGTH,
  POINTER_MAX_SEGMENTS,
  PROCESSING_MISMATCH_REASONS,
  REVISION_MAX_LENGTH,
  SIGNATURE_REASONS,
  STANDARD_FIT_REASONS,
} from './findings.js';
import { SCAN_SEVERITIES, SCAN_SKIP_REASONS } from './ports.js';

/**
 * 로그 형식 버전. 형식이 호환 깨지게 바뀌면 이 값을 올린다.
 * 2: finding level 에 `info`, summary 에 `infoCount`, ruleId 에 M 계열.
 */
export const LOG_VERSION = '2';

export const VALIDATION_LOG_SCHEMA_ID =
  'https://standards.rtm.ai/alppuri/validator/v1/validation-log.schema.json';

/** 검사 대상 repo 종류. 정본 선언 파일이 없으면 `unknown` 이다. */
export const LOG_REPO_TYPES = ['model', 'dataset', 'function', 'unknown'] as const;

type SchemaNode = Readonly<Record<string, unknown>>;

/**
 * detail 필드 노드를 만드는 함수. **(kind, key) 를 받는 것이 핵심**이다 — 문자열 상한이
 * `findings.ts` 의 `detailStringMaxLength` 하나에서 나오게 하려면 자리를 알아야 한다.
 * 상한을 여기 숫자로 다시 적으면 생산 측과 어긋나고, 그 어긋남은 서버가 거부할 때까지 안 보인다.
 */
type DetailNode = (kind: string, key: string) => SchemaNode;

/** detail 문자열 필드. 길이 상한이 `findings.ts` 의 노출 규약과 **같은 함수**에서 온다. */
const text =
  (description: string): DetailNode =>
  (kind, key) => ({
    description,
    type: 'string',
    maxLength: detailStringMaxLength(kind, key),
  });

const nullableText =
  (description: string): DetailNode =>
  (kind, key) => ({
    description,
    type: ['string', 'null'],
    maxLength: detailStringMaxLength(kind, key),
  });

/**
 * 배열 길이 상한들. 신뢰할 수 없는 로그를 받는 경계이므로 **모든** 배열에 상한이 필요하다 —
 * 상한이 없으면 배열 하나로 검증 비용과 메모리를 무제한으로 키울 수 있다.
 *
 * 세 상한 모두 **생산 측이 집행하는 상수**다. 스키마에만 적으면 항목이 더 많은 대상에서 자기
 * 발행 스키마를 어기는 로그가 나오고, 그 어긋남은 서버가 거부할 때까지 아무에게도 안 보인다.
 * `detail` 목록 상한은 좁힘과 같은 모듈(`findings.ts`)에서 오고, 나머지 둘은 여기서 나가
 * `run.ts` 가 집행한다(그 정합은 `test/log-invariant.test.ts` 가 스키마를 훑어 고정한다).
 */
export const LOG_FINDINGS_MAX_ITEMS = 10000;

export const LOG_FILES_MAX_ITEMS = 100000;

/** 버전 문자열 상한. 재현성 좌표라 짧다. */
const VERSION_MAX_LENGTH = 64;

/**
 * 경로 표기 규약. `findings.ts` 의 좁힘과 **같은 상한**을 쓰고 제어 문자를 금지한다 —
 * 두 벌이 같이 강제되어야 생산 측 좁힘을 우회한 로그가 경계에서 걸린다.
 */
const CONTROL_FREE_PATTERN = '^[^\\u0000-\\u001f\\u007f]*$';

const pathText = (description: string, minLength = 0): SchemaNode => ({
  description,
  type: 'string',
  maxLength: PATH_MAX_LENGTH,
  pattern: CONTROL_FREE_PATTERN,
  ...(minLength > 0 ? { minLength } : {}),
});

const textList =
  (description: string): DetailNode =>
  (kind, key) => ({
    description,
    type: 'array',
    maxItems: DETAIL_LIST_MAX_ITEMS,
    items: text('목록 항목. 노출 규약(문자 집합, 길이 상한)을 지난 값만 담긴다.')(kind, key),
  });

const choice =
  (description: string, values: readonly string[]): DetailNode =>
  () => ({ description, enum: [...values] });

const count =
  (description: string): DetailNode =>
  () => ({ description, type: 'integer', minimum: 0 });

const nullableInteger =
  (description: string): DetailNode =>
  () => ({ description, type: ['integer', 'null'] });

/**
 * `kind` 별 추가 필드 표. `Record<detail kind, ...>` 라서 detail 종류가 늘면 컴파일 에러가 된다.
 *
 * 이 표가 `oneOf` 로 펼쳐져 **필수 필드와 `additionalProperties: false`, 그리고 문자열 길이 상한**을
 * 못박는다. 그래야 (1) 역직렬화의 타입 단언이 참이 되고(`detail.cycle` 이 배열이 아닌 로그를 받아
 * 서버가 죽지 않는다), (2) 업로더가 심은 임의 필드가 로그에 살아남지 않는다.
 */
const DETAIL_PROPERTIES: Readonly<
  Record<(typeof FINDING_DETAIL_KINDS)[number], Readonly<Record<string, DetailNode>>>
> = {
  none: {},
  'schema-error': {
    keyword: text('위반한 스키마 키워드.'),
    schemaPath: text('스키마 안 위반 위치.'),
  },
  'json-parse-error': {},
  'manifest-parse-error': {},
  'manifest-duplicate': {},
  'manifest-required': {},
  'manifest-v0-retired': {},
  'manifest-kind-mismatch': {
    repoKind: choice('대상 repo 종류.', ['model', 'dataset', 'function']),
  },
  'manifest-owner-mismatch': {},
  'unknown-manifest-version': {},
  'unknown-standard-version': {},
  'unknown-codelist': { codelist: text('입출력 cat 필드가 가리킨 코드 목록 id.') },
  'standard-fit': {
    reason: choice('표준 적합 위반 사유.', STANDARD_FIT_REASONS),
    standardVersion: text('실제로 쓴 표준 버전(예: 0.1.0).'),
    standardStatus: choice('그 표준 버전의 status. 등급을 정한다.', STANDARD_STATUSES),
    codelist: nullableText('대상 코드 목록 id. 코드 목록 자리가 아니면 null.'),
    value: nullableText('목록 밖 값 또는 폐기 값. 없으면 null.'),
    suggestion: nullableText('비슷한 목록 값 또는 폐기 대체 값. 없으면 null.'),
    min: nullableInteger('개수 또는 값의 하한. 없으면 null.'),
    max: nullableInteger('개수 또는 값의 상한. 없으면 null.'),
    actual: nullableInteger('실제 개수 또는 정수 값. 없으면 null.'),
  },
  'referenced-file-missing': { field: text('선언 안 참조 필드(examples.input 등).') },
  'unreadable-declaration': {
    reason: choice('선언을 읽지 못한 사유.', SCAN_SKIP_REASONS),
  },
  'meta-invariant': {
    reason: choice('위반 사유.', META_INVARIANT_REASONS),
    field: text('대상 meta 필드 이름.'),
  },
  label: {
    reason: choice('위반 사유.', LABEL_REASONS),
    labels: textList('문제가 된 레이블 목록.'),
  },
  signature: {
    functionId: text('대상 function 식별자.'),
    reason: choice('위반 사유.', SIGNATURE_REASONS),
    expectedFields: textList('의무 인터페이스가 요구하는 필드.'),
    declaredFields: textList('선언에 있던 필드.'),
  },
  'chaining-cycle': { cycle: textList('순환을 이루는 노드 배열.') },
  'chaining-undeclared-path': { from: text('상류 노드.'), to: text('하류 노드.') },
  'chaining-product-downgrade': {
    declaredLevel: choice('선언된 생산품 식별 수준.', PRODUCT_LEVELS),
    computedLevel: choice('상류에서 계산된 수준.', PRODUCT_LEVELS),
    sources: textList('계산 근거가 된 상류 노드 목록.'),
  },
  'chaining-processing-mismatch': {
    functionId: text('전처리 function 식별자.'),
    version: text('봉투가 말한 버전.'),
    reason: choice('불일치 사유.', PROCESSING_MISMATCH_REASONS),
    declaredVersions: textList('선언된 버전 목록.'),
  },
  'chaining-lineage': {
    sourceUnitId: text('원천 unit 식별자.'),
    missingMetaFields: textList('빠진 meta 필드 목록.'),
    droppedLineage: textList('끊긴 계보 항목 목록.'),
  },
  'pattern-match': {
    patternId: text('검출 패턴 식별자. 검출된 값 자체는 담지 않는다.'),
    occurrences: count('검출 건수.'),
  },
  'license-undeclared': {},
  'license-header-mismatch': {
    declared: text('선언된 라이선스 식별자.'),
    found: nullableText('파일 헤더에서 찾은 값. 없으면 null.'),
  },
  'dependency-direction': { from: text('import 하는 쪽.'), to: text('import 되는 쪽.') },
  scanner: { code: text('스캐너 사유 코드.'), severity: choice('심각도.', SCAN_SEVERITIES) },
  vocabulary: { found: text('쓰인 어휘.'), preferred: text('권장 어휘.') },
  'missing-record': { missing: textList('빠진 기록 항목 목록.') },
  'metrics-misaligned': {
    task: text('과제 종류.'),
    misaligned: textList('과제와 정합하지 않는 지표 목록.'),
  },
  'doc-format': { issues: textList('양식 이탈 목록.') },
};

const detailVariant = (kind: (typeof FINDING_DETAIL_KINDS)[number]): SchemaNode => {
  const properties = DETAIL_PROPERTIES[kind];
  const resolved = Object.fromEntries(
    Object.entries(properties).map(([key, node]) => [key, node(kind, key)]),
  );
  return {
    title: kind,
    type: 'object',
    properties: { kind: { description: '구조체 종류.', const: kind }, ...resolved },
    required: ['kind', ...Object.keys(properties)],
    additionalProperties: false,
  };
};

export const VALIDATION_LOG_SCHEMA: JsonSchemaDocument = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: VALIDATION_LOG_SCHEMA_ID,
  title: '검증 결과 로그 (alppuri-validate JSON 출력)',
  description:
    '로컬 실행 결과를 서버 게이트에 함께 내기 위한 형식. summary.verdict 는 findings 에서 계산되는 파생값이라 서버가 재계산해 대조한다.',
  type: 'object',
  properties: {
    logVersion: { description: '로그 형식 버전.', const: LOG_VERSION },
    standardVersion: {
      description:
        '판정 기록의 표준 버전 — 선언이 밝힌 표준을 검증기가 해석한 값(`0.1.0`), 밝히지 않았으면 `none`, 해석 못 하면 `unknown`(표준 패키지의 recordedStandardVersion).',
      type: 'string',
      minLength: 1,
      maxLength: VERSION_MAX_LENGTH,
      pattern: CONTROL_FREE_PATTERN,
    },
    validatorVersion: {
      description: '판정을 낸 검증기 버전. 재현성 좌표다.',
      type: 'string',
      minLength: 1,
      maxLength: VERSION_MAX_LENGTH,
      pattern: CONTROL_FREE_PATTERN,
    },
    target: { $ref: '#/$defs/target' },
    summary: { $ref: '#/$defs/summary' },
    findings: {
      description: '항목별 판정. (ruleId, path, pointer) 순으로 정렬되어 있다.',
      type: 'array',
      maxItems: LOG_FINDINGS_MAX_ITEMS,
      items: { $ref: '#/$defs/finding' },
    },
  },
  required: ['logVersion', 'standardVersion', 'validatorVersion', 'target', 'summary', 'findings'],
  additionalProperties: false,
  $defs: {
    target: {
      description: '무엇을 검사했는가. 파일 해시가 재검 대조의 근거다.',
      type: 'object',
      properties: {
        repoType: { description: '검사 대상 repo 종류.', enum: [...LOG_REPO_TYPES] },
        revision: {
          description: '검사 시점 리비전 식별자. 알 수 없으면 빈 문자열.',
          type: 'string',
          maxLength: REVISION_MAX_LENGTH,
          pattern: CONTROL_FREE_PATTERN,
        },
        files: {
          description: '검사한 파일 목록(경로 순).',
          type: 'array',
          maxItems: LOG_FILES_MAX_ITEMS,
          items: { $ref: '#/$defs/fileMeta' },
        },
      },
      required: ['repoType', 'revision', 'files'],
      additionalProperties: false,
    },
    fileMeta: {
      description: '검사한 파일 1건. 본문은 담지 않는다.',
      type: 'object',
      properties: {
        path: pathText('검사 대상 루트 기준 상대 경로.', 1),
        sizeBytes: { description: '파일 크기.', type: 'integer', minimum: 0 },
        sha256: { description: '소문자 hex SHA-256.', type: 'string', pattern: '^[0-9a-f]{64}$' },
        scanSkipped: {
          description:
            '원문 패턴 검사를 건너뛴 사유. 있으면 이 파일에는 R06, R09 판정이 없다(해시는 그대로 남는다).',
          enum: [...SCAN_SKIP_REASONS],
        },
      },
      required: ['path', 'sizeBytes', 'sha256'],
      additionalProperties: false,
    },
    summary: {
      description: 'findings 에서 계산되는 파생 블록. 손으로 고쳐도 재검이 재계산한다.',
      type: 'object',
      properties: {
        verdict: {
          description: '업로드 전체 판정.',
          enum: ['pass', 'pass_with_warnings', 'reject'],
        },
        rejectCount: {
          description: 'reject 등급 실패 건수. server_only 는 포함하지 않는다.',
          type: 'integer',
          minimum: 0,
        },
        warnCount: { description: 'warn 등급 실패 건수.', type: 'integer', minimum: 0 },
        infoCount: {
          description: 'info(참고) 등급 실패 건수. verdict 와 무관하다.',
          type: 'integer',
          minimum: 0,
        },
        serverOnlyCount: {
          description: '이 지점에서 판정하지 않은 건수.',
          type: 'integer',
          minimum: 0,
        },
      },
      required: ['verdict', 'rejectCount', 'warnCount', 'infoCount', 'serverOnlyCount'],
      additionalProperties: false,
    },
    finding: {
      description: '항목별 판정 1건. 리포트는 "조항 위반"이 아니라 "TC 실패"로 말한다.',
      type: 'object',
      properties: {
        ruleId: { description: '규칙 카탈로그 id.', type: 'string', pattern: '^[MRW][0-9]{2}$' },
        tc: { description: '적합성 TC 식별자.', type: 'string', minLength: 1 },
        level: { description: '판정 등급.', enum: ['reject', 'warn', 'info'] },
        status: { description: '항목별 판정.', enum: ['pass', 'fail', 'server_only'] },
        messageKo: {
          description: '사유 문구. 규칙 카탈로그의 messageKo 를 그대로 옮긴다.',
          type: 'string',
          minLength: 1,
        },
        path: pathText('대상 파일 상대 경로. 대상 전체면 빈 문자열.'),
        pointer: {
          description: 'RFC 6901 JSON Pointer. 문서 전체면 빈 문자열.',
          type: 'string',
          maxLength: PATH_MAX_LENGTH,
          // 구조까지 못박는다 — 세그먼트는 `/` 로 나뉘고 `~` 는 `~0`, `~1` 로만 나타난다.
          // 세그먼트 **개수**도 생산 측과 같은 상수로 닫는다: 길이만 막으면 1자 세그먼트 512개로
          // 세그먼트당 노출 규약을 512번 돌릴 수 있어 검증 비용이 곱해진다.
          pattern: `^(?:/(?:[^/~]|~[01])*){0,${String(POINTER_MAX_SEGMENTS)}}$`,
        },
        detail: { $ref: '#/$defs/detail' },
      },
      required: ['ruleId', 'tc', 'level', 'status', 'messageKo', 'path', 'pointer', 'detail'],
      additionalProperties: false,
    },
    detail: {
      description:
        '규칙별 구조체. kind 가 분기 축이고 나머지 필드는 kind 마다 다르다. 검사 대상 본문이나 검출된 값 자체는 담지 않는다 — 문자열은 문자 집합과 길이 상한을 지난 값만 온다.',
      type: 'object',
      properties: { kind: { description: '구조체 종류.', enum: [...FINDING_DETAIL_KINDS] } },
      required: ['kind'],
      oneOf: FINDING_DETAIL_KINDS.map(detailVariant),
    },
  },
};
