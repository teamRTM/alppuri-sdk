// SPDX-License-Identifier: AGPL-3.0-only
/**
 * M02 glob 해석의 작업량 상한. 비용은 (패턴 수) x (트리 경로 수) x (세그먼트 대조)이고, 업로더가
 * 패턴과 트리를 모두 고른다 — 인증 사용자 누구나 원격에서 API event loop 를 묶을 수 있었다.
 *
 * 부정형 명제
 * - 예산을 넘으면 **통과로 접지 않는다**(`server_only`, 그래서 카드는 선언 확인이 아니다).
 * - 예산을 넘었다고 "없다"(fail)로 거부하지도 않는다 — 판정하지 못한 것이다.
 * - 문법(M01)이 패턴 길이와 `*` 개수를 먼저 묶는다.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkManifestRefs, GLOB_STEP_BUDGET } from '../src/checks/manifest-refs.js';
import type { TargetDocument } from '../src/documents.js';
import { collectFindings } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const DATASET = new URL(
  '../../standards/examples/manifest-v0/sample/eddy-current-samples/',
  import.meta.url,
);

const datasetTree = (): Readonly<Record<string, string>> => {
  const root = decodeURIComponent(DATASET.pathname);

  return Object.fromEntries(
    readdirSync(DATASET, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const parent = entry.parentPath.slice(root.length);
        const path = parent.length === 0 ? entry.name : `${parent}/${entry.name}`;

        return [path, readFileSync(new URL(path, DATASET), 'utf8')];
      }),
  );
};

const withFiles = (files: string): readonly (readonly [string, string, string])[] => {
  const tree = datasetTree();
  const manifest = (tree['manifest.yaml'] ?? '').replace('files: data/*.jsonl', `files: ${files}`);

  return collectFindings({ files: memoryFileSource({ ...tree, 'manifest.yaml': manifest }) })
    .filter((finding) => finding.ruleId === 'M01' || finding.ruleId === 'M02')
    .map((finding) => [finding.ruleId, finding.status, finding.pointer] as const);
};

const document = (files: readonly string[]): TargetDocument => ({
  path: 'manifest.yaml',
  kind: 'manifest-v0',
  value: { data: { files } },
  schemaId: null,
});

const statuses = (findings: ReturnType<typeof checkManifestRefs>) =>
  findings.map((finding) => [finding.ruleId, finding.status, finding.pointer]);

describe('M02 glob 작업량 — 문법 상한', () => {
  it('패턴이 128자를 넘으면 M01 이 거부한다 (M02 까지 가지 않는다)', () => {
    expect(withFiles(`"data/${'x'.repeat(120)}*.jsonl"`)).toEqual([
      ['M01', 'fail', '/data/files'],
      ['M02', 'pass', ''],
    ]);
  });

  it('패턴 하나의 * 는 4개까지다', () => {
    expect(withFiles('"data/*c*o*i*l*.jsonl"')).toEqual([
      ['M01', 'fail', '/data/files'],
      ['M02', 'pass', ''],
    ]);
    expect(withFiles('"data/*c*o*i*.jsonl"')).toEqual([
      ['M01', 'pass', ''],
      ['M02', 'pass', ''],
    ]);
  });
});

describe('M02 glob 작업량 — 대조 예산', () => {
  it('병적 패턴과 긴 이름 트리는 예산 안에서 끝나고 server_only 다 (pass 로도 fail 로도 접지 않는다)', () => {
    // 역추적 없는 대조기라도 `*` + a...a + b 대 a...a 는 O(패턴 x 이름)이다.
    const patterns = Array.from({ length: 100 }, (_, index) => `*${'a'.repeat(120)}${index}b`);
    const paths = Array.from({ length: 300 }, (_, index) => `${'a'.repeat(250)}${index}`);
    const started = performance.now();
    const findings = checkManifestRefs(document(patterns), paths);

    expect(performance.now() - started).toBeLessThan(10_000);
    // 예산 안에서 답한 패턴은 fail(없다)이고, 예산을 넘은 뒤의 패턴은 server_only 다. pass 는 없다.
    expect(findings).toHaveLength(patterns.length);
    expect(findings.at(-1)).toMatchObject({
      ruleId: 'M02',
      status: 'server_only',
      pointer: `/data/files/${patterns.length - 1}`,
    });
    expect(findings.filter((finding) => finding.status === 'server_only').length).toBeGreaterThan(
      patterns.length / 2,
    );
  });

  it('같은 패턴은 한 번만 대조한다 (중복이 예산을 먹지 않는다)', () => {
    const paths = Array.from({ length: 50 }, (_, index) => `f${index}.jsonl`);
    const repeated = Array.from({ length: 100 }, () => '*.csv');
    // 패턴 1개의 대조 비용보다 넉넉하고 100번 반복한 비용보다 작은 예산.
    const findings = checkManifestRefs(document(repeated), paths, 2_000);

    expect(statuses(findings)).toEqual(
      repeated.map((_, index) => ['M02', 'fail', `/data/files/${index}`]),
    );
  });

  it('세그먼트 수가 다른 경로는 대조하지 않는다', () => {
    const deep = Array.from({ length: 1_000 }, (_, index) => `data/sub/${'a'.repeat(40)}${index}`);

    expect(statuses(checkManifestRefs(document(['*a*b']), [...deep, 'ab'], 50))).toEqual([]);
  });

  it('wildcard 없는 경로는 예산과 무관하게 판정한다 (트리를 훑지 않는다)', () => {
    expect(
      statuses(
        checkManifestRefs(document(['data/a.jsonl', 'data/none.jsonl']), ['data/a.jsonl'], 0),
      ),
    ).toEqual([['M02', 'fail', '/data/files/1']]);
    expect(GLOB_STEP_BUDGET).toBe(10_000_000);
  });
});
