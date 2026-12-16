// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 선언 문법 v0, v1 — M01(문법, 표준 버전과 코드 목록 참조), M02(참조 파일), M04(표준 미선언)와 표본 코퍼스.
 *
 * 표본은 `packages/standards/examples/manifest-v0/sample/` 와 그것을 v1 로 옮긴
 * `manifest-v1/sample/` 의 **repo 트리 모양 그대로**다. 디렉토리 하나가 repo 하나이고, 검사기는 그
 * 트리를 그대로 받는다. v1 코퍼스의 기대 판정은 `manifest-v1/sample/expectations.json` 목록이 정본이다.
 */
import { readdirSync, readFileSync } from 'node:fs';

import type { RepoKind, StandardBundle } from '@alppuri/standards';
import { resolveStandardBundle } from '@alppuri/standards';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vitest';

import { matchGlob, matchSegment } from '../src/checks/manifest-refs.js';
import { checkManifestV0 } from '../src/checks/manifest-v0.js';
import { parseTargetDocuments } from '../src/documents.js';
import type { Finding } from '../src/findings.js';
import { failingRuleIds } from '../src/findings.js';
import { serializeLog, validationLogViolations } from '../src/log-format.js';
import { collectFindings, runValidation } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const EXAMPLES_ROOT = new URL('../../standards/examples/', import.meta.url);
const V0 = 'manifest-v0/sample';
const V1 = 'manifest-v1/sample';

type V1Expectations = {
  readonly valid: readonly { readonly name: string; readonly repoKind: RepoKind }[];
  readonly invalid: readonly {
    readonly name: string;
    readonly pointer: string;
    readonly detail: string;
  }[];
};

const V1_EXPECTATIONS = JSON.parse(
  readFileSync(new URL(`${V1}/expectations.json`, EXAMPLES_ROOT), 'utf8'),
) as V1Expectations;

/** 표본 디렉토리 하나를 `{상대 경로: 본문}` 로 읽는다. 이름에 코퍼스가 없으면 v0 코퍼스다. */
const readTree = (name: string): Readonly<Record<string, string>> => {
  const qualified = name.startsWith('manifest-v') ? name : `${V0}/${name}`;
  const base = new URL(`${qualified}/`, EXAMPLES_ROOT);
  const paths = readdirSync(base, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const parent = entry.parentPath.slice(decodeURIComponent(base.pathname).length);
      return parent.length === 0 ? entry.name : `${parent}/${entry.name}`;
    });
  return Object.fromEntries(paths.map((path) => [path, readFileSync(new URL(path, base), 'utf8')]));
};

const V0_SAMPLES: readonly (readonly [string, RepoKind])[] = [
  ['eddy-current-samples', 'dataset'],
  ['val-sensing-range', 'function'],
  ['prep-rep-value', 'function'],
  ['prop-predictor', 'model'],
  ['pass-fail-judge', 'model'],
  ['synthetic-generator', 'function'],
  ['material-pass-fail', 'model'],
];

/** v0 표본 7개, 그것을 v1 로 옮긴 사본 7개, v1 의 codelist cat 만 쓴 표본 2개. */
const SAMPLES: readonly (readonly [string, RepoKind])[] = [
  ...V0_SAMPLES,
  ...V1_EXPECTATIONS.valid.map(({ name, repoKind }) => [`${V1}/${name}`, repoKind] as const),
];

/** 디스크의 v1 표본 디렉토리(선언 파일이 있는 곳) 목록. */
const v1SamplesOnDisk = (): readonly string[] =>
  readdirSync(new URL(`${V1}/`, EXAMPLES_ROOT), { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('manifest.yaml'))
    .map((entry) =>
      entry
        .split('\\')
        .join('/')
        .replace(/\/manifest\.yaml$/, ''),
    )
    .sort();

const repo = (kind: RepoKind) => ({ kind, namespace: 'demolab' });

const failures = (findings: readonly Finding[]) =>
  findings
    .filter((finding) => finding.status === 'fail' && finding.level === 'reject')
    .map((finding) => [finding.ruleId, finding.path, finding.pointer, finding.detail.kind]);

/** YAML 선언을 같은 내용의 JSON 선언으로 바꾼 트리. */
const asJsonTree = (tree: Readonly<Record<string, string>>): Readonly<Record<string, string>> => {
  const { 'manifest.yaml': yaml, ...rest } = tree;
  return { ...rest, 'manifest.json': JSON.stringify(parseYaml(yaml ?? '')) };
};

const withoutPath = (findings: readonly Finding[]) =>
  findings.map((finding) => ({
    ...finding,
    path: finding.path.replace(/^manifest\.(json|yaml)$/, 'manifest'),
  }));

describe('표본 v0 7개와 v1 사본 7개 — repo 트리 그대로 검사기에 넣는다', () => {
  it.each(SAMPLES)('%s (%s repo) 는 차단 실패 0 이고 M01, M02 가 pass 다', (name, kind) => {
    const log = runValidation({ files: memoryFileSource(readTree(name)), repo: repo(kind) });

    expect(failures(log.findings)).toEqual([]);
    expect(
      log.findings
        .filter((finding) => finding.ruleId === 'M01' || finding.ruleId === 'M02')
        .map((finding) => finding.status),
    ).toEqual(['pass', 'pass']);
    // v0 은 표준 버전을 밝히지 않아 참고(info) 한 줄이 붙고, verdict 는 바뀌지 않는다.
    expect(
      log.findings.filter((finding) => finding.ruleId === 'M04').map((f) => [f.status, f.level]),
    ).toEqual([[name.startsWith(V1) ? 'pass' : 'fail', 'info']]);
    expect(log.summary.verdict).toBe('pass');
    expect(log.target.repoType).toBe(kind);
    expect(validationLogViolations(log)).toEqual([]);
  });

  it.each(SAMPLES)('%s 의 YAML 과 같은 내용의 JSON 이 같은 findings 를 낸다', (name, kind) => {
    const tree = readTree(name);
    const fromYaml = collectFindings({ files: memoryFileSource(tree), repo: repo(kind) });
    const fromJson = collectFindings({
      files: memoryFileSource(asJsonTree(tree)),
      repo: repo(kind),
    });

    expect(withoutPath(fromJson)).toEqual(withoutPath(fromYaml));
  });

  it.each([
    ['composite-wide-range'],
    ['composite-typo-reference'],
    ['composite-missing-output'],
    ['composite-private-ref'],
  ])(
    '묶음 배선 변형 invalid/%s 는 문법 게이트를 통과한다(실패는 묶음 판정 CP-01~04 에서만 난다)',
    (name) => {
      const log = runValidation({
        files: memoryFileSource(readTree(`invalid/${name}`)),
        repo: repo('model'),
      });

      expect(failures(log.findings)).toEqual([]);
      expect(
        log.findings
          .filter((finding) => finding.ruleId === 'M01' || finding.ruleId === 'M02')
          .map((finding) => finding.status),
      ).toEqual(['pass', 'pass']);
    },
  );

  it.each([['missing-output'], ['missing-example'], ['typo-field']])(
    '거부 표본 invalid/%s 도 YAML 과 JSON 의 실패 findings(pointer 포함)가 같다',
    (name) => {
      const tree = readTree(`invalid/${name}`);
      const fromYaml = collectFindings({ files: memoryFileSource(tree) });
      const fromJson = collectFindings({ files: memoryFileSource(asJsonTree(tree)) });

      // 비교가 공허하지 않다 — 거부 표본은 실제로 차단 실패를 낸다.
      expect(failures(fromYaml).length).toBeGreaterThan(0);
      expect(withoutPath(fromJson)).toEqual(withoutPath(fromYaml));
    },
  );
});

describe('M01 — 선언 문법 v1 코퍼스 (expectations.json)', () => {
  it.each(V1_EXPECTATIONS.invalid.map((entry) => [entry.name, entry] as const))(
    '%s 는 지정한 위치에서 M01 로만 거부된다',
    (_name, { name, pointer, detail }) => {
      const log = runValidation({ files: memoryFileSource(readTree(`${V1}/${name}`)) });

      expect(failures(log.findings)).toEqual([['M01', 'manifest.yaml', pointer, detail]]);
      expect(log.summary.verdict).toBe('reject');
    },
  );

  it('디스크의 v1 표본과 목록이 정확히 일치한다 (어느 쪽에도 고아가 없다)', () => {
    const listed = [...V1_EXPECTATIONS.valid, ...V1_EXPECTATIONS.invalid].map((e) => e.name);

    expect(v1SamplesOnDisk()).toEqual([...listed].sort());
  });

  it('v1 의 깨진 YAML 도 "선언 없음"으로 접히지 않고 M01 로 거부된다', () => {
    const log = runValidation({
      files: memoryFileSource({ 'manifest.yaml': 'manifest_version: "1"\nstandard: [' }),
    });

    expect(failures(log.findings)).toEqual([['M01', 'manifest.yaml', '', 'manifest-parse-error']]);
  });

  it('모르는 문법 버전은 repo 대조 없이 버전 한 건으로만 거부된다', () => {
    const findings = collectFindings({
      files: memoryFileSource(readTree(`${V1}/invalid/unknown-manifest-version`)),
      repo: { kind: 'dataset', namespace: 'someone-else' },
    });

    expect(failures(findings)).toEqual([
      ['M01', 'manifest.yaml', '/manifest_version', 'unknown-manifest-version'],
    ]);
  });

  it('v1 도 kind 와 owner 를 repo 와 대조한다', () => {
    const findings = collectFindings({
      files: memoryFileSource(readTree(`${V1}/prop-predictor`)),
      repo: { kind: 'dataset', namespace: 'someone-else' },
    });

    expect(failures(findings)).toEqual([
      ['M01', 'manifest.yaml', '/kind', 'manifest-kind-mismatch'],
      ['M01', 'manifest.yaml', '/owner', 'manifest-owner-mismatch'],
    ]);
  });
});

describe('M01 — 선언 문법', () => {
  const model = readTree('prop-predictor');

  it.each([
    ['model 의 interface.output 누락', 'missing-output', '/interface/output'],
    ['최상위 오타 필드', 'typo-field', '/licence'],
  ])('%s 는 첫 오류 위치를 pointer 로 싣고 거부된다', (_case, name, pointer) => {
    const log = runValidation({ files: memoryFileSource(readTree(`invalid/${name}`)) });

    expect(failures(log.findings)).toEqual([['M01', 'manifest.yaml', pointer, 'schema-error']]);
    expect(log.summary.verdict).toBe('reject');
  });

  it('kind 가 repo 종류와 다르면 /kind 로 거부된다', () => {
    const findings = collectFindings({ files: memoryFileSource(model), repo: repo('dataset') });

    expect(failures(findings)).toEqual([
      ['M01', 'manifest.yaml', '/kind', 'manifest-kind-mismatch'],
    ]);
  });

  it('owner 가 repo namespace 와 다르면 /owner 로 거부되고, owner 가 없으면 대조하지 않는다', () => {
    const other = collectFindings({
      files: memoryFileSource(model),
      repo: { kind: 'model', namespace: 'someone-else' },
    });
    const noOwner = collectFindings({
      files: memoryFileSource({
        ...model,
        'manifest.yaml': (model['manifest.yaml'] ?? '').replace('owner: demolab\n', ''),
      }),
      repo: { kind: 'model', namespace: 'someone-else' },
    });

    expect(failures(other)).toEqual([
      ['M01', 'manifest.yaml', '/owner', 'manifest-owner-mismatch'],
    ]);
    expect(failures(noOwner)).toEqual([]);
  });

  it('루트에 manifest.yaml 과 manifest.json 이 함께 있으면 거부된다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ ...model, 'manifest.json': '{"model_id":"m"}' }),
    });

    expect(failures(findings)).toContainEqual(['M01', '', '', 'manifest-duplicate']);
  });

  it('깨진 YAML 은 "선언 없음"으로 접히지 않고 M01 로 거부된다 (본문 누출 없음)', () => {
    const SENTINEL = 'FAKE-DO-NOT-USE-0002';
    const log = runValidation({
      files: memoryFileSource({ 'manifest.yaml': `manifest_version: "0"\nid: [${SENTINEL}` }),
    });

    expect(failures(log.findings)).toEqual([['M01', 'manifest.yaml', '', 'manifest-parse-error']]);
    expect(JSON.stringify(log)).not.toContain(SENTINEL);
  });

  it('extra 에 임의 객체를 넣은 v0 선언은 표준 미선언 참고 한 줄뿐이다 (extra 는 검사하지 않는다)', () => {
    const extra = `${model['manifest.yaml'] ?? ''}  anything: { nested: [1, { deep: true }] }\n`;
    const findings = collectFindings({
      files: memoryFileSource({ ...model, 'manifest.yaml': extra }),
      repo: repo('model'),
    });

    expect(
      findings.filter((finding) => finding.status === 'fail').map((f) => [f.ruleId, f.pointer]),
    ).toEqual([['M04', '/manifest_version']]);
  });

  it('v0 선언은 표준 규격 스키마(R01)로 이중 판정되지 않는다', () => {
    const findings = collectFindings({ files: memoryFileSource(readTree('invalid/typo-field')) });

    expect(failingRuleIds(findings, 'info')).not.toContain('R01');
  });

  it('선언이 없으면 M01, M02, M03, M04 는 pass 이고 v0.1 경로는 그대로다', () => {
    const findings = collectFindings({ files: memoryFileSource({ 'README.md': '# 문서' }) });

    expect(
      findings.filter((f) => f.ruleId.startsWith('M')).map((f) => [f.ruleId, f.status]),
    ).toEqual([
      ['M01', 'pass'],
      ['M02', 'pass'],
      ['M03', 'pass'],
      ['M04', 'pass'],
    ]);
  });
});

describe('M01 — 선언 필수 org 의 v0 은퇴(결정 5)', () => {
  const v0Tree = readTree('prop-predictor');
  const draft09 = resolveStandardBundle('0.1') as StandardBundle;
  const PUBLISHED: readonly StandardBundle[] = [{ ...draft09, status: 'published' }];
  const check = (
    tree: Readonly<Record<string, string>>,
    declarationRequired: boolean | undefined,
    bundles: readonly StandardBundle[] = PUBLISHED,
  ) => {
    const parsed = parseTargetDocuments(memoryFileSource(tree));
    return checkManifestV0(
      {
        paths: Object.keys(tree),
        documents: parsed.documents,
        malformed: parsed.malformed,
        repoKind: 'model',
        namespace: 'demolab',
        ...(declarationRequired === undefined ? {} : { declarationRequired }),
      },
      undefined,
      bundles,
    );
  };

  it('0.1 이 published 면 선언 필수 org 의 v0 선언은 /manifest_version 으로 거부된다', () => {
    expect(failures(check(v0Tree, true))).toEqual([
      ['M01', 'manifest.yaml', '/manifest_version', 'manifest-v0-retired'],
    ]);
  });

  it.each([
    ['일반 사용자(선언 필수 아님)', false, PUBLISHED],
    ['선언 필수를 모르는 호출자(로컬 SDK)', undefined, PUBLISHED],
    ['은퇴 번들이 아직 draft', true, [draft09]],
    [
      '은퇴 표시가 없는 published 번들',
      true,
      [{ ...draft09, status: 'published', retiresManifestV0: undefined }],
    ],
  ] as const)('%s 는 v0 을 거부하지 않는다', (_name, required, bundles) => {
    expect(failures(check(v0Tree, required, bundles as readonly StandardBundle[]))).toEqual([]);
  });

  it('v1 선언은 은퇴 대상이 아니다', () => {
    const v1 = readTree(`${V1}/pass-fail-judge`);

    expect(failures(check(v1, true)).map(([, , , kind]) => kind)).not.toContain(
      'manifest-v0-retired',
    );
  });

  it('실린 번들(0.1 draft)에서는 선언 필수 org 의 v0 도 표준 미선언 참고 한 줄뿐이다', () => {
    const findings = collectFindings({
      files: memoryFileSource(v0Tree),
      repo: { ...repo('model'), declarationRequired: true },
    });

    expect(
      findings.filter((finding) => finding.status === 'fail').map((f) => [f.ruleId, f.level]),
    ).toEqual([['M04', 'info']]);
  });

  it('검사기 실행은 주입한 번들로 M01 v0 은퇴와 M03 을 판정한다', () => {
    const findings = collectFindings({
      files: memoryFileSource(v0Tree),
      repo: { ...repo('model'), declarationRequired: true },
      standardBundles: PUBLISHED,
    });

    expect(failures(findings).filter(([rule]) => rule === 'M01')).toEqual([
      ['M01', 'manifest.yaml', '/manifest_version', 'manifest-v0-retired'],
    ]);
  });

  it('은퇴 finding 은 사유 코드만 싣고 로그 스키마를 통과한다', () => {
    const findings = check(v0Tree, true);
    const log = serializeLog({
      target: { repoType: 'model', revision: 'abc1234', files: [] },
      findings,
    });

    expect(findings[0]?.detail).toEqual({ kind: 'manifest-v0-retired' });
    expect(validationLogViolations(log)).toEqual([]);
  });
});

describe('M02 — 선언이 가리키는 파일', () => {
  it('examples 의 input 과 expect 가 없으면 그 경로를 path 로 싣고 거부된다', () => {
    const findings = collectFindings({
      files: memoryFileSource(readTree('invalid/missing-example')),
    });

    expect(failures(findings)).toEqual([
      ['M02', 'examples/coil-078.input.json', '/examples/0/input', 'referenced-file-missing'],
      ['M02', 'examples/coil-078.output.json', '/examples/0/expect', 'referenced-file-missing'],
    ]);
  });

  it('run.build 의 Dockerfile 이 없으면 거부된다', () => {
    const tree = Object.fromEntries(
      Object.entries(readTree('prop-predictor')).filter(([path]) => path !== 'Dockerfile'),
    );

    expect(failures(collectFindings({ files: memoryFileSource(tree) }))).toEqual([
      ['M02', 'Dockerfile', '/run/build', 'referenced-file-missing'],
    ]);
  });

  it('data.files 가 하나도 잡지 못하면 거부되고, 목록이면 항목별로 본다', () => {
    const dataset = readTree('eddy-current-samples');
    const manifest = dataset['manifest.yaml'] ?? '';
    const none = collectFindings({ files: memoryFileSource({ 'manifest.yaml': manifest }) });
    const listed = collectFindings({
      files: memoryFileSource({
        ...dataset,
        'manifest.yaml': manifest.replace(
          'files: data/*.jsonl',
          'files: [data/coil-1.jsonl, ./data/coil-9.jsonl]',
        ),
      }),
    });

    expect(failures(none)).toEqual([
      ['M02', 'data/*.jsonl', '/data/files', 'referenced-file-missing'],
    ]);
    expect(failures(listed)).toEqual([
      ['M02', './data/coil-9.jsonl', '/data/files/1', 'referenced-file-missing'],
    ]);
  });

  it('문법이 깨진 선언의 경로는 보지 않는다 (같은 원인을 두 규칙이 말하지 않는다)', () => {
    const findings = collectFindings({
      files: memoryFileSource({
        'manifest.yaml': 'manifest_version: "0"\nkind: model\nexamples: [{ input: nope.json }]\n',
      }),
    });

    expect(failingRuleIds(findings, 'reject')).toEqual(['M01']);
  });
});

describe('glob 대조 — 선형 대조기', () => {
  it.each([
    ['*.jsonl', 'coil-1.jsonl', true],
    ['coil-?.jsonl', 'coil-1.jsonl', true],
    ['coil-?.jsonl', 'coil-10.jsonl', false],
    ['*', '', true],
    ['a*b*c', 'axxbyyc', true],
    ['a*b*c', 'axxbyy', false],
    ['abc', 'abd', false],
  ])('세그먼트 %s 대 %s → %s', (pattern, name, expected) => {
    expect(matchSegment(pattern, name)).toBe(expected);
  });

  it('* 는 / 를 넘지 않고 ** 는 한 세그먼트의 * 와 같다', () => {
    expect(matchGlob('data/*.jsonl', 'data/a.jsonl')).toBe(true);
    expect(matchGlob('data/*.jsonl', 'data/x/a.jsonl')).toBe(false);
    expect(matchGlob('./data/**.jsonl', 'data/a.jsonl')).toBe(true);
  });

  it('역추적 폭발 패턴도 선형 시간 안에 끝난다', () => {
    const started = performance.now();

    expect(matchSegment('*a*a*a*a*a*a*a*a*b', 'a'.repeat(500))).toBe(false);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
