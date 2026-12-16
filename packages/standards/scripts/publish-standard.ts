// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 발행 CLI. 알티엠(표준 담당)이 정한 날에 draft 를 published 로 바꾸는 PR 을 만든다.
 *
 * 실행: `pnpm --filter @alppuri/standards publish:standard --version 0.1 --at 2027-01-04T10:00:00+09:00`
 *
 * `--version` 은 `standard/` 아래 버전 디렉토리 이름이다(`0.1`, patch 는 `0.1.1`, 시험 번들은 `0.0-test`).
 * 판정은 `src/standard-publish.ts` 의 순수 계획이 **쓰기 전에** 전부 끝낸다 — 거부되면 아무 파일도 바뀌지
 * 않는다. 쓰기 뒤에는 생성물(번들 모듈, `generated/`)을 다시 만든다(`gen-standard.ts` — 새 정본을 다시
 * 파싱하므로 고친 yaml 이 어긋나면 거기서 실패한다).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { argv, stderr } from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import type { PublishPlan } from '../src/standard-publish.js';
import {
  planStandardPublish,
  prependChangelog,
  StandardPublishError,
} from '../src/standard-publish.js';

import {
  readFrozenSnapshot,
  readStandardEntries,
  standardDirUrl,
  STANDARD_ROOT,
} from './standard-sources.js';

export type PublishArgs = { readonly dir: string; readonly at: string };

/** CLI 인자. 둘 다 필수이고 모르는 인자는 거부한다. */
export const parsePublishArgs = (args: readonly string[]): PublishArgs => {
  const { values } = parseArgs({
    args: [...args],
    options: { version: { type: 'string' }, at: { type: 'string' } },
    strict: true,
  });
  if (values.version === undefined || values.at === undefined) {
    throw new StandardPublishError('unknown-version', '--version 과 --at 이 모두 필요하다');
  }
  return { dir: values.version, at: values.at };
};

/**
 * `root`(기본 `standard/`) 아래 버전 하나를 발행한다. 쓰는 파일은 셋이다 — `<버전>/standard.yaml`,
 * `<버전>/frozen.json`, `CHANGELOG.md`.
 */
export const publishStandard = (args: PublishArgs, root: URL = STANDARD_ROOT): PublishPlan => {
  const entries = readStandardEntries(root).map((entry) => ({
    ...entry,
    frozen: readFrozenSnapshot(entry.dir, root),
  }));
  const yamlUrl = new URL('standard.yaml', standardDirUrl(args.dir, root));
  const standardYaml = existsSync(yamlUrl) ? readFileSync(yamlUrl, 'utf8') : '';
  const plan = planStandardPublish(entries, { ...args, standardYaml });
  const changelogUrl = new URL('CHANGELOG.md', root);
  const changelog = existsSync(changelogUrl) ? readFileSync(changelogUrl, 'utf8') : undefined;
  writeFileSync(yamlUrl, plan.standardYaml, 'utf8');
  writeFileSync(new URL('frozen.json', standardDirUrl(args.dir, root)), plan.frozenJson, 'utf8');
  writeFileSync(changelogUrl, prependChangelog(changelog, plan.changelogEntry), 'utf8');
  return plan;
};

/**
 * CLI 의존(시험에서 바꾼다). 기본은 실제 정본 루트, 생성기 모듈(`gen-standard.ts` — import 하면 생성물을 다시
 * 만든다), 표준 오류 출력이다.
 */
export type PublishCliDeps = {
  readonly root: URL;
  readonly generatorModule: string;
  readonly report: (text: string) => unknown;
};

const DEFAULT_CLI: PublishCliDeps = {
  root: STANDARD_ROOT,
  generatorModule: new URL('./gen-standard.js', import.meta.url).href,
  report: stderr.write.bind(stderr),
};

/** CLI 본체. 발행하고 생성물을 다시 만든다. 실패는 사유 한 줄과 종료 코드 1 이다. */
export const runPublishCli = async (
  args: readonly string[],
  deps: PublishCliDeps = DEFAULT_CLI,
): Promise<number> => {
  try {
    publishStandard(parsePublishArgs(args), deps.root);
    await import(deps.generatorModule);
    return 0;
  } catch (error) {
    deps.report(`${error instanceof Error ? error.message : 'publish failed'}\n`);
    return 1;
  }
};

if (argv[1] !== undefined && import.meta.url === pathToFileURL(argv[1]).href) {
  process.exitCode = await runPublishCli(argv.slice(2));
}
