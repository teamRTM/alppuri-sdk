// SPDX-License-Identifier: AGPL-3.0-only
/**
 * CLI 공용 계약 — exit code, 사유 코드, 주입 의존, 제어 문자 escape.
 *
 * **exit code 를 값으로 반환하고 출력은 주입된 싱크로 보낸다.** 그래서 CLI 가 프로세스 없이
 * 단위 테스트된다(`process.exit`, `process.stdout` 배선은 `bin/` 의 얇은 진입 파일 몫이다).
 * 사유는 산문이 아니라 코드로 낸다(문구가 두 곳에 살지 않는다).
 */
import type { FileSource, ScannerPort } from '../ports.js';

export const CLI_EXIT_CODES = {
  /** 통과 또는 warn 만. */
  ok: 0,
  /** reject 등급 실패가 있다. */
  reject: 1,
  /** 판정을 내지 못했다(인자 오류, 읽을 수 없는 입력, 검사 중 예상 못 한 실패). */
  usage: 2,
} as const;

export type CliExitCode = (typeof CLI_EXIT_CODES)[keyof typeof CLI_EXIT_CODES];

export const CLI_USAGE = 'usage: alppuri-validate [check] <path> [--json]';

/**
 * 종료 사유 코드. `run_failed` 는 검사 도중의 예상 못 한 실패다 — 판정이 아니므로 reject(1)가
 * 아니라 2로 낸다.
 */
export type CliUsageReason =
  'missing_target' | 'unknown_option' | 'duplicate_option' | 'target_unreadable' | 'run_failed';

export type CliDeps = {
  /** 경로 → `FileSource`. 읽을 수 없으면 예외를 던진다. */
  readonly createFileSource: (root: string) => FileSource;
  readonly write: (text: string) => void;
  readonly writeError: (text: string) => void;
  /** 검사 시점 리비전 식별자. 알 수 없으면 생략한다. */
  readonly revision?: string;
  /** 주입하면 R10 이 실제로 돈다. */
  readonly scanner?: ScannerPort;
};

export const usageExit = (deps: CliDeps, reason: CliUsageReason): CliExitCode => {
  deps.writeError(`${CLI_USAGE}\nreason: ${reason}`);
  return CLI_EXIT_CODES.usage;
};

/**
 * 사람이 읽는 출력에 나가는 문자열의 제어 문자를 눈에 보이는 표기로 바꾼다.
 *
 * 제어 문자를 그대로 찍으면 `ESC[2K`(줄 지우기)와 `ESC[nA`(커서 위로)를 담은 **파일명 하나로
 * 판정 줄을 덮어써 위조**할 수 있다 — 검토자가 reject 를 pass 로 읽고 승인하게 된다. `--json` 은
 * JSON 이스케이프가 있어 이 문제가 없지만, 사람 요약은 여기서 막는다.
 */
export const escapeControlCharacters = (value: string): string =>
  [...value]
    .map((character) => {
      const code = character.charCodeAt(0);
      const control = code < 0x20 || code === 0x7f;
      return control ? `\\x${code.toString(16).padStart(2, '0')}` : character;
    })
    .join('');
