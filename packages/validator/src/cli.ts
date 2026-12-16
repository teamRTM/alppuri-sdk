// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `alppuri-validate` 의 진입 — 하위 명령 분기.
 *
 * | 명령 | 하는 일 |
 * | --- | --- |
 * | `check <경로>` | 정적 검사(올리기 전 셀프 검사). 인증은 허브만 한다 |
 *
 * 첫 인자가 하위 명령 이름이 아니면 기존 형태(`alppuri-validate <경로> [--json]`)로 보고 `check` 로
 * 넘긴다(호환). 이름이 `check` 인 폴더는 `./check` 로 부른다.
 *
 * 사유 문구를 이 파일과 하위 명령 파일에 적지 않는다. 검사 결과의 사유 줄은 규칙 카탈로그의
 * `messageKo` 이고, 나머지 출력은 구조 라벨과 기계 판독 코드뿐이다.
 */
import { runCheck, parseCheckArgs } from './cli/check.js';
import type { CliDeps, CliExitCode, CliUsageReason } from './cli/common.js';

export type { CliDeps, CliExitCode, CliUsageReason } from './cli/common.js';
export { CLI_EXIT_CODES, CLI_USAGE, escapeControlCharacters } from './cli/common.js';
export { formatSummary } from './cli/summary.js';
export type { CheckArgs, ParsedCheckArgs } from './cli/check.js';
export { parseCheckArgs } from './cli/check.js';

export type ParsedArgs =
  | { readonly ok: true; readonly target: string; readonly json: boolean }
  | { readonly ok: false; readonly reason: CliUsageReason };

/** 기존 형태의 인자 해석(대상과 `--json`). `check` 의 해석을 그대로 쓴다. */
export const parseArgs = (argv: readonly string[]): ParsedArgs => {
  const parsed = parseCheckArgs(argv);
  return parsed.ok ? { ok: true, target: parsed.target, json: parsed.json } : parsed;
};

const SUBCOMMANDS: ReadonlyMap<string, (argv: readonly string[], deps: CliDeps) => CliExitCode> =
  new Map([['check', runCheck]]);

/** CLI 본문. 프로세스를 만지지 않고 exit code 를 값으로 낸다. */
export const runCli = (argv: readonly string[], deps: CliDeps): CliExitCode => {
  const command = SUBCOMMANDS.get(argv[0] ?? '');
  return command === undefined ? runCheck(argv, deps) : command(argv.slice(1), deps);
};
