// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 결정성 — 같은 입력이면 findings 가 **순서까지** 같다.
 *
 * 로컬 로그는 서버 재검과 대조되는 값이라, 순서가 흔들리면 대조가 diff 로 무너진다. 검사기
 * 내부에는 `Map`, `Set` 순회가 여럿 있으므로(그래프, 중복 제거) 그 순회 결과가 밖으로 새지
 * 않는다는 것을 실행 축에서 확인한다.
 *
 * 파일 입력 순서를 뒤집는 축을 함께 두는 이유: 두 번 돌려서 같다는 것만으로는 "입력 순서에
 * 의존하는 순회"를 잡지 못한다. 같은 내용을 다른 순서로 넣어도 같은 결과여야 한다.
 *
 * 세 번째 축이 **선언(노드) 삽입 순서 전수 순열**이다. 파일 단위로 뒤집는 것만으로는 한 파일 안의
 * 선언 순서가 순회 시작점을 바꾸는 경로를 잡지 못한다.
 */
import { describe, expect, it } from 'vitest';

import { checkChaining } from '../src/checks/chaining/index.js';
import { parseTargetDocuments } from '../src/documents.js';
import { collectFindings, runValidation } from '../src/run.js';
import { fakeScanner } from './fakes/fake-scanner.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import { fixtureFileName, readFixtureText, validFixturePaths } from './fixture-corpus.js';

/** 여러 종류의 문서와 원문 파일이 섞인 대상(순회 경로가 전부 열리게 한다). */
const entries = (): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(
    validFixturePaths().map((path) => [fixtureFileName(path), readFixtureText(path)]),
  ),
  'invalid-r06.json': readFixtureText('invalid/R06/model-manifest.embedded-secret.json'),
  'invalid-r09.json': readFixtureText('invalid/R09/envelope.worker-personal-data.json'),
  'invalid-r05.json': readFixtureText('invalid/R05/module-manifest.cycle.json'),
  'docs/guide.md': '### 위계를 건너뛴 문서\n\nTODO 남아 있음\n',
  'broken.json': '{ "meta": ',
  'src/serve.py': '# SPDX-License-Identifier: MIT\nprint(1)\n',
});

const shuffled = (record: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
  Object.fromEntries([...Object.entries(record)].reverse());

const scanFindings = [
  { path: 'weights/model.pkl', code: 'PICKLE_REDUCE_CALL', severity: 'high' },
  { path: 'weights/aux.pkl', code: 'PICKLE_GLOBAL_IMPORT', severity: 'medium' },
] as const;

/**
 * 같은 글자를 두 표기로 적은 모델 id. `localeCompare` 는 이 둘을 **같다(0)** 고 보고하므로 전순서가
 * 깨져 정렬이 삽입 순서로 되돌아간다. 코드 유닛 비교에서는 언제나 NFD 표기가 앞이다.
 */
const NFC_A = '\u00e1';
const NFD_A = 'a\u0301';

/**
 * 사이클 하나와 그것을 가로지르는 간선이 겹친 그래프(a→b, b→c, c→a, b→d, d→c).
 * DFS 시작점이 a 면 사이클 1개, d 면 2개가 보고된다 — 노드 순서가 곧 보고 내용이다.
 */
const cyclicModels = (): readonly Readonly<Record<string, unknown>>[] => [
  { model_id: 'b', input_from: { kind: 'model', model_id: NFD_A } },
  { model_id: 'c', input_from: { kind: 'model', model_id: 'b' } },
  { model_id: NFD_A, input_from: { kind: 'model', model_id: 'c' } },
  { model_id: NFC_A, input_from: { kind: 'model', model_id: 'b' } },
  { model_id: 'c', input_from: { kind: 'model', model_id: NFC_A } },
];

const permutations = <T>(items: readonly T[]): readonly (readonly T[])[] =>
  items.length <= 1
    ? [items]
    : items.flatMap((item, index) =>
        permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [
          item,
          ...rest,
        ]),
      );

/** 선언 순서 하나에서 보고된 사이클 집합(중복 제거, 정렬). */
const reportedCycles = (models: readonly unknown[]): readonly string[] => {
  const files = memoryFileSource({ 'module.json': JSON.stringify({ models }) });
  const { documents } = parseTargetDocuments(files);
  return [
    ...new Set(
      checkChaining(documents).flatMap((finding) =>
        finding.detail.kind === 'chaining-cycle' ? [finding.detail.cycle.join('>')] : [],
      ),
    ),
  ].sort();
};

describe('결정성', () => {
  it('같은 입력을 두 번 검사하면 findings 가 순서까지 같다', () => {
    const first = collectFindings({ files: memoryFileSource(entries()) });
    const second = collectFindings({ files: memoryFileSource(entries()) });

    expect(second).toEqual(first);
    expect(second.map((finding) => `${finding.ruleId}|${finding.path}|${finding.pointer}`)).toEqual(
      first.map((finding) => `${finding.ruleId}|${finding.path}|${finding.pointer}`),
    );
    expect(first.length).toBeGreaterThan(15);
  });

  it('파일 입력 순서를 뒤집어도 결과가 같다', () => {
    const forward = collectFindings({ files: memoryFileSource(entries()) });
    const reversed = collectFindings({ files: memoryFileSource(shuffled(entries())) });

    expect(reversed).toEqual(forward);
  });

  it('로그 전체가 바이트 단위로 같다 (직렬화까지 결정적)', () => {
    const first = runValidation({ files: memoryFileSource(entries()), revision: 'abc123' });
    const second = runValidation({
      files: memoryFileSource(shuffled(entries())),
      revision: 'abc123',
    });

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(second.target.files.map((file) => file.path)).toEqual(
      [...second.target.files.map((file) => file.path)].sort(),
    );
  });

  it('스캐너 결과 순서가 달라도 findings 순서가 같다', () => {
    const files = memoryFileSource(entries());
    const forward = collectFindings({ files, scanner: fakeScanner([...scanFindings]) });
    const reversed = collectFindings({
      files,
      scanner: fakeScanner([...scanFindings].reverse()),
    });

    expect(reversed).toEqual(forward);
    expect(forward.filter((finding) => finding.ruleId === 'R10')).toHaveLength(2);
  });

  it('선언(노드) 삽입 순서 전수 순열에서 사이클 보고가 하나로 모인다', () => {
    const orders = permutations(cyclicModels());
    const results = orders.map((models) => reportedCycles(models));

    expect(orders).toHaveLength(120);
    expect(new Set(results.map((cycles) => cycles.join('|'))).size).toBe(1);
    expect(results[0]).toEqual([`${NFD_A}>b>c`]);
  });

  it('중복된 검출은 1건으로 줄어든다 (같은 규칙, 경로, pointer, detail)', () => {
    const findings = collectFindings({ files: memoryFileSource(entries()) });
    const keys = findings.map(
      (finding) =>
        `${finding.ruleId}|${finding.path}|${finding.pointer}|${finding.status}|${JSON.stringify(finding.detail)}`,
    );

    expect(new Set(keys).size).toBe(keys.length);
  });
});
