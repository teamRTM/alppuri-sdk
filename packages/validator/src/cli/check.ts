// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `check <경로> [--json]` — 정적 검사(올리기 전에 내 PC 에서 미리 보는 셀프 검사).
 *
 * 인자 없이 `alppuri-validate <경로>` 로 부르던 기존 형태는 이 명령의 별칭이다(호환).
 * exit code: reject 있으면 1, warn 만이거나 통과면 0, 판정을 못 내면 2. 인증은 허브만 한다 — 이 명령은
 * 서명할 산출물을 쓰지 않는다.
 */
import type { ValidationLog } from '../log-format.js';
import type { FileSource } from '../ports.js';
import { runValidation } from '../run.js';
import type { CliDeps, CliExitCode, CliUsageReason } from './common.js';
import { CLI_EXIT_CODES, usageExit } from './common.js';
import { attempt } from './io.js';
import { parseOptions } from './options.js';
import { formatSummary } from './summary.js';

export type CheckArgs = {
  readonly target: string;
  readonly json: boolean;
};

export type ParsedCheckArgs =
  ({ readonly ok: true } & CheckArgs) | { readonly ok: false; readonly reason: CliUsageReason };

export const parseCheckArgs = (argv: readonly string[]): ParsedCheckArgs => {
  const parsed = parseOptions(argv, { flags: ['--json'] });
  if (!parsed.ok) {
    return parsed;
  }
  const target = parsed.positional[0];
  if (parsed.positional.length !== 1 || target === undefined || target.length === 0) {
    return { ok: false, reason: 'missing_target' };
  }
  return { ok: true, target, json: parsed.flags.has('--json') };
};

const runLog = (deps: CliDeps, files: FileSource): ValidationLog | undefined => {
  const result = attempt(() =>
    runValidation({
      files,
      ...(deps.revision === undefined ? {} : { revision: deps.revision }),
      ...(deps.scanner === undefined ? {} : { scanner: deps.scanner }),
    }),
  );
  return result.ok ? result.value : undefined;
};

/** `check` 본문. 판정은 `runValidation` 한 벌이고 이 함수는 입출력만 한다. */
export const runCheck = (argv: readonly string[], deps: CliDeps): CliExitCode => {
  const args = parseCheckArgs(argv);
  if (!args.ok) {
    return usageExit(deps, args.reason);
  }
  const opened = attempt(() => deps.createFileSource(args.target));
  if (!opened.ok) {
    return usageExit(deps, 'target_unreadable');
  }
  const log = runLog(deps, opened.value);
  if (log === undefined) {
    return usageExit(deps, 'run_failed');
  }
  deps.write(args.json ? JSON.stringify(log, null, 2) : formatSummary(args.target, log));
  return log.summary.verdict === 'reject' ? CLI_EXIT_CODES.reject : CLI_EXIT_CODES.ok;
};
