// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R01 — JSON Schema 검증. 그리고 **규칙 귀속**.
 *
 * 스키마 전체를 하나의 ajv 인스턴스에 로컬 등록한 뒤 컴파일한다. `$id` 는 식별자이지
 * 다운로드 주소가 아니므로 원격 조회를 하지 않는다(ajv 기본이 그렇고, 전 스키마를 미리
 * 등록하므로 `$ref` 가 전부 로컬에서 풀린다).
 *
 * 스키마 오류를 **가장 구체적인 규칙 1건**에 귀속시키는 것이 이 모듈의 두 번째 일이다.
 * 같은 위반이 R01 과 R02 에 이중으로 잡히면 리포트가 사유를 두 번 말한다.
 * - `/meta` 하위 → R02 (봉투 meta 결합 불변식)
 * - `allowed_labels` 하위 → R03 (허용 레이블 집합)
 * - 그 밖 → R01
 */
import type { JsonSchemaDocument, RejectRuleId } from '@alppuri/standards';
import { loadAllSchemas } from '@alppuri/standards';
import type { ErrorObject } from 'ajv/dist/2020.js';
import { Ajv2020 } from 'ajv/dist/2020.js';

import type { TargetDocument } from '../documents.js';
import { isManifestDocument } from '../documents.js';
import type { Finding } from '../findings.js';
import { makeFinding } from '../findings.js';

export type SchemaViolation = {
  /** 인스턴스 안의 위반 위치(JSON Pointer). */
  readonly pointer: string;
  readonly keyword: string;
  /** 스키마 안의 위치. 값이 아니라 형식 위치만 담는다. */
  readonly schemaPath: string;
  /** `required` 의 빠진 필드, `additionalProperties` 의 여분 필드 이름. 다른 키워드는 없다. */
  readonly property?: string;
};

/** ajv 오류 params 에서 필드 이름을 꺼낸다(값은 담지 않는다 — 이름은 스키마 어휘거나 키다). */
const propertyOf = (params: Record<string, unknown>): { readonly property?: string } => {
  const name = params.missingProperty ?? params.additionalProperty;
  return typeof name === 'string' ? { property: name } : {};
};

/**
 * 전수 보고의 결과. `truncated` 는 **보고하지 않은 위반이 있을 수 있다**는 뜻이다 — 작업량 예산
 * (노드 수, 깊이)을 넘어 첫 위반만 봤거나, 위반 수 상한에서 잘랐다.
 */
export type SchemaReport = {
  readonly violations: readonly SchemaViolation[];
  readonly truncated: boolean;
};

export type SchemaValidator = {
  /**
   * 위반 보고. 유효한 문서는 첫 오류 검증 한 번으로 끝나고, 실패 문서는 작업량 예산 안에서만 전수
   * 보고한다(예산을 넘으면 첫 위반 1건과 절단 신호 — 통과로 접지 않는다).
   */
  readonly validate: (schemaId: string, value: unknown) => SchemaReport;
  /** 첫 위반 1건. 첫 오류에서 멈추는 검증기라 입력 크기에 선형이다. */
  readonly firstViolation: (schemaId: string, value: unknown) => SchemaViolation | undefined;
  readonly knows: (schemaId: string) => boolean;
};

const LABEL_SEGMENT = '/allowed_labels';
const META_SEGMENT = '/meta';

/** 오류 위치 → 규칙 id. 위쪽이 더 구체적이다(가장 구체적인 규칙 1건 귀속). */
export const attributeSchemaViolation = (violation: SchemaViolation): RejectRuleId => {
  if (violation.pointer.includes(LABEL_SEGMENT)) {
    return 'R03';
  }
  return violation.pointer === META_SEGMENT || violation.pointer.startsWith(`${META_SEGMENT}/`)
    ? 'R02'
    : 'R01';
};

/**
 * 전수 보고(`allErrors`)의 작업량 예산. 두 축이 **따로** 이차다.
 *
 * - **노드 수**: ajv 의 전수 검증은 실패 항목이 많은 배열에서 이차다(`$ref` 호출마다 누적 오류 배열을
 *   복사한다 — 실패 정수 16k 개 배열 하나에 2.6초).
 * - **깊이**: 깊게 중첩한 group 은 위반이 깊이에 비례해 생기고 각 pointer 도 깊이에 비례해 자란다.
 *   노드 3625(깊이 900, 23KB) 문서 하나가 findings 조립까지 5.8초였고(노드 예산 안이었다), 전수
 *   검증만도 깊이 990 에서 423ms 였다(보안 리뷰 실측).
 *
 * 둘 다 예산 안일 때만 전수 보고하고, 아니면 첫 위반 1건이다. 실제 선언은 수백 노드, 깊이 한 자리다.
 * 수정 뒤 같은 문서 10개의 `collectFindings` 합계가 160ms(계측 없음)다.
 */
export const SCHEMA_FULL_REPORT_NODE_BUDGET = 4_000;
export const SCHEMA_FULL_REPORT_MAX_DEPTH = 32;

/**
 * 문서당 보고하는 위반 수 상한. **finding 을 만들기 전에** 자른다 — finding 조립(pointer 좁힘)이
 * 위반마다 돌기 때문이다(모두 만든 뒤 자르는 `truncateFindings` 로는 늦다).
 */
export const SCHEMA_REPORT_MAX_VIOLATIONS = 50;

type PendingNode = { readonly node: unknown; readonly depth: number };

/**
 * 값 노드 수와 깊이가 둘 다 예산 안인가. 명시 스택으로 훑고 어느 쪽이든 넘는 순간 멈춘다(선형).
 */
const withinReportBudget = (value: unknown): boolean => {
  const pending: PendingNode[] = [{ node: value, depth: 0 }];
  let seen = 1;

  for (let entry = pending.pop(); entry !== undefined; entry = pending.pop()) {
    const { node, depth } = entry;
    for (const child of typeof node === 'object' && node !== null ? Object.values(node) : []) {
      seen += 1;
      if (seen > SCHEMA_FULL_REPORT_NODE_BUDGET || depth >= SCHEMA_FULL_REPORT_MAX_DEPTH) {
        return false;
      }
      pending.push({ node: child, depth: depth + 1 });
    }
  }
  return true;
};

const violationOf = (error: ErrorObject): SchemaViolation => ({
  pointer: error.instancePath,
  keyword: error.keyword,
  schemaPath: error.schemaPath,
  ...propertyOf(error.params as Record<string, unknown>),
});

const compileAll = (schemas: readonly JsonSchemaDocument[], allErrors: boolean): Ajv2020 => {
  const ajv = new Ajv2020({ strict: false, allErrors });
  for (const schema of schemas) {
    ajv.addSchema(schema, schema.$id);
  }
  return ajv;
};

/** 스키마가 없는 id 는 판정하지 않는다(위반 없음). */
const violationsBy = (
  ajv: Ajv2020,
  schemaId: string,
  value: unknown,
): readonly SchemaViolation[] => {
  const validate = ajv.getSchema(schemaId);
  return validate === undefined || validate(value) ? [] : (validate.errors ?? []).map(violationOf);
};

/**
 * 스키마 검증기를 만든다. 스키마 목록을 주입할 수 있어 단위 테스트가 표준 패키지에 묶이지 않는다.
 * 첫 오류에서 멈추는 인스턴스와 전수 보고 인스턴스를 함께 둔다 — 첫 오류는 두 모드에서 같다.
 */
export const createSchemaValidator = (
  schemas: readonly JsonSchemaDocument[] = loadAllSchemas(),
): SchemaValidator => {
  const first = compileAll(schemas, false);
  const every = compileAll(schemas, true);
  const known = new Set(schemas.map((schema) => schema.$id));

  const firstViolation = (schemaId: string, value: unknown): SchemaViolation | undefined =>
    violationsBy(first, schemaId, value)[0];

  return {
    knows: (schemaId: string): boolean => known.has(schemaId),
    firstViolation,
    validate: (schemaId: string, value: unknown): SchemaReport => {
      const head = firstViolation(schemaId, value);
      if (head === undefined) {
        return { violations: [], truncated: false };
      }
      if (!withinReportBudget(value)) {
        return { violations: [head], truncated: true };
      }
      const reported = violationsBy(every, schemaId, value);
      return {
        violations: reported.slice(0, SCHEMA_REPORT_MAX_VIOLATIONS),
        truncated: reported.length > SCHEMA_REPORT_MAX_VIOLATIONS,
      };
    },
  };
};

let shared: SchemaValidator | undefined;

/** 표준 스키마 전부를 등록한 공용 검증기(한 번만 컴파일한다). */
export const standardSchemaValidator = (): SchemaValidator => {
  shared ??= createSchemaValidator();
  return shared;
};

/** 스키마 위반이 귀속될 수 있는 규칙 전부(`attributeSchemaViolation` 의 치역). */
const SCHEMA_ATTRIBUTED_RULES: readonly RejectRuleId[] = ['R01', 'R02', 'R03'];

/**
 * 잘린 보고의 표기. 이 문서에서 fail 이 없는 귀속 규칙은 **`server_only`** 다 — 보지 못한 위반이
 * 그 규칙 몫일 수 있으므로 여기서 `pass` 로 접으면 거짓 통과다(run.ts 불변식 4). 문서 경로를 달아
 * 어느 문서의 판정이 잘렸는지 남긴다.
 */
const truncationMarks = (
  path: string,
  violations: readonly SchemaViolation[],
): readonly Finding[] => {
  const failed = new Set(violations.map(attributeSchemaViolation));
  return SCHEMA_ATTRIBUTED_RULES.filter((ruleId) => !failed.has(ruleId)).map((ruleId) =>
    makeFinding(ruleId, 'server_only', { path }),
  );
};

/**
 * 문서 1건을 스키마로 검증해 finding 으로 옮긴다.
 * 표준 스키마가 없는 문서 종류(평가 리포트, 데이터 프로파일)는 판정하지 않는다.
 */
export const checkSchema = (
  document: TargetDocument,
  validator: SchemaValidator = standardSchemaValidator(),
): readonly Finding[] => {
  // 루트 선언(v0, v1)은 M01 소관이다 — 표준 규격(R01) 쪽에 이중으로 귀속시키지 않는다.
  if (document.schemaId === null || isManifestDocument(document)) {
    return [];
  }
  const { violations, truncated } = validator.validate(document.schemaId, document.value);
  return [
    ...violations.map((violation) =>
      makeFinding(attributeSchemaViolation(violation), 'fail', {
        path: document.path,
        pointer: violation.pointer,
        detail: {
          kind: 'schema-error',
          keyword: violation.keyword,
          schemaPath: violation.schemaPath,
        },
      }),
    ),
    ...(truncated ? truncationMarks(document.path, violations) : []),
  ];
};
