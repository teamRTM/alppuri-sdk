// SPDX-License-Identifier: Apache-2.0
/**
 * fixture 코퍼스 목록 — 경로와 기대 규칙의 매핑 데이터.
 *
 * 검증 SDK 에픽과 서버 게이트 에픽이 이 목록을 그대로 소비한다(자기 코퍼스를 따로 만들지 않는다).
 * 규칙 귀속은 **가장 구체적인 규칙 1건**이다. 그래서 스키마가 잡는 세 규칙(R01 형식, R02 meta
 * 결합 불변식, R03 허용 레이블)만 스키마 오류를 내고, 나머지 규칙이 소유한 필드는 스키마에서
 * optional 이다 — 예를 들어 라이선스 미선언은 R01 이 아니라 R12 로만 걸린다.
 *
 * 서버 컨텍스트(승인 기록, 외부 스캐너, CLA 대장)가 필요한 규칙은 인스턴스 fixture 로 표현할
 * 수 없어 `case` 로 둔다. `case` 인 규칙 집합과 `evaluatedBy: 'server'` 인 규칙 집합은 같아야
 * 하고, 그 동일성을 테스트가 강제한다.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { RejectRuleId } from '../src/rules.js';
import { SCHEMA_REGISTRY } from '../src/schemas.js';

const FIXTURES_DIR_URL = new URL('./', import.meta.url);

/** fixture 디렉토리의 절대 경로. */
export const fixturesDirectory = (): string => fileURLToPath(FIXTURES_DIR_URL);

/** `fixtures/` 기준 상대 경로 형식. `..` 을 형식으로 배제한다. */
const FIXTURE_PATH_PATTERN = /^(valid|invalid)\/([A-Za-z0-9-]+\/)?[a-z0-9][a-z0-9.-]*\.json$/;

const schemaIdFor = (typeName: string): string => {
  const entry = SCHEMA_REGISTRY.find((candidate) => candidate.typeName === typeName);
  if (entry === undefined) {
    throw new Error(`레지스트리에 없는 스키마 타입 이름: ${typeName}`);
  }
  return entry.$id;
};

/** 선언 스키마 `$id` 단축 이름. 레지스트리에서 끌어와 문자열을 두 곳에 적지 않는다. */
export const FIXTURE_SCHEMA_IDS = {
  modelManifest: schemaIdFor('ModelManifest'),
  moduleManifest: schemaIdFor('ModuleManifest'),
  envelope: schemaIdFor('Envelope'),
  functionDeclaration: schemaIdFor('FunctionDeclaration'),
  manifestV0: schemaIdFor('ManifestV0'),
  manifestV1: schemaIdFor('ManifestV1'),
} as const;

/** fixture JSON 1건을 읽는다. */
export const loadFixture = (relativePath: string): unknown => {
  if (!FIXTURE_PATH_PATTERN.test(relativePath)) {
    throw new Error(`허용되지 않는 fixture 경로 형식: ${relativePath}`);
  }
  return JSON.parse(readFileSync(new URL(relativePath, FIXTURES_DIR_URL), 'utf8'));
};

export type ValidFixture = {
  readonly path: string;
  readonly schemaId: string;
  readonly noteKo: string;
};

export const VALID_FIXTURES: readonly ValidFixture[] = [
  {
    path: 'valid/model-manifest.full.json',
    schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
    noteKo: '모든 선택 필드(semanticId, coverage_boundary, module 블록)를 채운 모델 매니페스트.',
  },
  {
    path: 'valid/model-manifest.minimal.json',
    schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
    noteKo:
      'semanticId 와 coverage_boundary 를 누락한 매니페스트 — 둘 다 스키마 필수가 아니다(W13, W18).',
  },
  {
    path: 'valid/model-manifest.empty-semantic-id.json',
    schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
    noteKo: 'semanticId 를 빈 문자열로 둔 매니페스트 — 예약 필드는 값을 비워도 통과한다.',
  },
  {
    path: 'valid/module-manifest.two-models.json',
    schemaId: FIXTURE_SCHEMA_IDS.moduleManifest,
    noteKo: '모델 2개 + 모듈 내 chaining 선언 + coverage_boundary 유무 혼재.',
  },
  {
    path: 'valid/module-manifest.three-models.json',
    schemaId: FIXTURE_SCHEMA_IDS.moduleManifest,
    noteKo: '모델 3개 직렬 chaining, product 수준과 semanticId 가 섞인 모듈.',
  },
  {
    path: 'valid/module-manifest.no-chaining.json',
    schemaId: FIXTURE_SCHEMA_IDS.moduleManifest,
    noteKo: 'chaining 없이 target 에서만 받는 모듈 — coverage_boundary 전부 누락.',
  },
  {
    path: 'valid/envelope.inline.json',
    schemaId: FIXTURE_SCHEMA_IDS.envelope,
    noteKo: 'L2 랏 단위 봉투, 인라인 payload.',
  },
  {
    path: 'valid/envelope.objectstore.json',
    schemaId: FIXTURE_SCHEMA_IDS.envelope,
    noteKo: 'L3 시간창 봉투, 집계 sources 와 lineage 2건, 객체 스토리지 참조 payload.',
  },
  {
    path: 'valid/function-declaration.retrain.json',
    schemaId: FIXTURE_SCHEMA_IDS.functionDeclaration,
    noteKo: '의무 인터페이스 retrain(model_id, data, mode) 시그니처를 지킨 선언.',
  },
  {
    path: 'valid/function-declaration.preprocessing.json',
    schemaId: FIXTURE_SCHEMA_IDS.functionDeclaration,
    noteKo: '전처리 함수 선언 — 중첩 그룹 필드와 con, ref config 를 함께 쓴다.',
  },
  {
    path: 'valid/manifest-v0.dataset.json',
    schemaId: FIXTURE_SCHEMA_IDS.manifestV0,
    noteKo: '선언 문법 v0 dataset 선언 — data.files 가 트리 안의 파일을 가리킨다(M02 대조용).',
  },
];

/**
 * 위반의 기계 검증 근거. 스키마가 잡지 못하는 규칙은 이 술어로 "그 규칙을 실제로 위반한다"를
 * 단언한다(같은 술어를 정상 fixture 에 적용하면 거짓이어야 한다 — 우연한 통과 방지).
 */
export type FixtureWitness =
  | { readonly kind: 'json-pointer-absent'; readonly pointer: string }
  | { readonly kind: 'text-contains'; readonly pointer: string; readonly needle: string }
  | { readonly kind: 'io-field-missing'; readonly pointer: string; readonly fieldName: string }
  | { readonly kind: 'chaining-cycle' }
  | {
      /** pointer 가 가리키는 경로가 주어진 repo 트리에 없다(M02 — 파일 존재는 트리가 있어야 판정된다). */
      readonly kind: 'referenced-path-absent';
      readonly pointer: string;
      readonly tree: readonly string[];
    };

export type InvalidFixtureSubject =
  | {
      readonly kind: 'instance';
      readonly schemaId: string;
      /** `schema-error` 는 스키마가 잡는 규칙, `schema-clean` 은 스키마를 통과하고 의미론만 위반한다. */
      readonly expectation: 'schema-error' | 'schema-clean';
      /** `schema-error` 일 때 모든 오류가 이 JSON Pointer 하위여야 한다(다른 규칙에 번지지 않았다는 증거). */
      readonly errorPointerPrefix?: string;
      readonly witness?: FixtureWitness;
      /** 같은 술어가 거짓이어야 하는 정상 fixture. */
      readonly referenceValidPath?: string;
    }
  | { readonly kind: 'case' };

export type InvalidFixture = {
  readonly ruleId: RejectRuleId;
  readonly path: string;
  readonly subject: InvalidFixtureSubject;
  readonly noteKo: string;
};

export const INVALID_FIXTURES: readonly InvalidFixture[] = [
  {
    ruleId: 'M01',
    path: 'invalid/M01/manifest.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.manifestV0,
      expectation: 'schema-error',
      errorPointerPrefix: '/interface',
    },
    noteKo:
      'model 선언에 interface.output 이 없다 — 선언 문법 위반만 있고 다른 규칙에는 걸리지 않는다.',
  },
  {
    ruleId: 'M02',
    path: 'invalid/M02/manifest.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.manifestV0,
      expectation: 'schema-clean',
      witness: {
        kind: 'referenced-path-absent',
        pointer: '/data/files',
        tree: ['manifest.json', 'data/coil-1.jsonl'],
      },
      referenceValidPath: 'valid/manifest-v0.dataset.json',
    },
    noteKo:
      'dataset 선언의 data.files 가 트리에 없는 파일을 가리킨다 — 문법은 통과하고 참조만 어긋난다.',
  },
  {
    ruleId: 'M03',
    path: 'invalid/M03/manifest.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.manifestV1,
      expectation: 'schema-clean',
    },
    noteKo:
      '문법 v1 model 선언의 domain.process 에 코드 목록 밖 값(eddy_current)이 있다 — 문법은 통과하고 표준 0.1 프로필만 어긋난다(draft 라 참고 등급).',
  },
  {
    ruleId: 'R01',
    path: 'invalid/R01/model-manifest.bad-standard-version.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
      expectation: 'schema-error',
      errorPointerPrefix: '/standard_version',
    },
    noteKo: 'standard_version 이 문자열이 아니다 — 형식 위반만 있고 다른 규칙에는 걸리지 않는다.',
  },
  {
    ruleId: 'R02',
    path: 'invalid/R02/envelope.missing-recipe.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.envelope,
      expectation: 'schema-error',
      errorPointerPrefix: '/meta',
    },
    noteKo: 'meta 에서 recipe 만 빠졌다 — 결합 불변식 위반이라 R01 이 아니라 R02 에 귀속된다.',
  },
  {
    ruleId: 'R03',
    path: 'invalid/R03/model-manifest.empty-label.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
      expectation: 'schema-error',
      errorPointerPrefix: '/allowed_labels',
    },
    noteKo: '허용 레이블 집합에 빈 값이 섞였다 — 오류가 allowed_labels 안으로 한정된다.',
  },
  {
    ruleId: 'R04',
    path: 'invalid/R04/function-declaration.retrain-missing-mode.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.functionDeclaration,
      expectation: 'schema-clean',
      witness: { kind: 'io-field-missing', pointer: '/input', fieldName: 'mode' },
      referenceValidPath: 'valid/function-declaration.retrain.json',
    },
    noteKo: 'retrain 선언에 mode 인자가 없다 — 스키마는 통과하고 의무 시그니처만 어긋난다.',
  },
  {
    ruleId: 'R05',
    path: 'invalid/R05/module-manifest.cycle.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.moduleManifest,
      expectation: 'schema-clean',
      witness: { kind: 'chaining-cycle' },
      referenceValidPath: 'valid/module-manifest.two-models.json',
    },
    noteKo: '두 모델이 서로의 출력을 입력으로 선언했다 — 순환 참조라 chaining 계약만 위반한다.',
  },
  {
    ruleId: 'R06',
    path: 'invalid/R06/model-manifest.embedded-secret.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
      expectation: 'schema-clean',
      witness: { kind: 'text-contains', pointer: '/purpose', needle: 'aws_secret_access_key' },
      referenceValidPath: 'valid/model-manifest.full.json',
    },
    noteKo: '목적 문구에 자격증명 형태 문자열이 섞였다. 값은 동작하지 않는 가짜 sentinel 이다.',
  },
  {
    ruleId: 'R07',
    path: 'invalid/R07/case.private-code-import.json',
    subject: { kind: 'case' },
    noteKo: '공개물이 허브 상용 모듈을 import 한다 — 파일 목록과 비공개 모듈 목록 대조가 필요하다.',
  },
  {
    ruleId: 'R08',
    path: 'invalid/R08/case.missing-owner-approval.json',
    subject: { kind: 'case' },
    noteKo: '승인 이력이 0건이다 — 허브의 등재 요청과 승인 대장이 필요하다.',
  },
  {
    ruleId: 'R09',
    path: 'invalid/R09/envelope.worker-personal-data.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.envelope,
      expectation: 'schema-clean',
      witness: { kind: 'text-contains', pointer: '/meta/source', needle: '010-0000-0000' },
      referenceValidPath: 'valid/envelope.inline.json',
    },
    noteKo: '발생원 문구에 작업자 이름과 연락처가 섞였다. 값은 실재하지 않는 예시다.',
  },
  {
    ruleId: 'R10',
    path: 'invalid/R10/case.pickle-scan-failed.json',
    subject: { kind: 'case' },
    noteKo: '외부 스캐너 결과가 필요하다 — 로컬 선언만으로는 판정할 근거가 없다.',
  },
  {
    ruleId: 'R11',
    path: 'invalid/R11/case.cla-unsigned.json',
    subject: { kind: 'case' },
    noteKo: 'CLA 대장 조회가 필요하다 — 기여자 명단은 허브가 갖는다.',
  },
  {
    ruleId: 'R12',
    path: 'invalid/R12/model-manifest.no-license.json',
    subject: {
      kind: 'instance',
      schemaId: FIXTURE_SCHEMA_IDS.modelManifest,
      expectation: 'schema-clean',
      witness: { kind: 'json-pointer-absent', pointer: '/license' },
      referenceValidPath: 'valid/model-manifest.full.json',
    },
    noteKo: '라이선스 미선언. 스키마에서 optional 로 두어 R01 과 이중 귀속되지 않게 했다.',
  },
];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** JSON Pointer 로 값을 꺼낸다. 경로가 없으면 `undefined`. */
export const pointerValue = (data: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .filter((segment) => segment.length > 0)
    .reduce<unknown>((accumulator, segment) => {
      if (isRecord(accumulator)) {
        return accumulator[segment];
      }
      return Array.isArray(accumulator) ? accumulator[Number(segment)] : undefined;
    }, data);

const ioFieldNames = (value: unknown): readonly string[] => {
  if (!isRecord(value) || !Array.isArray(value.fields)) {
    return [];
  }
  return value.fields.flatMap((field) =>
    isRecord(field)
      ? [...(typeof field.name === 'string' ? [field.name] : []), ...ioFieldNames(field)]
      : [],
  );
};

/** 모듈 매니페스트의 모듈 내 chaining 선언에 순환이 있는지. */
export const hasChainingCycle = (value: unknown): boolean => {
  if (!isRecord(value) || !Array.isArray(value.models)) {
    return false;
  }
  const edges = new Map<string, string>();
  for (const model of value.models) {
    const source = isRecord(model) ? model.input_from : undefined;
    if (isRecord(model) && typeof model.model_id === 'string' && isRecord(source)) {
      if (source.kind === 'model' && typeof source.model_id === 'string') {
        edges.set(model.model_id, source.model_id);
      }
    }
  }
  return [...edges.keys()].some((start) => {
    const seen = new Set<string>();
    let cursor: string | undefined = start;
    while (cursor !== undefined && !seen.has(cursor)) {
      seen.add(cursor);
      cursor = edges.get(cursor);
    }
    return cursor === start;
  });
};

/** 술어가 참이면 그 fixture 가 실제로 그 규칙을 위반한다는 뜻이다. */
export const evaluateWitness = (witness: FixtureWitness, data: unknown): boolean => {
  if (witness.kind === 'json-pointer-absent') {
    return pointerValue(data, witness.pointer) === undefined;
  }
  if (witness.kind === 'text-contains') {
    const value = pointerValue(data, witness.pointer);
    return typeof value === 'string' && value.includes(witness.needle);
  }
  if (witness.kind === 'referenced-path-absent') {
    const value = pointerValue(data, witness.pointer);
    return typeof value === 'string' && !witness.tree.includes(value);
  }
  if (witness.kind === 'io-field-missing') {
    return !ioFieldNames(pointerValue(data, witness.pointer)).includes(witness.fieldName);
  }
  return hasChainingCycle(data);
};
