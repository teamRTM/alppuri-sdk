// SPDX-License-Identifier: Apache-2.0
/** 표준 문서 4장 생성 표 — 문법 스키마에서 최상위 필드와 입출력 값 선언 유형을 그린다. */
import { describe, expect, it } from 'vitest';

import { loadSchemaFile } from '../src/schemas.js';
import { renderInterfaceFieldKinds, renderTopLevelFields } from '../src/standard-grammar-tables.js';

const grammar = loadSchemaFile('manifest-v1.schema.json');
const rowOf = (table: string, field: string): string =>
  table.split('\n').find((line) => line.startsWith(`| \`${field}\` |`)) ?? '';

describe('renderTopLevelFields — 실 문법 v1', () => {
  const table = renderTopLevelFields(grammar, [
    { kind: 'dataset', name: 'd', document: { kind: 'dataset', data: { files: 'a.jsonl' } } },
    {
      kind: 'model',
      name: 'm',
      document: { manifest_version: '1', standard: '0.1', kind: 'model' },
    },
  ]);

  it('필수, kind 조건 필수, 선택을 가른다', () => {
    expect(rowOf(table, 'standard')).toContain('| string | 예 |');
    expect(rowOf(table, 'owner')).toContain('| 아니오 |');
    expect(rowOf(table, 'data')).toContain('| kind 가 dataset 일 때 |');
    expect(rowOf(table, 'examples')).toContain(
      'kind 가 function, model, generator, composite 일 때',
    );
  });

  it('타입은 const, enum, 참조를 풀어 적고 검사 규칙에 형식과 M02, M03 을 붙인다', () => {
    expect(rowOf(table, 'manifest_version')).toContain('const `"1"`');
    expect(rowOf(table, 'kind')).toContain('enum: `dataset`, `function`');
    expect(rowOf(table, 'run')).toContain('| object |');
    expect(rowOf(table, 'standard')).toContain('M01 형식 `^\\d+\\.\\d+$`');
    expect(rowOf(table, 'examples')).toContain('M02(');
    expect(rowOf(table, 'domain')).toContain('M03(');
  });

  it('예 칸은 첫 예제의 스칼라 값, 객체면 부속서 A 의 예제를 가리키고 없으면 비운다', () => {
    expect(rowOf(table, 'standard')).toContain('| `"0.1"` |');
    expect(rowOf(table, 'kind')).toContain('| `"dataset"` |');
    expect(rowOf(table, 'data')).toContain('부속서 A 의 `dataset/d`');
    expect(rowOf(table, 'owner')).toMatch(/\| {2}\| M01/u);
  });
});

describe('renderTopLevelFields — 모양이 빈 문법', () => {
  it('required, allOf, 설명, 타입이 없어도 표를 그린다', () => {
    const table = renderTopLevelFields(
      {
        $id: 'urn:t',
        properties: {
          a: { oneOf: [{ type: 'string' }, { type: 'array' }] },
          b: { $ref: '#/$defs/missing' },
          c: { $ref: 'other.json' },
        },
        allOf: [{ if: { properties: { kind: { const: 'x' } } }, then: {} }],
      },
      [],
    );

    expect(rowOf(table, 'a')).toBe('| `a` | string 또는 array | 아니오 |  |  | M01 |');
    expect(rowOf(table, 'b')).toBe('| `b` |  | 아니오 |  |  | M01 |');
    expect(rowOf(table, 'c')).toBe('| `c` |  | 아니오 |  |  | M01 |');
    expect(renderTopLevelFields({ $id: 'urn:t' }, []).split('\n')).toHaveLength(2);
  });
});

describe('renderInterfaceFieldKinds', () => {
  it('실 문법의 con, cat, ref, str 를 필수와 선택 속성으로 가른다', () => {
    const table = renderInterfaceFieldKinds(grammar);

    expect(rowOf(table, 'con')).toContain('`min`(최소값.), `max`(최대값.), `interval`(');
    expect(rowOf(table, 'cat')).toContain('`categories`(허용 카테고리 값 집합.), `codelist`(');
    expect(rowOf(table, 'ref')).toContain('`count`(참조 개수.)');
    expect(rowOf(table, 'str')).toContain('|  | `max_length`(');
  });

  it('ioConfig 가 없거나 설명 없는 속성은 빈 칸과 이름만 적는다', () => {
    expect(renderInterfaceFieldKinds({ $id: 'urn:t' }).split('\n')).toHaveLength(2);
    const table = renderInterfaceFieldKinds({
      $id: 'urn:t',
      $defs: {
        ioConfig: {
          allOf: [{ then: { properties: { kind: { const: 'z' }, n: {} }, required: ['n'] } }, {}],
        },
      },
    });

    expect(rowOf(table, 'z')).toBe('| `z` |  | `n` |  |');
  });
});
