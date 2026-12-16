// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { parsePublishArgs, publishStandard, runPublishCli } from '../scripts/publish-standard.js';
import { publishedRecordProblems, readStandardEntries } from '../scripts/standard-sources.js';
import { frozenSnapshotOf } from '../src/standard-frozen.js';
import type { StandardPublishErrorCode } from '../src/standard-publish.js';
import {
  addedValues,
  CHANGELOG_HEADING,
  prependChangelog,
  publishedStandardYaml,
  StandardPublishError,
} from '../src/standard-publish.js';

const REAL_01 = fileURLToPath(new URL('../standard/0.1/', import.meta.url));
const AT = '2027-01-04T10:00:00+09:00';
const roots: string[] = [];

/** 실제 0.1 정본을 복사한 임시 `standard/` 루트. */
const tempRoot = (): { readonly path: string; readonly url: URL } => {
  const path = mkdtempSync(join(tmpdir(), 'publish-standard-'));
  roots.push(path);
  cpSync(REAL_01, join(path, '0.1'), { recursive: true });
  return { path, url: pathToFileURL(`${path}/`) };
};

const read = (root: string, file: string): string => readFileSync(join(root, file), 'utf8');

/** `0.1` 을 복사해 patch 디렉토리를 만든다. `edit` 로 코드 목록 한 파일을 고친다. */
const addPatch = (root: string, dir: string, edit?: (text: string) => string): void => {
  cpSync(join(root, '0.1'), join(root, dir), { recursive: true });
  rmSync(join(root, dir, 'frozen.json'), { force: true });
  const standardYaml = read(root, `${dir}/standard.yaml`)
    .replace(/^version: .*$/mu, `version: ${dir}`)
    .replace(/^status: .*$/mu, 'status: draft')
    .replace(/^published_at: .*\n/mu, '');
  writeFileSync(join(root, dir, 'standard.yaml'), standardYaml);
  const list = join(root, dir, 'codelists', 'retrain-mode.yaml');
  writeFileSync(list, (edit ?? ((text) => text))(readFileSync(list, 'utf8')));
};

const codeOf = (work: () => unknown): StandardPublishErrorCode | undefined => {
  try {
    work();
    return undefined;
  } catch (error) {
    return error instanceof StandardPublishError ? error.code : undefined;
  }
};

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('publish-standard — draft 를 published 로', () => {
  it('status, 발행일, frozen.json, 변경 이력 항목을 만들고 예정일을 지운다', () => {
    const root = tempRoot();
    writeFileSync(
      join(root.path, '0.1', 'standard.yaml'),
      `${read(root.path, '0.1/standard.yaml')}planned_publish_at: '2027-01-01T00:00:00Z'\n`,
    );

    publishStandard({ dir: '0.1', at: AT }, root.url);

    const [entry] = readStandardEntries(root.url);
    const meta = parse(read(root.path, '0.1/standard.yaml')) as Record<string, unknown>;

    expect(entry?.bundle.status).toBe('published');
    expect(entry?.bundle.publishedAt).toBe(AT);
    expect(meta).not.toHaveProperty('planned_publish_at');
    expect(read(root.path, '0.1/standard.yaml')).toContain('# 표준 0.1 버전 메타');
    expect(JSON.parse(read(root.path, '0.1/frozen.json'))).toEqual(
      frozenSnapshotOf(entry?.bundle ?? ({} as never)),
    );
    expect(read(root.path, 'CHANGELOG.md')).toBe(
      `${CHANGELOG_HEADING}\n\n## 0.1.0 — ${AT}\n\n- \`standard/0.1/\` 을 published 로 전환했다(status, published_at, frozen.json).\n`,
    );
  });

  it('이미 published 면 거부하고 아무 파일도 바꾸지 않는다', () => {
    const root = tempRoot();
    publishStandard({ dir: '0.1', at: AT }, root.url);
    const before = ['0.1/standard.yaml', '0.1/frozen.json', 'CHANGELOG.md'].map((file) =>
      read(root.path, file),
    );

    expect(
      codeOf(() => publishStandard({ dir: '0.1', at: '2027-02-01T00:00:00Z' }, root.url)),
    ).toBe('already-published');
    expect(
      ['0.1/standard.yaml', '0.1/frozen.json', 'CHANGELOG.md'].map((f) => read(root.path, f)),
    ).toEqual(before);
  });

  it.each([
    // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력이다.
    ['offset 없는 시각', { dir: '0.1', at: '2027-01-04T10:00:00' }, 'invalid-time'],
    ['달력에 없는 날', { dir: '0.1', at: '2027-02-31T10:00:00+09:00' }, 'invalid-time'],
    ['없는 버전 디렉토리', { dir: '1.0', at: AT }, 'unknown-version'],
  ] as const)('%s 는 사유 코드로 거부한다', (_name, args, code) => {
    const root = tempRoot();

    expect(codeOf(() => publishStandard(args, root.url))).toBe(code);
    expect(parse(read(root.path, '0.1/standard.yaml'))).toMatchObject({ status: 'draft' });
  });
});

describe('publish-standard — 발행 기록이 강등과 삭제를 막는다', () => {
  const demote = (root: string, dir: string): void =>
    writeFileSync(
      join(root, dir, 'standard.yaml'),
      read(root, `${dir}/standard.yaml`)
        .replace(/^status: .*$/mu, 'status: draft')
        .replace(/^published_at: .*\n/mu, ''),
    );

  it('발행 CLI 의 산출물은 발행 기록 대조를 그대로 통과한다(0.1, 0.1.1)', () => {
    const root = tempRoot();

    expect(publishedRecordProblems(root.url)).toEqual([]);
    publishStandard({ dir: '0.1', at: AT }, root.url);
    addPatch(root.path, '0.1.1');
    publishStandard({ dir: '0.1.1', at: '2027-03-01T10:00:00+09:00' }, root.url);

    expect(publishedRecordProblems(root.url)).toEqual([]);
  });

  it('발행 뒤 status 를 draft 로 되돌리고 frozen.json 을 지우면 실패한다', () => {
    const root = tempRoot();
    publishStandard({ dir: '0.1', at: AT }, root.url);
    demote(root.path, '0.1');
    rmSync(join(root.path, '0.1', 'frozen.json'));

    expect(publishedRecordProblems(root.url)).toEqual([
      '0.1.0: 발행 기록이 있는데 published 디렉토리가 없다',
    ]);
  });

  it('발행 뒤 버전 디렉토리를 지우면 실패한다', () => {
    const root = tempRoot();
    publishStandard({ dir: '0.1', at: AT }, root.url);
    rmSync(join(root.path, '0.1'), { recursive: true });

    expect(publishedRecordProblems(root.url)).toEqual([
      '0.1.0: 발행 기록이 있는데 published 디렉토리가 없다',
    ]);
  });
});

describe('publish-standard — patch 는 추가만', () => {
  const withValue = (text: string): string =>
    `${text}  - id: continual\n    name: 연속 학습\n    description: 주기 없이 이어 학습한다\n    since: '0.1'\n`;

  it('직전 patch 대비 값 추가는 발행되고 변경 이력이 추가된 값을 적는다', () => {
    const root = tempRoot();
    publishStandard({ dir: '0.1', at: AT }, root.url);
    addPatch(root.path, '0.1.1', withValue);

    publishStandard({ dir: '0.1.1', at: '2027-03-01T10:00:00+09:00' }, root.url);

    const changelog = read(root.path, 'CHANGELOG.md');

    expect(changelog.indexOf('## 0.1.1')).toBeLessThan(changelog.indexOf('## 0.1.0'));
    expect(changelog).toContain('직전 발행 0.1.0 대비 추가된 값: `retrain-mode/continual`');
  });

  it('값 삭제가 있으면 patch-violation 으로 거부하고 frozen.json 을 만들지 않는다', () => {
    const root = tempRoot();
    publishStandard({ dir: '0.1', at: AT }, root.url);
    addPatch(root.path, '0.1.1', (text) => text.replace(/ {2}- id: adapt[\s\S]*$/u, ''));

    expect(codeOf(() => publishStandard({ dir: '0.1.1', at: AT }, root.url))).toBe(
      'patch-violation',
    );
    expect(() => read(root.path, '0.1.1/frozen.json')).toThrow();
  });

  it('앞선 발행이 없는 patch 는 거부한다', () => {
    const root = tempRoot();
    addPatch(root.path, '0.1.1');

    expect(codeOf(() => publishStandard({ dir: '0.1.1', at: AT }, root.url))).toBe(
      'previous-unpublished',
    );
  });
});

describe('publish-standard — CLI 본체', () => {
  const NOOP = new URL('./fixtures/noop-generator.ts', import.meta.url).href;
  const THROWING = new URL('./fixtures/throwing-generator.ts', import.meta.url).href;

  const cli = async (args: readonly string[], generatorModule: string) => {
    const root = tempRoot();
    const lines: string[] = [];
    const code = await runPublishCli(args, {
      root: root.url,
      generatorModule,
      report: (text) => lines.push(text),
    });
    return { root, code, lines };
  };

  it('발행하고 생성기 모듈을 불러 생성물을 다시 만들며 종료 코드 0 이다', async () => {
    const { root, code, lines } = await cli(['--version', '0.1', '--at', AT], NOOP);

    expect(code).toBe(0);
    expect(lines).toEqual([]);
    expect(parse(read(root.path, '0.1/standard.yaml'))).toMatchObject({ status: 'published' });
  });

  it.each([
    [
      '사유 코드가 있는 거부',
      ['--version', '0.1'],
      NOOP,
      'unknown-version: --version 과 --at 이 모두 필요하다\n',
    ],
    ['Error 가 아닌 실패', ['--version', '0.1', '--at', AT], THROWING, 'publish failed\n'],
  ] as const)('%s 는 한 줄을 알리고 종료 코드 1 이다', async (_name, args, generator, line) => {
    const { code, lines } = await cli(args, generator);

    expect(code).toBe(1);
    expect(lines).toEqual([line]);
  });
});

describe('publish-standard — 순수 갈래', () => {
  it('CLI 인자는 --version 과 --at 이 모두 있어야 한다', () => {
    expect(parsePublishArgs(['--version', '0.1', '--at', AT])).toEqual({ dir: '0.1', at: AT });
    expect(codeOf(() => parsePublishArgs(['--version', '0.1']))).toBe('unknown-version');
    expect(() => parsePublishArgs(['--force'])).toThrow();
  });

  it('최상위 status 가 한 줄이 아니면 yaml 을 추측해 고치지 않는다', () => {
    expect(codeOf(() => publishedStandardYaml('version: 0.1.0\n', AT))).toBe(
      'malformed-standard-yaml',
    );
    expect(publishedStandardYaml('status: draft\npublished_at: x\n  status: y', AT)).toBe(
      `status: published\npublished_at: '${AT}'\n  status: y`,
    );
  });

  it('변경 이력은 제목 아래에 새 항목을 얹고 제목 없는 옛 본문도 보존한다', () => {
    expect(prependChangelog(`${CHANGELOG_HEADING}\n\n## 0.1.0\n`, '## 0.1.1\n')).toBe(
      `${CHANGELOG_HEADING}\n\n## 0.1.1\n\n## 0.1.0\n`,
    );
    expect(prependChangelog('옛 메모\n', '## 0.1.0\n')).toBe(
      `${CHANGELOG_HEADING}\n\n## 0.1.0\n\n옛 메모\n`,
    );
  });

  it('추가된 값은 새 목록의 값까지 모은다', () => {
    expect(
      addedValues(
        { version: '0.1.0', codelists: { a: { x: '엑스' } } },
        { version: '0.1.1', codelists: { a: { x: '엑스', y: '와이' }, b: { z: '제트' } } },
      ),
    ).toEqual(['a/y', 'b/z']);
  });
});
