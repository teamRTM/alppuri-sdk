// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 선언 검사 4종: R01 스키마와 규칙 귀속, R02 meta 결합 불변식, R03 허용 레이블, R04 의무 시그니처.
 * 양성과 음성을 쌍으로 둔다 — 보호를 걷어내면 RED 가 되게 한다.
 */
import { describe, expect, it } from 'vitest';

import { isRecord } from '../src/documents.js';
import { checkLabels } from '../src/checks/labels.js';
import {
  checkMandatoryInterfaces,
  MANDATORY_INTERFACE_COUNT,
  MANDATORY_SIGNATURES,
  findMandatorySignature,
} from '../src/checks/mandatory-interfaces.js';
import { checkMetaInvariant, META_INVARIANT_FIELDS } from '../src/checks/meta-invariant.js';
import {
  attributeSchemaViolation,
  checkSchema,
  createSchemaValidator,
  standardSchemaValidator,
} from '../src/checks/schema-check.js';
import { asDocument } from './fakes/target-document.js';
import { loadFixture } from './fixture-corpus.js';

const envelope = (): Record<string, unknown> => {
  const value = loadFixture('valid/envelope.inline.json');
  if (!isRecord(value)) {
    throw new Error('봉투 fixture 가 객체가 아니다');
  }
  return value;
};

const withMeta = (overrides: Record<string, unknown>): unknown => {
  const base = envelope();
  const meta = isRecord(base.meta) ? base.meta : {};
  return { ...base, meta: { ...meta, ...overrides } };
};

const modelManifest = (): Record<string, unknown> => {
  const value = loadFixture('valid/model-manifest.full.json');
  if (!isRecord(value)) {
    throw new Error('매니페스트 fixture 가 객체가 아니다');
  }
  return value;
};

describe('R01 — 스키마 검증과 규칙 귀속', () => {
  it('정상 fixture 는 오류를 내지 않는다', () => {
    expect(checkSchema(asDocument(modelManifest()))).toEqual([]);
    expect(checkSchema(asDocument(envelope()))).toEqual([]);
  });

  it('오류 위치로 가장 구체적인 규칙 1건에 귀속시킨다', () => {
    expect(
      attributeSchemaViolation({
        pointer: '/standard_version',
        keyword: 'type',
        schemaPath: '#/x',
      }),
    ).toBe('R01');
    expect(
      attributeSchemaViolation({ pointer: '/meta', keyword: 'required', schemaPath: '#/x' }),
    ).toBe('R02');
    expect(
      attributeSchemaViolation({ pointer: '/meta/product', keyword: 'enum', schemaPath: '#/x' }),
    ).toBe('R02');
    expect(
      attributeSchemaViolation({
        pointer: '/allowed_labels/1',
        keyword: 'minLength',
        schemaPath: '#/x',
      }),
    ).toBe('R03');
    expect(
      attributeSchemaViolation({
        pointer: '/models/2/allowed_labels',
        keyword: 'minItems',
        schemaPath: '#/x',
      }),
    ).toBe('R03');
    expect(
      attributeSchemaViolation({ pointer: '/metadata', keyword: 'type', schemaPath: '#/x' }),
    ).toBe('R01');
  });

  it('형식 위반을 pointer 와 keyword 가 붙은 finding 으로 옮긴다', () => {
    const findings = checkSchema(asDocument({ ...modelManifest(), standard_version: 3 }));

    expect(findings.map((finding) => finding.ruleId)).toContain('R01');
    expect(findings[0]).toMatchObject({
      status: 'fail',
      pointer: '/standard_version',
      detail: { kind: 'schema-error', keyword: 'type' },
    });
  });

  it('detail 에 검사 대상 값이 들어가지 않는다 (형식 위치만 담는다)', () => {
    const SENTINEL = 'FAKE-DO-NOT-USE-0000';
    const findings = checkSchema(
      asDocument({ ...modelManifest(), standard_version: { s: SENTINEL } }),
    );

    expect(findings.length).toBeGreaterThan(0);
    expect(JSON.stringify(findings)).not.toContain(SENTINEL);
  });

  it('표준 스키마가 없는 문서 종류는 판정하지 않는다', () => {
    expect(checkSchema(asDocument({ task: 'classification', metrics: ['accuracy'] }))).toEqual([]);
  });

  it('등록되지 않은 스키마 id 를 물으면 조용히 넘긴다 (검증기 자체가 판정 근거를 만들지 않는다)', () => {
    const empty = createSchemaValidator([]);

    expect(empty.knows('https://example.invalid/none.schema.json')).toBe(false);
    expect(empty.validate('https://example.invalid/none.schema.json', { any: true })).toEqual({
      violations: [],
      truncated: false,
    });
  });

  it('공용 검증기는 표준 스키마 전부를 알고 같은 인스턴스를 재사용한다', () => {
    const validator = standardSchemaValidator();

    expect(validator).toBe(standardSchemaValidator());
    expect(
      validator.knows('https://standards.rtm.ai/alppuri/v0.1-draft/envelope.schema.json'),
    ).toBe(true);
  });
});

describe('R02 — meta 결합 불변식', () => {
  it('9개 필드가 결합 불변식의 전부다', () => {
    expect([...META_INVARIANT_FIELDS]).toEqual([
      'unit_id',
      'product',
      'recipe',
      'timestamp',
      'source',
      'stage',
      'processing',
      'sources',
      'lineage',
    ]);
  });

  it('정상 봉투는 통과한다', () => {
    expect(checkMetaInvariant(asDocument(envelope()))).toEqual([]);
  });

  it('필드마다 누락을 잡는다 (한 필드를 빼면 그 필드가 사유가 된다)', () => {
    const reasons = META_INVARIANT_FIELDS.map((field) => {
      const base = envelope();
      const meta = isRecord(base.meta) ? { ...base.meta } : {};
      delete meta[field];
      const findings = checkMetaInvariant(asDocument({ ...base, meta }));
      return findings.map((finding) =>
        finding.detail.kind === 'meta-invariant'
          ? `${finding.detail.reason}:${finding.detail.field}`
          : 'other',
      );
    });

    expect(reasons).toEqual(META_INVARIANT_FIELDS.map((field) => [`missing_field:${field}`]));
  });

  it('빈 문자열과 빈 객체는 값이 있는 것으로 보지 않는다', () => {
    expect(checkMetaInvariant(asDocument(withMeta({ recipe: '' })))).toHaveLength(1);
    expect(checkMetaInvariant(asDocument(withMeta({ product: {} })))).toHaveLength(1);
  });

  it('meta 블록 자체가 없으면 meta 를 사유로 잡는다', () => {
    const findings = checkMetaInvariant(asDocument({ meta: 'not-an-object', payload: {} }));

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ pointer: '/meta', detail: { field: 'meta' } });
  });

  it('L3 봉투의 시각이 자기 시간창 밖이면 잡는다', () => {
    const outside = withMeta({
      timestamp: '2026-08-19T09:00:00Z',
      product: {
        level: 'L3',
        window: {
          source: 'press-line-2',
          from: '2026-08-19T04:00:00Z',
          to: '2026-08-19T05:00:00Z',
        },
      },
    });
    const inside = withMeta({
      timestamp: '2026-08-19T04:30:00Z',
      product: {
        level: 'L3',
        window: {
          source: 'press-line-2',
          from: '2026-08-19T04:00:00Z',
          to: '2026-08-19T05:00:00Z',
        },
      },
    });

    expect(checkMetaInvariant(asDocument(outside))[0]).toMatchObject({
      detail: { reason: 'timestamp_outside_window', field: 'timestamp' },
    });
    expect(checkMetaInvariant(asDocument(inside))).toEqual([]);
  });

  /**
   * 내부 작업 V3 — offset 이 없는 시각은 실행 환경 TZ 로 해석돼 같은 문서가 서버 설정에 따라
   * 시간창 안이기도 밖이기도 하다. 그런 값은 **판정에 도달하지 못한다**(형식은 스키마 소관).
   */
  it.each([
    ['형식이 깨졌으면', '어제'],
    // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력이다.
    ['offset 이 없으면', '2026-08-19T09:00:00'],
    ['날짜 라벨뿐이면', '2026-08-19'],
  ])('시각이 %s 시간창 판정을 하지 않는다', (label, timestamp) => {
    const broken = withMeta({
      timestamp,
      product: {
        level: 'L3',
        window: { source: 's', from: '2026-08-19T04:00:00Z', to: '2026-08-19T05:00:00Z' },
      },
    });

    expect(
      checkMetaInvariant(asDocument(broken)).filter(
        (finding) =>
          finding.detail.kind === 'meta-invariant' &&
          finding.detail.reason === 'timestamp_outside_window',
      ),
      label,
    ).toEqual([]);
  });

  it('시간창 경계에 offset 이 없으면 판정하지 않는다', () => {
    const broken = withMeta({
      timestamp: '2026-08-19T09:00:00Z',
      product: {
        level: 'L3',
        // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력이다.
        window: { source: 's', from: '2026-08-19T04:00:00', to: '2026-08-19T05:00:00Z' },
      },
    });

    expect(
      checkMetaInvariant(asDocument(broken)).filter(
        (finding) =>
          finding.detail.kind === 'meta-invariant' &&
          finding.detail.reason === 'timestamp_outside_window',
      ),
    ).toEqual([]);
  });

  it('offset 이 붙은 시각은 그 offset 대로 해석한다', () => {
    // `+09:00` 의 13:30 은 04:30Z 라 시간창 안이다. offset 을 버리고 읽으면 밖으로 뒤집힌다.
    const inside = withMeta({
      timestamp: '2026-08-19T13:30:00+09:00',
      product: {
        level: 'L3',
        window: { source: 's', from: '2026-08-19T04:00:00Z', to: '2026-08-19T05:00:00Z' },
      },
    });

    expect(checkMetaInvariant(asDocument(inside))).toEqual([]);
  });

  it('자기 unit_id 를 원천으로 선언하면 잡는다', () => {
    const selfSource = withMeta({ sources: ['press-2-2026-08-19-000431'] });

    expect(checkMetaInvariant(asDocument(selfSource))[0]).toMatchObject({
      pointer: '/meta/sources',
      detail: { reason: 'self_referencing_source' },
    });
  });

  it('봉투가 아닌 문서는 판정하지 않는다', () => {
    expect(checkMetaInvariant(asDocument(modelManifest()))).toEqual([]);
  });
});

describe('R03 — 허용 레이블 집합', () => {
  it('정상 매니페스트는 통과한다', () => {
    expect(checkLabels(asDocument(modelManifest()))).toEqual([]);
  });

  it('집합이 없거나 비면 undeclared 다', () => {
    const withoutLabels = Object.fromEntries(
      Object.entries(modelManifest()).filter(([key]) => key !== 'allowed_labels'),
    );

    expect(checkLabels(asDocument(withoutLabels))[0]).toMatchObject({
      ruleId: 'R03',
      pointer: '/allowed_labels',
      detail: { reason: 'undeclared', labels: [] },
    });
    expect(checkLabels(asDocument({ ...modelManifest(), allowed_labels: [] }))[0]).toMatchObject({
      detail: { reason: 'undeclared' },
    });
  });

  it('규약 밖 레이블 값을 모아서 잡는다', () => {
    const findings = checkLabels(
      asDocument({ ...modelManifest(), allowed_labels: ['OK', '', 'crack', 'BURR'] }),
    );

    expect(findings.map((finding) => finding.detail)).toContainEqual({
      kind: 'label',
      reason: 'malformed_label',
      labels: ['', 'crack'],
    });
  });

  it('출력 레이블 필드가 선언 집합을 벗어나면 잡는다', () => {
    const findings = checkLabels(asDocument({ ...modelManifest(), allowed_labels: ['OK'] }));

    expect(findings.map((finding) => finding.detail)).toContainEqual({
      kind: 'label',
      reason: 'label_out_of_declared_set',
      labels: ['CRACK', 'BURR'],
    });
  });

  it('레이블 필드 이름이 아닌 카테고리 필드는 레이블로 보지 않는다 (오탐 0)', () => {
    const manifest = modelManifest();
    const findings = checkLabels(
      asDocument({
        ...manifest,
        output: {
          description: '결과',
          fields: [
            {
              name: 'accepted',
              description: '접수 여부',
              config: { kind: 'cat', categories: ['true', 'false'] },
            },
          ],
        },
      }),
    );

    expect(findings).toEqual([]);
  });

  it('모듈 매니페스트는 모델마다 pointer 가 달라진다', () => {
    const findings = checkLabels(
      asDocument({
        standard_version: 'v0.1-draft',
        models: [{ model_id: 'a' }, { model_id: 'b' }],
      }),
    );

    expect(findings.map((finding) => finding.pointer)).toEqual([
      '/models/0/allowed_labels',
      '/models/1/allowed_labels',
    ]);
  });
});

describe('R04 — 9 의무 인터페이스', () => {
  const retrain = (): Record<string, unknown> => {
    const value = loadFixture('valid/function-declaration.retrain.json');
    if (!isRecord(value)) {
      throw new Error('function 선언 fixture 가 객체가 아니다');
    }
    return value;
  };

  it('시그니처가 고정된 3건만 대조한다 (나머지는 다른 축에서 판정한다)', () => {
    expect(MANDATORY_INTERFACE_COUNT).toBe(9);
    expect(MANDATORY_SIGNATURES.map((signature) => signature.functionId)).toEqual([
      'retrain',
      'infer',
      'evaluate',
    ]);
    expect(findMandatorySignature('load-window-extractor')).toBeUndefined();
  });

  it('규격대로 선언한 retrain 은 통과한다', () => {
    expect(checkMandatoryInterfaces(asDocument(retrain()))).toEqual([]);
  });

  it('인자가 빠지면 기대 집합과 선언 집합을 함께 담아 잡는다', () => {
    const missing = loadFixture('invalid/R04/function-declaration.retrain-missing-mode.json');

    expect(checkMandatoryInterfaces(asDocument(missing))[0]).toMatchObject({
      ruleId: 'R04',
      pointer: '/input',
      detail: {
        kind: 'signature',
        functionId: 'retrain',
        reason: 'missing_field',
        expectedFields: ['model_id', 'data', 'mode'],
        declaredFields: ['model_id', 'data'],
      },
    });
  });

  it('동결(major ≥ 1) 이후 인자를 더하면 호환 파괴로 잡는다', () => {
    const base = retrain();
    const input =
      isRecord(base.input) && Array.isArray(base.input.fields) ? base.input : { fields: [] };
    const extended = {
      ...base,
      version: '1.0.0',
      input: {
        ...input,
        fields: [
          ...(Array.isArray(input.fields) ? input.fields : []),
          { name: 'tenant', description: '테넌트', config: { kind: 'ref', count: 1 } },
        ],
      },
    };

    expect(checkMandatoryInterfaces(asDocument(extended))[0]).toMatchObject({
      detail: { reason: 'frozen_incompatible_change' },
    });
    expect(checkMandatoryInterfaces(asDocument({ ...extended, version: '0.1.0' }))).toEqual([]);
  });

  it('버전이 semver 가 아니면 동결본으로 보지 않는다', () => {
    const base = retrain();
    const input = isRecord(base.input) ? base.input : {};
    const extended = {
      ...base,
      version: 'latest',
      input: {
        ...input,
        fields: [
          ...(Array.isArray(input.fields) ? input.fields : []),
          { name: 'tenant', description: '테넌트', config: { kind: 'ref', count: 1 } },
        ],
      },
    };

    expect(checkMandatoryInterfaces(asDocument(extended))).toEqual([]);
  });

  it('의무 인터페이스가 아닌 함수와 function 선언이 아닌 문서는 판정하지 않는다', () => {
    expect(
      checkMandatoryInterfaces(
        asDocument(loadFixture('valid/function-declaration.preprocessing.json')),
      ),
    ).toEqual([]);
    expect(checkMandatoryInterfaces(asDocument(modelManifest()))).toEqual([]);
    expect(checkMandatoryInterfaces(asDocument({ function_id: 42 }))).toEqual([]);
  });
});
