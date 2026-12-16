// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { SCHEMA_REGISTRY } from '../src/schemas.js';
import type { TypeGenSource } from '../src/type-gen.js';
import { generateTypesFromRegistry, generateTypesSource, TypeGenError } from '../src/type-gen.js';

const committedTypes = (): string =>
  readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');

const source = (typeName: string, schema: Record<string, unknown>): TypeGenSource => ({
  typeName,
  document: { $id: 'urn:test', ...schema },
});

describe('생성 타입 drift', () => {
  it('스키마에서 생성한 타입이 커밋된 types.ts 와 바이트 동일하다', () => {
    expect(generateTypesFromRegistry()).toBe(committedTypes());
  });

  it('레지스트리의 모든 typeName 이 생성 파일에 선언돼 있다', () => {
    const generated = committedTypes();

    expect(
      SCHEMA_REGISTRY.filter((entry) => !generated.includes(`export type ${entry.typeName} =`)),
    ).toEqual([]);
  });

  it('생성 파일이 손으로 고치지 말라는 배너와 라이선스 헤더를 담는다', () => {
    const generated = committedTypes();

    expect(generated.startsWith('// SPDX-License-Identifier: Apache-2.0')).toBe(true);
    expect(generated).toContain('이 파일은 생성물이다');
  });
});

describe('타입 생성기 — 어휘별 렌더링', () => {
  it('객체는 required 여부에 따라 optional 표기를 붙이고 description 을 주석으로 남긴다', () => {
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        title: '표본',
        properties: {
          id: { type: 'string', description: '식별자.' },
          size: { type: 'integer' },
          on: { type: 'boolean' },
          nothing: { type: 'null' },
        },
        required: ['id'],
      }),
    ]);

    expect(output).toContain('/** 표본 */');
    expect(output).toContain('  /** 식별자. */');
    expect(output).toContain('  readonly id: string;');
    expect(output).toContain('  readonly size?: number;');
    expect(output).toContain('  readonly on?: boolean;');
    expect(output).toContain('  readonly nothing?: null;');
  });

  it('enum, const, 유니온, 배열, 중첩 객체, 타입 배열, 열린 자리를 렌더링한다', () => {
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        properties: {
          level: { enum: ['L1', 'L2'] },
          kind: { const: 'con' },
          count: { const: 3 },
          choice: { oneOf: [{ type: 'string' }, { type: 'number' }] },
          either: { anyOf: [{ type: 'string' }, { type: 'null' }] },
          tags: { type: 'array', items: { type: 'string' } },
          mixed: { type: 'array', items: { oneOf: [{ type: 'string' }, { type: 'number' }] } },
          loose: { type: 'object' },
          nested: {
            type: 'object',
            properties: { inner: { type: 'string' } },
            required: ['inner'],
          },
          maybe: { type: ['string', 'null'] },
          open: { description: '값을 열어 둔 자리.' },
        },
        required: [],
      }),
    ]);

    expect(output).toContain("readonly level?: 'L1' | 'L2';");
    expect(output).toContain("readonly kind?: 'con';");
    expect(output).toContain('readonly count?: 3;');
    expect(output).toContain('readonly choice?: string | number;');
    expect(output).toContain('readonly either?: string | null;');
    expect(output).toContain('readonly tags?: readonly string[];');
    expect(output).toContain('readonly mixed?: readonly (string | number)[];');
    expect(output).toContain('readonly loose?: Readonly<Record<string, unknown>>;');
    expect(output).toContain('    readonly inner: string;');
    expect(output).toContain('readonly maybe?: string | null;');
    expect(output).toContain('readonly open?: unknown;');
  });

  it('allOf 는 교차 타입이 되고 판정만 하는 subschema(if/then)는 무시한다', () => {
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        allOf: [
          { $ref: '#/$defs/base' },
          { if: { properties: { a: { const: 'x' } } }, then: { required: ['b'] } },
        ],
        properties: { b: { type: 'string' } },
        required: ['b'],
        $defs: { base: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } },
      }),
    ]);

    expect(output).toContain('export type Sample = SampleBase & {');
    expect(output).toContain('export type SampleBase = {');
    expect(output).not.toContain('if:');
  });

  it('allOf 가 전부 else 없는 if/then 갈래면 then 들의 판별 유니온이다', () => {
    const branch = (kind: string) => ({
      if: { properties: { kind: { const: kind } } },
      then: { $ref: `#/$defs/${kind}` },
    });
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        properties: { kind: { enum: ['a', 'b'] } },
        allOf: [branch('a'), branch('b')],
        $defs: { a: { type: 'string' }, b: { type: 'number' } },
      }),
    ]);

    expect(output).toContain('export type Sample = SampleA | SampleB;');
  });

  it('allOf 에 판정 조건만 있으면 자기 객체만 남는다', () => {
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        properties: { a: { type: 'string' } },
        required: ['a'],
        allOf: [{ if: { properties: { a: { const: 'x' } } }, then: { required: ['a'] } }],
      }),
    ]);

    expect(output).toContain('export type Sample = {\n  readonly a: string;\n};');
  });

  it('서식기 폭을 넘는 유니온은 서식기와 같은 모양으로 접힌다 (생성물도 format:check 를 통과한다)', () => {
    const defKey = (index: number): string => `veryLongMemberNameNumberPadding${index}`;
    const long = (index: number): Record<string, unknown> => ({ $ref: `#/$defs/${defKey(index)}` });
    const defs = Object.fromEntries([1, 2, 3].map((index) => [defKey(index), { type: 'string' }]));

    const hugged = generateTypesSource([
      source('Sample', { oneOf: [long(1), long(2)], $defs: defs }),
    ]);
    const piped = generateTypesSource([
      source('Sample', { oneOf: [long(1), long(2), long(3)], $defs: defs }),
    ]);

    expect(hugged).toContain(
      'export type Sample =\n  SampleVeryLongMemberNameNumberPadding1 | SampleVeryLongMemberNameNumberPadding2;',
    );
    expect(piped).toContain(
      'export type Sample =\n  | SampleVeryLongMemberNameNumberPadding1\n  | SampleVeryLongMemberNameNumberPadding2\n',
    );
    expect(
      [...hugged.split('\n'), ...piped.split('\n')].filter((line) => line.length > 100),
    ).toEqual([]);
  });

  it('객체 속성의 유니온이 폭을 넘으면 항목마다 줄을 나눈다', () => {
    const output = generateTypesSource([
      source('Sample', {
        type: 'object',
        properties: {
          someRatherLongPropertyName: {
            oneOf: [
              { $ref: '#/$defs/veryLongMemberNameNumber1' },
              { $ref: '#/$defs/veryLongMemberNameNumber2' },
            ],
          },
        },
        required: ['someRatherLongPropertyName'],
        $defs: {
          veryLongMemberNameNumber1: { type: 'string' },
          veryLongMemberNameNumber2: { type: 'string' },
        },
      }),
    ]);

    expect(output).toContain(
      '  readonly someRatherLongPropertyName:\n    | SampleVeryLongMemberNameNumber1\n',
    );
  });

  it('다른 파일의 $ref 는 그 파일의 타입 이름이 된다', () => {
    const output = generateTypesSource([
      {
        typeName: 'Holder',
        document: {
          $id: 'https://example.test/v1/holder.schema.json',
          type: 'object',
          properties: { part: { $ref: 'common/part.schema.json' } },
          required: ['part'],
        },
      },
      {
        typeName: 'Part',
        document: {
          $id: 'https://example.test/v1/common/part.schema.json',
          type: 'string',
        },
      },
    ]);

    expect(output).toContain('readonly part: Part;');
    expect(output).toContain('export type Part = string;');
  });
});

describe('타입 생성기 — 부분집합을 벗어난 입력', () => {
  it.each([
    [
      '레지스트리에 없는 외부 참조',
      { type: 'object', properties: { x: { $ref: 'nowhere.schema.json' } }, required: ['x'] },
      'unknown_ref',
    ],
    [
      '$defs 밖을 가리키는 내부 참조',
      { type: 'object', properties: { x: { $ref: '#/properties/y' } }, required: ['x'] },
      'unknown_ref',
    ],
    [
      '지원하지 않는 type',
      { type: 'object', properties: { x: { type: 'symbol' } }, required: ['x'] },
      'unsupported_schema',
    ],
    [
      'subschema 가 객체가 아님',
      { type: 'object', properties: { x: true }, required: ['x'] },
      'unsupported_schema',
    ],
    ['$defs 항목이 객체가 아님', { type: 'string', $defs: { bad: 1 } }, 'unsupported_schema'],
  ] as const)('%s 은 사유 코드와 함께 예외다', (_name, schema, code) => {
    expect(() => generateTypesSource([source('Sample', schema)])).toThrowError(
      expect.objectContaining({ name: 'TypeGenError', code }),
    );
  });

  it('TypeGenError 는 사유 코드를 노출한다', () => {
    expect(new TypeGenError('unknown_ref', '사유').code).toBe('unknown_ref');
  });
});
