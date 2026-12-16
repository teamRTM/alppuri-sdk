// SPDX-License-Identifier: Apache-2.0
/**
 * 선언 문법 v1 스키마 — 설계 문서 3절 예제가 통과 기준이다.
 *
 * 3.2 전체 예제(model)는 글자 그대로 옮긴다. 3.1 최소 예제와 3.3 묶음 예제는 설계 문서가 지면을
 * 아끼려고 v0 에서 그대로 온 필수 항목(io 의 description, con 의 interval, 묶음의 examples)을
 * 생략했다(3절 서문 "나머지는 v0 표본 그대로다"). 여기서는 그 항목만 채워 넣는다.
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

import { loadAllSchemas } from '../src/schemas.js';
import { STANDARD_VERSION } from '../src/version.js';

const MANIFEST_V1_ID = `https://standards.rtm.ai/alppuri/${STANDARD_VERSION}/manifest-v1.schema.json`;

const validator = (() => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  for (const document of loadAllSchemas()) {
    ajv.addSchema(document);
  }
  const validate = ajv.getSchema(MANIFEST_V1_ID);
  if (validate === undefined) {
    throw new Error('manifest-v1 스키마가 레지스트리에 없다');
  }
  return validate;
})();

const errorsOf = (value: unknown): readonly string[] => {
  validator(value);
  return (validator.errors ?? []).map((error) => {
    const params = error.params as Record<string, unknown>;
    const name = params.missingProperty ?? params.additionalProperty;
    const at = typeof name === 'string' ? `${error.instancePath}/${name}` : error.instancePath;
    return `${at} ${error.keyword}`;
  });
};

const con = (min: number, max: number) => ({ kind: 'con', min, max, interval: 0.1 });

const head = (id: string, kind: string, version: string) => ({
  manifest_version: '1',
  standard: '0.1',
  id,
  kind,
  version,
  license: 'LicenseRef-demolab-eval',
});

/** 3.1 model 최소. */
const minimalModel = {
  ...head('prop-predictor', 'model', '0.3.1'),
  description: '와전류 대표값으로 소재 기계적 물성 4종을 예측한다',
  interface: {
    input: {
      description: '대표값',
      fields: [{ name: 'temperature_c', description: '온도', config: con(-10, 80) }],
    },
    output: {
      description: '물성',
      fields: [{ name: 'yield_mpa', description: '항복강도', config: con(100, 800) }],
    },
  },
  run: { build: 'Dockerfile', port: 8080 },
  examples: [{ input: 'examples/coil-078.input.json' }],
  domain: { product_level: 'L1', process: ['eddy-current-inspection'] },
};

/** 3.1 dataset 최소. */
const minimalDataset = {
  ...head('eddy-current-samples', 'dataset', '0.1.0'),
  license: 'CC-BY-4.0',
  description: '와전류 검사 이벤트 참조 데이터',
  interface: {
    output: {
      description: '레코드',
      fields: [{ name: 'serial', description: '시리얼', config: { kind: 'str', max_length: 32 } }],
    },
  },
  data: { files: 'data/*.jsonl', format: 'jsonl' },
  domain: {
    product_level: 'L1',
    process: ['eddy-current-inspection'],
    sensors: { types: ['eddy-current-probe'] },
  },
};

/** 3.1 function 최소(전처리). generator 는 같은 모양에 role 만 synthesis 다. */
const minimalFunction = (kind: 'function' | 'generator', role: string) => ({
  ...head('prep-rep-value', kind, '0.4.1'),
  description: '사이클 raw 에서 주파수별 X/Y 대표값을 뽑는다',
  interface: {
    input: {
      description: '사이클',
      fields: [{ name: 'cycle', description: '사이클', config: { kind: 'ref', count: 8 } }],
    },
    output: {
      description: '대표값',
      fields: [{ name: 'f100k_x', description: '100kHz X', config: con(-2, 2) }],
    },
  },
  run: { build: 'Dockerfile', port: 8080 },
  examples: [{ input: 'examples/cycle-0873.input.json' }],
  domain: { role },
});

/** 3.2 전체 예제(model) — 글자 그대로. */
const fullModel = {
  ...head('pass-fail-judge', 'model', '0.1.0'),
  owner: 'demolab',
  description: '예측 물성으로 소재 양불을 판정한다',
  interface: {
    input: {
      description: '예측 물성',
      fields: [
        { name: 'yield_mpa', description: '항복강도(MPa)', config: con(100, 800) },
        { name: 'tensile_mpa', description: '인장강도(MPa)', config: con(200, 1000) },
      ],
    },
    output: {
      description: '판정',
      fields: [
        {
          name: 'pass',
          description: '양불',
          config: { kind: 'cat', codelist: 'judgement-2class' },
        },
        { name: 'reason', description: '판정 근거', config: { kind: 'str', max_length: 200 } },
      ],
    },
  },
  run: { build: 'Dockerfile', port: 8080, protocol: 'http-json', timeout_seconds: 30 },
  examples: [
    {
      input: 'examples/coil-078.input.json',
      expect: 'examples/coil-078.output.json',
      tolerance: 0.05,
    },
  ],
  domain: {
    product_level: 'L1',
    process: ['eddy-current-inspection'],
    sensors: { types: ['eddy-current-probe'], channels: 8 },
    materials: ['SPCC'],
    labels: ['OK', 'NG'],
    retrain: { modes: ['full', 'adapt'] },
    semantic_id: '',
  },
  'x-demolab': { variant: { material: 'SPCC-1.2t', site: 'edge-01' } },
};

/** 3.3 묶음 예제. */
const composite = {
  ...head('material-pass-fail', 'composite', '0.1.0'),
  description: '와전류 측정에서 소재 양불 판정까지의 레퍼런스 파이프라인',
  interface: {
    input: {
      description: '사이클',
      fields: [{ name: 'cycle', description: '사이클', config: { kind: 'ref', count: 8 } }],
    },
    output: {
      description: '판정',
      fields: [
        {
          name: 'pass',
          description: '양불',
          config: { kind: 'cat', codelist: 'judgement-2class' },
        },
      ],
    },
  },
  components: {
    prep: { ref: 'demolab/prep-rep-value', version: '0.4.1' },
    prop: { ref: 'demolab/prop-predictor', version: '0.3.1' },
    judge: { ref: 'demolab/pass-fail-judge', version: '0.1.0' },
  },
  steps: [
    { use: 'prep', input: { cycle: '$input.cycle' } },
    { use: 'prop', input: { rep_values: '$prep.rep_values' } },
    { use: 'judge', input: '$prop' },
  ],
  output: { pass: '$judge.pass' },
  examples: [{ input: 'examples/cycle-0873.input.json' }],
  domain: { process: ['eddy-current-inspection'] },
};

const withoutKey = (value: Record<string, unknown>, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

const outputConfig = (config: Record<string, unknown>) => ({
  ...minimalModel,
  interface: {
    ...minimalModel.interface,
    output: { description: '판정', fields: [{ name: 'pass', description: '양불', config }] },
  },
});

describe('선언 문법 v1 스키마 — 설계 3절 예제', () => {
  it.each([
    ['3.1 model 최소', minimalModel],
    ['3.1 dataset 최소', minimalDataset],
    ['3.1 function 최소', minimalFunction('function', 'preprocessing')],
    ['3.1 generator 최소', minimalFunction('generator', 'synthesis')],
    ['3.2 model 전체', fullModel],
    ['3.3 composite', composite],
  ])('%s 는 통과한다', (_name, manifest) => {
    expect(errorsOf(manifest)).toEqual([]);
  });

  it('domain 과 x- 확장은 선택이다 (문법은 틀만 본다)', () => {
    expect(errorsOf(withoutKey(minimalModel, 'domain'))).toEqual([]);
  });

  it('x- 확장은 최상위와 domain 안 어디서든 값을 검사하지 않는다', () => {
    expect(
      errorsOf({
        ...minimalModel,
        'x-a': [1, { deep: true }],
        'x-b': null,
        domain: { ...minimalModel.domain, 'x-site': { any: 'thing' } },
      }),
    ).toEqual([]);
  });

  it('cat 은 categories 또는 codelist 둘 중 하나를 쓴다', () => {
    expect(errorsOf(outputConfig({ kind: 'cat', categories: ['OK', 'NG'] }))).toEqual([]);
    expect(errorsOf(outputConfig({ kind: 'cat', codelist: 'judgement-2class' }))).toEqual([]);
  });
});

describe('선언 문법 v1 스키마 — 거부 사본은 지정한 위치에서 실패한다', () => {
  const configAt = '/interface/output/fields/0/config';

  it.each([
    ['standard 누락', withoutKey(minimalModel, 'standard'), '/standard required'],
    ['patch 표기 standard', { ...minimalModel, standard: '0.1.1' }, '/standard pattern'],
    ['숫자 standard', { ...minimalModel, standard: 0.1 }, '/standard type'],
    ['v1 의 extra', { ...minimalModel, extra: { a: 1 } }, '/extra additionalProperties'],
    ['모르는 최상위 키', { ...minimalModel, licence: 'MIT' }, '/licence additionalProperties'],
    ['배열 domain', { ...minimalModel, domain: ['L1'] }, '/domain type'],
    [
      'domain 안의 모르는 키',
      { ...minimalModel, domain: { produt_level: 'L1' } },
      '/domain/produt_level additionalProperties',
    ],
    [
      'manifest_version 이 0',
      { ...minimalModel, manifest_version: '0' },
      '/manifest_version const',
    ],
    [
      'cat 의 categories 와 codelist 동시 사용',
      outputConfig({ kind: 'cat', categories: ['OK'], codelist: 'judgement-2class' }),
      `${configAt} not`,
    ],
    ['cat 에 둘 다 없음', outputConfig({ kind: 'cat' }), `${configAt}/codelist required`],
    [
      '형식이 틀린 codelist id',
      outputConfig({ kind: 'cat', codelist: 'Judgement 2' }),
      `${configAt}/codelist pattern`,
    ],
  ])('%s', (_name, manifest, expected) => {
    expect(errorsOf(manifest)).toContain(expected);
  });
});
