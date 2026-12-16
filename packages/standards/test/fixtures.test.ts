// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

import type { InvalidFixture } from '../fixtures/index.js';
import {
  evaluateWitness,
  fixturesDirectory,
  hasChainingCycle,
  INVALID_FIXTURES,
  loadFixture,
  pointerValue,
  VALID_FIXTURES,
} from '../fixtures/index.js';
import { loadAllSchemas } from '../src/schemas.js';
import type { RuleId } from '../src/rules.js';
import { findRuleById, REJECT_RULE_IDS, RULES } from '../src/rules.js';

const ajv = new Ajv2020({ strict: true, allErrors: true });
for (const document of loadAllSchemas()) {
  ajv.addSchema(document);
}

/** 스키마 검증 오류의 instancePath 목록. 통과하면 빈 배열이다. */
const errorPaths = (schemaId: string, data: unknown): readonly string[] => {
  const validate = ajv.getSchema(schemaId);
  if (validate === undefined) {
    throw new Error(`등록되지 않은 스키마: ${schemaId}`);
  }
  validate(data);
  return (validate.errors ?? []).map((error) => error.instancePath);
};

const instanceFixtures = INVALID_FIXTURES.filter(
  (fixture): fixture is InvalidFixture & { readonly subject: { readonly kind: 'instance' } } =>
    fixture.subject.kind === 'instance',
);

/** 디스크에 실제로 있는 fixture JSON 목록(`fixtures/` 기준 상대 경로). */
const filesOnDisk = (): readonly string[] =>
  readdirSync(fixturesDirectory(), { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.json'))
    .map((entry) => entry.split('\\').join('/'))
    .sort();

describe('valid fixture', () => {
  it.each(VALID_FIXTURES.map((fixture) => [fixture.path, fixture] as const))(
    '%s 은 해당 스키마 검증에서 오류 0건이다',
    (_path, fixture) => {
      expect(errorPaths(fixture.schemaId, loadFixture(fixture.path))).toEqual([]);
      expect(fixture.noteKo.length).toBeGreaterThan(0);
    },
  );
});

describe('invalid fixture — 그 규칙만 위반한다', () => {
  it.each(instanceFixtures.map((fixture) => [fixture.path, fixture] as const))(
    '%s',
    (_path, fixture) => {
      const { subject } = fixture;
      const paths = errorPaths(subject.schemaId, loadFixture(fixture.path));

      if (subject.expectation === 'schema-error') {
        const prefix = subject.errorPointerPrefix ?? '';

        expect(paths.length).toBeGreaterThan(0);
        expect(prefix.length).toBeGreaterThan(0);
        // 오류가 선언한 경로 밖으로 번지면 다른 규칙까지 위반한 것이다.
        expect(paths.filter((path) => !path.startsWith(prefix))).toEqual([]);
        return;
      }
      // 의미론만 위반하는 fixture 는 스키마를 통과해야 한다 — 통과하지 못하면 R01 과 이중 귀속된다.
      expect(paths).toEqual([]);
    },
  );

  it.each(
    instanceFixtures
      .filter((fixture) => fixture.subject.witness !== undefined)
      .map((fixture) => [fixture.path, fixture] as const),
  )('%s 의 위반 근거가 참이고 대응 정상 fixture 에서는 거짓이다', (_path, fixture) => {
    const { witness, referenceValidPath } = fixture.subject;
    if (witness === undefined || referenceValidPath === undefined) {
      throw new Error(`위반 근거와 대조 fixture 가 함께 있어야 한다: ${fixture.path}`);
    }

    expect(evaluateWitness(witness, loadFixture(fixture.path))).toBe(true);
    expect(evaluateWitness(witness, loadFixture(referenceValidPath))).toBe(false);
  });

  it('서버 컨텍스트가 필요한 fixture 집합과 evaluatedBy: server 규칙 집합이 같다', () => {
    const caseRules = INVALID_FIXTURES.filter((fixture) => fixture.subject.kind === 'case').map(
      (fixture) => fixture.ruleId,
    );
    const serverRules = RULES.filter((rule) => rule.evaluatedBy === 'server').map(
      (rule) => rule.id,
    );

    expect(caseRules).toEqual([...serverRules]);
  });

  it.each(
    INVALID_FIXTURES.filter((fixture) => fixture.subject.kind === 'case').map(
      (fixture) => [fixture.path, fixture] as const,
    ),
  )('%s 은 서버 게이트가 소비할 컨텍스트를 담는다', (_path, fixture) => {
    const data = loadFixture(fixture.path) as Record<string, unknown>;

    expect(data.ruleId).toBe(fixture.ruleId);
    expect(typeof data.case).toBe('string');
    expect(typeof data.descriptionKo).toBe('string');
    expect(typeof data.expectedFinding).toBe('string');
    expect(Object.keys(data.serverContext as Record<string, unknown>).length).toBeGreaterThan(0);
  });

  it('시크릿 fixture 는 동작하지 않는 가짜 sentinel 만 담는다', () => {
    const purpose = pointerValue(
      loadFixture('invalid/R06/model-manifest.embedded-secret.json'),
      '/purpose',
    );

    expect(typeof purpose).toBe('string');
    expect(String(purpose)).toContain('FAKE-DO-NOT-USE');
    expect(String(purpose)).toContain('EXAMPLE');
  });
});

describe('코퍼스 양방향 전수 — 고아 0건', () => {
  it('차단 규칙 각각에 fixture 가 최소 1건 있다', () => {
    const covered = new Set<RuleId>(INVALID_FIXTURES.map((fixture) => fixture.ruleId));

    expect(REJECT_RULE_IDS.filter((id) => !covered.has(id))).toEqual([]);
  });

  it('강등 규칙의 fixture 는 지우지 않고 info 등급 규칙에 귀속된다 (스펙 동결 때 재승격)', () => {
    const levels = INVALID_FIXTURES.map((fixture) => [
      fixture.ruleId,
      findRuleById(fixture.ruleId)?.level,
    ]);

    expect(levels.filter(([, level]) => level === 'info').map(([id]) => id)).toEqual([
      'R01',
      'R02',
      'R03',
      'R04',
      'R05',
      'R07',
      'R08',
      'R11',
      'R12',
    ]);
    expect(levels.filter(([, level]) => level === undefined)).toEqual([]);
  });

  it('모든 invalid fixture 가 자기 규칙 폴더 안에 있다', () => {
    expect(
      INVALID_FIXTURES.filter((fixture) => !fixture.path.startsWith(`invalid/${fixture.ruleId}/`)),
    ).toEqual([]);
  });

  it('디스크의 fixture 파일과 목록이 정확히 일치한다 (어느 쪽에도 고아가 없다)', () => {
    const listed = [...VALID_FIXTURES.map((f) => f.path), ...INVALID_FIXTURES.map((f) => f.path)]
      .slice()
      .sort();

    expect(filesOnDisk()).toEqual(listed);
  });
});

describe('위반 근거 술어', () => {
  it('JSON Pointer 로 배열 원소와 없는 경로를 다룬다', () => {
    const data = { a: [{ b: 'x' }] };

    expect(pointerValue(data, '/a/0/b')).toBe('x');
    expect(pointerValue(data, '/a/9/b')).toBeUndefined();
    expect(pointerValue(data, '/nope')).toBeUndefined();
    expect(pointerValue('scalar', '/a')).toBeUndefined();
  });

  it('chaining 순환 판정은 모듈 매니페스트가 아니면 거짓이다', () => {
    expect(hasChainingCycle({})).toBe(false);
    expect(hasChainingCycle({ models: [{ model_id: 'a', input_from: { kind: 'target' } }] })).toBe(
      false,
    );
    expect(
      hasChainingCycle({
        models: [
          { model_id: 'a', input_from: { kind: 'model', model_id: 'b' } },
          { model_id: 'b', input_from: { kind: 'model', model_id: 'c' } },
        ],
      }),
    ).toBe(false);
  });

  it('io 필드 술어는 중첩 그룹 안의 필드까지 본다', () => {
    expect(
      evaluateWitness(
        { kind: 'io-field-missing', pointer: '/input', fieldName: 'length' },
        loadFixture('valid/function-declaration.preprocessing.json'),
      ),
    ).toBe(false);
    expect(
      evaluateWitness({ kind: 'io-field-missing', pointer: '/input', fieldName: 'nope' }, {}),
    ).toBe(true);
  });

  it('허용되지 않는 fixture 경로는 읽기 전에 거부한다', () => {
    expect(() => loadFixture('../src/index.ts')).toThrowError(/허용되지 않는/);
    expect(() => loadFixture('valid/../../secret.json')).toThrowError(/허용되지 않는/);
  });
});
