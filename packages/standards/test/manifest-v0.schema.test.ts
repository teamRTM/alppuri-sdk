// SPDX-License-Identifier: Apache-2.0
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

import { loadAllSchemas } from '../src/schemas.js';
import { STANDARD_VERSION } from '../src/version.js';

const MANIFEST_V0_ID = `https://standards.rtm.ai/alppuri/${STANDARD_VERSION}/manifest-v0.schema.json`;

const validator = (() => {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  for (const document of loadAllSchemas()) {
    ajv.addSchema(document);
  }
  const validate = ajv.getSchema(MANIFEST_V0_ID);
  if (validate === undefined) {
    throw new Error('manifest-v0 스키마가 레지스트리에 없다');
  }
  return validate;
})();

const io = {
  description: '값',
  fields: [{ name: 'x', description: 'x', config: { kind: 'con', min: 0, max: 1, interval: 0.1 } }],
};

const base = {
  manifest_version: '0',
  id: 'prop-predictor',
  version: '0.3.1',
  license: 'CC-BY-4.0',
  description: '설명',
};

const executable = (kind: string): Record<string, unknown> => ({
  ...base,
  kind,
  interface: { input: io, output: io },
  run: { build: 'Dockerfile', port: 8080, protocol: 'http-json' },
  examples: [{ input: 'examples/a.json' }],
});

const dataset = {
  ...base,
  kind: 'dataset',
  interface: { output: io },
  data: { files: 'data/*.jsonl', format: 'jsonl' },
};

const composite = {
  ...base,
  kind: 'composite',
  interface: { input: io, output: io },
  components: { prop: { ref: 'demolab/prop-predictor', version: '0.3.1' } },
  steps: [{ use: 'prop', input: '$input' }],
  output: { x: '$prop.x' },
  examples: [{ from_dataset: { ref: 'demolab/eddy-current-samples', limit: 5 } }],
};

const errorsOf = (value: unknown): readonly string[] => {
  validator(value);
  return (validator.errors ?? []).map((error) => `${error.instancePath} ${error.keyword}`);
};

describe('선언 문법 v0 스키마', () => {
  it.each([
    ['function', executable('function')],
    ['model', executable('model')],
    ['generator', executable('generator')],
    ['dataset', dataset],
    ['composite', composite],
  ])('kind %s 의 최소 선언을 받는다 (owner 없이)', (_kind, manifest) => {
    expect(errorsOf(manifest)).toEqual([]);
  });

  it('extra 에는 무엇이 들어 있어도 검사하지 않는다', () => {
    expect(errorsOf({ ...dataset, extra: { anything: [1, { deep: true }], L: 'L1' } })).toEqual([]);
  });

  it('str config 는 max_length 를 선택으로 받는다', () => {
    const str = {
      description: '레코드',
      fields: [
        { name: 's', description: '시리얼', config: { kind: 'str' } },
        { name: 't', description: '태그', config: { kind: 'str', max_length: 16 } },
      ],
    };

    expect(errorsOf({ ...dataset, interface: { output: str } })).toEqual([]);
    expect(
      errorsOf({
        ...dataset,
        interface: {
          output: {
            ...str,
            fields: [{ name: 's', description: 's', config: { kind: 'str', max_length: 0 } }],
          },
        },
      }),
    ).not.toEqual([]);
  });

  it.each([
    [
      'model 의 interface.output 누락',
      { ...executable('model'), interface: { input: io } },
      '/interface required',
    ],
    [
      'model 의 interface.input 누락',
      { ...executable('model'), interface: { output: io } },
      '/interface required',
    ],
    ['실행형의 run 누락', { ...executable('function'), run: undefined }, ' required'],
    [
      '실행형 예제의 input 누락',
      { ...executable('model'), examples: [{ expect: 'b.json' }] },
      '/examples/0 required',
    ],
    ['dataset 의 data 누락', { ...dataset, data: undefined }, ' required'],
    ['composite 의 steps 누락', { ...composite, steps: undefined }, ' required'],
    ['최상위 오타 필드', { ...dataset, licence: 'MIT' }, ' additionalProperties'],
    ['manifest_version 이 숫자', { ...dataset, manifest_version: 0 }, '/manifest_version const'],
    ['모르는 kind', { ...dataset, kind: 'space' }, '/kind enum'],
    ['semver 가 아닌 version', { ...dataset, version: 'v1' }, '/version pattern'],
  ])('%s 는 거부한다', (_name, manifest, expected) => {
    const cleaned = JSON.parse(JSON.stringify(manifest)) as unknown;

    expect(errorsOf(cleaned)).toContain(expected);
  });
});
