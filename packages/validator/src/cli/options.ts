// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 하위 명령 공용 인자 해석. 옵션은 **선언한 것만** 받는다 — 모르는 `-` 인자와 두 번 준 옵션은 사유 코드로
 * 거부한다(조용히 넘기면 스크립트 실수가 가려진다).
 */

export type OptionSpec = {
  /** 값 없는 옵션(예: `--json`). 값을 받는 옵션은 없다(에서 `check --out` 과 서명 명령을 지웠다). */
  readonly flags: readonly string[];
};

export type OptionFailure = 'unknown_option' | 'duplicate_option';

export type ParsedOptions =
  | {
      readonly ok: true;
      readonly positional: readonly string[];
      readonly flags: ReadonlySet<string>;
    }
  | { readonly ok: false; readonly reason: OptionFailure };

type State = {
  readonly positional: readonly string[];
  readonly flags: ReadonlySet<string>;
  readonly failure?: OptionFailure;
};

const step =
  (spec: OptionSpec) =>
  (state: State, argument: string): State => {
    if (state.failure !== undefined) {
      return state;
    }
    if (!argument.startsWith('-')) {
      return { ...state, positional: [...state.positional, argument] };
    }
    if (!spec.flags.includes(argument)) {
      return { ...state, failure: 'unknown_option' };
    }
    return state.flags.has(argument)
      ? { ...state, failure: 'duplicate_option' }
      : { ...state, flags: new Set([...state.flags, argument]) };
  };

export const parseOptions = (argv: readonly string[], spec: OptionSpec): ParsedOptions => {
  const initial: State = { positional: [], flags: new Set() };
  const state = argv.reduce(step(spec), initial);
  return state.failure === undefined
    ? { ok: true, positional: state.positional, flags: state.flags }
    : { ok: false, reason: state.failure };
};
