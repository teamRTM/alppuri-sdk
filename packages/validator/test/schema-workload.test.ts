// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 스키마 검증의 작업량 상한. `allErrors` 검증은 실패 항목이 많은 배열에서 이차다(ajv 가 `$ref`
 * 호출마다 누적 오류 배열을 복사한다) — io-schema `fields` 에 정수 32k 개를 넣은 선언 하나가
 * 검사 한 번에 20초 넘게 API event loop 를 묶었다. 업로더가 선언을 고르므로 원격에서 반복된다.
 *
 * 부정형 명제
 * - M01 은 첫 오류만 쓴다 — 전수 검증을 돌리지 않는다(의미는 같고 pointer 도 첫 오류 그대로다).
 * - io-schema 의 `fields` 는 1000 개가 상한이다(넘으면 문법 위반이지 통과가 아니다).
 * - R01 은 작업량 예산을 넘는 실패 문서에서 전수 보고를 하지 않는다 — 그래도 **통과로 접지
 *   않고** 첫 위반으로 거부한다.
 *
 * 시간 단언은 넉넉한 벽시계 상한이다 — 결함 구현은 같은 입력에 20초를 넘겼고(20배 이상 여유),
 * 커버리지 계측과 병렬 부하에서도 수정 구현은 수십 ms 다.
 */
import { readFileSync } from 'node:fs';

import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { checkManifestV0, validManifestV0 } from '../src/checks/manifest-v0.js';
import {
  checkSchema,
  createSchemaValidator,
  SCHEMA_FULL_REPORT_MAX_DEPTH,
  SCHEMA_REPORT_MAX_VIOLATIONS,
  standardSchemaValidator,
} from '../src/checks/schema-check.js';
import { parseTargetDocuments } from '../src/documents.js';
import type { Finding } from '../src/findings.js';
import { collectFindings } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import { loadFixture } from './fixture-corpus.js';
import { asDocument } from './fakes/target-document.js';

const BUDGET_MS = 1_000;
const MANY = 32_000;

const SAMPLE = new URL(
  '../../standards/examples/manifest-v0/sample/prop-predictor/manifest.yaml',
  import.meta.url,
);

const integers = (count: number): readonly number[] => Array.from({ length: count }, (_, i) => i);

/** 004 모델 표본의 입력 fields 를 정수 목록으로 바꾼 선언. */
const sampleWithIntegerFields = (count: number): Record<string, unknown> => {
  const value = parseYaml(readFileSync(SAMPLE, 'utf8')) as {
    readonly interface: { readonly input: Record<string, unknown> };
  } & Record<string, unknown>;

  return {
    ...value,
    interface: { ...value.interface, input: { ...value.interface.input, fields: integers(count) } },
  };
};

const timed = <T>(run: () => T): { readonly value: T; readonly ms: number } => {
  const started = performance.now();
  const value = run();

  return { value, ms: performance.now() - started };
};

const failsOf = (findings: readonly Finding[], ruleId: string) =>
  findings.filter((finding) => finding.ruleId === ruleId && finding.status === 'fail');

describe('M01 — 첫 오류만 쓰므로 전수 검증을 돌리지 않는다', () => {
  const declaration = sampleWithIntegerFields(MANY);

  it.each([
    ['manifest.json', JSON.stringify(declaration)],
    ['manifest.yaml', `${JSON.stringify(declaration)}\n`],
  ])(
    'fields 에 정수 32k 개를 넣은 %s 는 빠르게 M01 fail 로 끝난다',
    (path, text) => {
      const files = memoryFileSource({ [path]: text });
      // 시간은 검증만 잰다 — 파싱(상한 안에서 선형)은 이 축이 아니다.
      const { documents, malformed } = parseTargetDocuments(files);
      const { value: checked, ms } = timed(() => ({
        findings: checkManifestV0({ paths: [path], documents, malformed }),
        valid: validManifestV0(documents),
      }));

      expect(ms).toBeLessThan(BUDGET_MS);
      expect(checked.valid).toBeUndefined();
      // 실행기 전체로도 같은 한 건이다(M01 이 전수 보고로 바뀌지 않았다).
      expect(failsOf(collectFindings({ files }), 'M01')).toHaveLength(1);
      expect(checked.findings).toEqual([
        expect.objectContaining({
          path,
          pointer: expect.stringMatching(/^\/interface\/input\/fields/) as unknown,
          detail: expect.objectContaining({ kind: 'schema-error' }) as unknown,
        }),
      ]);
    },
    30_000,
  );

  it('첫 위반은 전수 보고의 첫 항목과 같다 (pointer 와 keyword 가 바뀌지 않는다)', () => {
    const validator = standardSchemaValidator();
    const schemaId = 'https://standards.rtm.ai/alppuri/v0.1-draft/manifest-v0.schema.json';
    const broken = { ...sampleWithIntegerFields(3), owner: 7 };

    expect(validator.knows(schemaId)).toBe(true);
    expect(validator.firstViolation(schemaId, broken)).toEqual(
      validator.validate(schemaId, broken).violations[0],
    );
    expect(validator.firstViolation(schemaId, sampleWithIntegerFields(0))).toBeDefined();
  });
});

describe('io-schema fields 상한과 R01 작업량', () => {
  const leaf = (index: number) => ({
    name: `f${String(index)}`,
    description: '값',
    config: { kind: 'str' },
  });

  const modelManifest = (fields: readonly unknown[]): Record<string, unknown> => {
    const value = loadFixture('valid/model-manifest.minimal.json') as Record<string, unknown>;
    const input = value.input as Record<string, unknown>;

    return { ...value, input: { ...input, fields } };
  };

  const r01 = (value: unknown) =>
    timed(() =>
      failsOf(checkSchema(asDocument(value, 'model/manifest.json')), 'R01').map((finding) => [
        finding.pointer,
        finding.detail.kind === 'schema-error' ? finding.detail.keyword : finding.detail.kind,
      ]),
    );

  it('fields 1000 개는 통과하고 1001 개는 R01 fail 이다', () => {
    expect(r01(modelManifest(integers(1_000).map(leaf))).value).toEqual([]);

    const over = r01(modelManifest(integers(1_001).map(leaf)));

    expect(over.value).toEqual([['/input/fields', 'maxItems']]);
    expect(over.ms).toBeLessThan(BUDGET_MS);
  });

  it('실패 항목 32k 개도 통과로 접지 않고 빠르게 R01 fail 이다', () => {
    const { value, ms } = r01(modelManifest(integers(MANY)));

    expect(value.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('작업량 예산 안의 실패 문서는 전수 보고를 유지한다 (위반마다 finding)', () => {
    const { value } = r01(modelManifest([1, 2]));

    expect(value.filter(([pointer]) => pointer === '/input/fields/0')).not.toEqual([]);
    expect(value.filter(([pointer]) => pointer === '/input/fields/1')).not.toEqual([]);
  });

  it('스키마가 없는 id 는 첫 위반도 없다', () => {
    expect(
      createSchemaValidator([]).firstViolation('https://example.invalid/x.schema.json', 1),
    ).toBeUndefined();
  });
});

/**
 * 전수 보고를 자른 문서(작업량 예산 초과, 깊이 초과, 위반 수 상한)의 판정 의미.
 *
 * 부정형 명제
 * - 잘린 문서에서 fail 이 없는 스키마 귀속 규칙(R01, R02, R03)은 `pass` 가 아니다 — 보지 못한
 *   위반이 그 규칙 몫일 수 있으므로 `server_only` 다(run.ts 불변식 4, 사각지대는 pass 가 아니다).
 * - 깊이는 노드 수와 별개의 작업량 축이다 — 노드 예산 안이어도 깊은 중첩은 전수 보고하지 않는다
 *   (위반 수가 깊이에 비례하고 pointer 길이도 깊이에 비례해 곱이 이차다).
 */
describe('R01 절단 — 자른 문서의 규칙은 pass 로 접히지 않는다', () => {
  const leaf = (index: number) => ({
    name: `f${String(index)}`,
    description: '값',
    config: { kind: 'str' },
  });

  const modelManifest = (patch: Record<string, unknown>): Record<string, unknown> => ({
    ...(loadFixture('valid/model-manifest.minimal.json') as Record<string, unknown>),
    ...patch,
  });

  const withFields = (count: number): Record<string, unknown> => {
    const base = modelManifest({});
    const input = base.input as Record<string, unknown>;

    return { ...base, input: { ...input, fields: integers(count).map(leaf) } };
  };

  const statusesOf = (findings: readonly Finding[], ruleId: string): readonly string[] => [
    ...new Set(findings.filter((f) => f.ruleId === ruleId).map((f) => f.status)),
  ];

  /** 레벨마다 값 노드 4개(객체, a, b, fields 배열)인 group 을 depth 단 중첩한 선언(원문). */
  const DEEP_SLOT = '"__deep__"';
  const deepGroupText = (depth: number): string => {
    const base = modelManifest({});
    const input = base.input as Record<string, unknown>;

    return JSON.stringify({ ...base, input: { ...input, fields: ['__deep__'] } }).replace(
      DEEP_SLOT,
      `${'{"a":1,"b":2,"fields":['.repeat(depth)}1${']}'.repeat(depth)}`,
    );
  };

  it('예산 초과 문서의 R01 위반은 R03 위반이 먼저 나와도 pass 가 아니다', () => {
    const broken = (count: number) => ({
      ...withFields(count),
      allowed_labels: [],
      version: 'bad',
    });
    const statuses = (count: number) =>
      statusesOf(
        collectFindings({
          files: memoryFileSource({ 'model/manifest.json': JSON.stringify(broken(count)) }),
        }),
        'R01',
      );

    // 예산 안 — 전수 보고라 R01 이 fail 이다(기준선).
    expect(statuses(10)).toEqual(['fail']);
    // 예산 초과(fields 1000 ≈ 5000 노드) — 전수 보고를 하지 않아도 R01 이 pass 가 되지 않는다.
    expect(statuses(1_000)).not.toContain('pass');
    expect(statuses(1_000).length).toBeGreaterThan(0);
  });

  it('유효한 큰 문서(fields 1000)는 R01 pass 그대로다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'model/manifest.json': JSON.stringify(withFields(1_000)) }),
    });

    expect(statusesOf(findings, 'R01')).toEqual(['pass']);
    expect(statusesOf(findings, 'R03')).toEqual(['pass']);
  });

  it('깊이 900 group 문서 10개(각 약 23KB)가 빠르게 끝나고 R01 이 pass 가 아니다', () => {
    const text = deepGroupText(900);
    const files = memoryFileSource(
      Object.fromEntries(integers(10).map((i) => [`d/f${String(i)}.json`, text])),
    );
    const { value: findings, ms } = timed(() => collectFindings({ files }));

    expect(text.length).toBeGreaterThan(22_000);
    // 결함 구현은 같은 입력에 35초였다(위반 수 x pointer 길이의 BigInt digest). 계측 런에서도
    // 수정 구현은 이 상한의 몇 분의 1 이다.
    expect(ms).toBeLessThan(2_000);
    expect(statusesOf(findings, 'R01')).toEqual(['fail']);
    // 문서마다 첫 위반 1건 — 깊이 축에서 전수 보고를 하지 않는다.
    expect(failsOf(findings, 'R01')).toHaveLength(10);
  }, 120_000);

  it('노드 예산 안이어도 깊이 상한을 넘는 실패 문서는 첫 위반 1건과 절단 신호다', () => {
    const schemaId = asDocument(modelManifest({})).schemaId ?? '';
    const deep = JSON.parse(deepGroupText(SCHEMA_FULL_REPORT_MAX_DEPTH)) as unknown;
    const shallow = JSON.parse(deepGroupText(4)) as unknown;
    const validator = standardSchemaValidator();

    expect(validator.validate(schemaId, deep)).toEqual({
      violations: [validator.firstViolation(schemaId, deep)],
      truncated: true,
    });
    expect(validator.validate(schemaId, shallow).truncated).toBe(false);
    expect(validator.validate(schemaId, shallow).violations.length).toBeGreaterThan(1);
  });

  it('위반 수 상한에서 자르고, 잘린 문서의 fail 없는 귀속 규칙은 server_only 다', () => {
    const base = modelManifest({});
    const input = base.input as Record<string, unknown>;
    const document = asDocument(
      { ...base, input: { ...input, fields: integers(200) } },
      'model/manifest.json',
    );
    const findings = checkSchema(document);

    expect(failsOf(findings, 'R01')).toHaveLength(SCHEMA_REPORT_MAX_VIOLATIONS);
    expect(
      findings
        .filter((finding) => finding.status === 'server_only')
        .map((finding) => [finding.ruleId, finding.path]),
    ).toEqual([
      ['R02', 'model/manifest.json'],
      ['R03', 'model/manifest.json'],
    ]);
  });

  it('자르지 않은 문서에는 server_only 표기가 붙지 않는다', () => {
    const findings = checkSchema(asDocument(modelManifest({ version: 'bad' })));

    expect(findings.map((finding) => finding.status)).toEqual(['fail']);
  });
});
