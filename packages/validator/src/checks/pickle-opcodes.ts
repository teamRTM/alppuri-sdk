// SPDX-License-Identifier: AGPL-3.0-only
/**
 * pickle opcode 정적 해석 — **역직렬화하지 않는다.** opcode 를 한 개씩 읽으며 스택을 흉내 내고,
 * 모듈 import 가 일어나는 자리(`GLOBAL`, `INST`, `STACK_GLOBAL`, `EXT*`)의 대상만 모은다.
 *
 * 값은 만들지 않는다 — 스택에는 "문자열(짧은 것만)" 과 "그 밖의 값" 두 종류만 있다. `STACK_GLOBAL`
 * 의 모듈과 이름이 문자열로 풀리지 않으면(memo 를 거친 계산 결과 등) **알 수 없는 import** 로
 * 남긴다 — 호출자가 허용 목록 밖으로 본다(fail-closed).
 *
 * 작업량은 입력 길이에 선형이다 — opcode 하나가 최소 1바이트를 먹고, 줄 인자는 `indexOf` 한 번,
 * 길이 인자는 경계 검사 뒤 건너뛴다. memo 는 opcode 수를 넘지 못한다.
 */

/** 해석된 import 대상. 풀리지 않은 `STACK_GLOBAL`, `EXT*` 는 `UNKNOWN_IMPORT` 다. */
export const UNKNOWN_IMPORT = '?';

/**
 * 해석 결과. 실패여도 **그 자리까지 모은 import** 를 싣는다 — Python pickle 은 스트리밍 중에
 * `GLOBAL`, `REDUCE` 를 실행하므로 `STOP` 이 없거나 뒤가 깨져도 앞의 import 는 이미 일어났다.
 */
export type PickleParse =
  | { readonly ok: true; readonly imports: readonly string[]; readonly end: number }
  | { readonly ok: false; readonly imports: readonly string[] };

type StackValue = { readonly text: string | undefined };

const OTHER: StackValue = { text: undefined };
const MARK: StackValue = { text: undefined };

/** 스택에 문자열로 남기는 길이 상한. 모듈 경로보다 긴 문자열은 값으로 들고 있지 않는다. */
const TEXT_KEEP_MAX = 256;

/** 인자 모양. 숫자는 고정 길이 바이트, `lenN` 은 N 바이트 LE 길이가 앞선 가변 데이터. */
type ArgShape = 'none' | 'line' | 'line2' | 1 | 2 | 4 | 8 | 'len1' | 'len4' | 'len8';

/** 스택 효과. `mark` 는 마크까지 걷는다. */
type Effect =
  | { readonly kind: 'push'; readonly text?: 'arg' }
  | { readonly kind: 'pop'; readonly count: number; readonly push: number }
  | { readonly kind: 'mark' }
  | { readonly kind: 'pop-mark'; readonly push: number }
  | { readonly kind: 'dup' }
  | { readonly kind: 'memo-put' }
  | { readonly kind: 'memo-get' }
  | { readonly kind: 'global' }
  | { readonly kind: 'inst' }
  | { readonly kind: 'stack-global' }
  | { readonly kind: 'ext' }
  | { readonly kind: 'none' }
  | { readonly kind: 'stop' };

type Opcode = { readonly arg: ArgShape; readonly effect: Effect };

const op = (arg: ArgShape, effect: Effect): Opcode => ({ arg, effect });
const PUSH: Effect = { kind: 'push' };
const PUSH_TEXT: Effect = { kind: 'push', text: 'arg' };
const NONE: Effect = { kind: 'none' };
const pop = (count: number, push = 0): Effect => ({ kind: 'pop', count, push });
const popMark = (push: number): Effect => ({ kind: 'pop-mark', push });

/** protocol 0~5 의 opcode 전부. 표에 없는 바이트는 해석 실패다. */
const OPCODE_TABLE: readonly (readonly [string | number, Opcode])[] = [
  ['(', op('none', { kind: 'mark' })],
  ['.', op('none', { kind: 'stop' })],
  ['0', op('none', pop(1))],
  ['1', op('none', popMark(0))],
  ['2', op('none', { kind: 'dup' })],
  ['F', op('line', PUSH)],
  ['I', op('line', PUSH)],
  ['J', op(4, PUSH)],
  ['K', op(1, PUSH)],
  ['L', op('line', PUSH)],
  ['M', op(2, PUSH)],
  ['N', op('none', PUSH)],
  ['P', op('line', PUSH)],
  ['Q', op('none', pop(1, 1))],
  ['R', op('none', pop(2, 1))],
  ['S', op('line', PUSH_TEXT)],
  ['T', op('len4', PUSH)],
  ['U', op('len1', PUSH)],
  ['V', op('line', PUSH_TEXT)],
  ['X', op('len4', PUSH_TEXT)],
  ['a', op('none', pop(1))],
  ['b', op('none', pop(1))],
  ['c', op('line2', { kind: 'global' })],
  ['d', op('none', popMark(1))],
  ['}', op('none', PUSH)],
  ['e', op('none', popMark(0))],
  ['g', op('line', { kind: 'memo-get' })],
  ['h', op(1, { kind: 'memo-get' })],
  ['i', op('line2', { kind: 'inst' })],
  ['j', op(4, { kind: 'memo-get' })],
  ['l', op('none', popMark(1))],
  [']', op('none', PUSH)],
  ['o', op('none', popMark(1))],
  ['p', op('line', { kind: 'memo-put' })],
  ['q', op(1, { kind: 'memo-put' })],
  ['r', op(4, { kind: 'memo-put' })],
  ['s', op('none', pop(2))],
  ['t', op('none', popMark(1))],
  [')', op('none', PUSH)],
  ['u', op('none', popMark(0))],
  ['G', op(8, PUSH)],
  ['B', op('len4', PUSH)],
  ['C', op('len1', PUSH)],
  [0x80, op(1, NONE)],
  [0x81, op('none', pop(2, 1))],
  [0x82, op(1, { kind: 'ext' })],
  [0x83, op(2, { kind: 'ext' })],
  [0x84, op(4, { kind: 'ext' })],
  [0x85, op('none', pop(1, 1))],
  [0x86, op('none', pop(2, 1))],
  [0x87, op('none', pop(3, 1))],
  [0x88, op('none', PUSH)],
  [0x89, op('none', PUSH)],
  [0x8a, op('len1', PUSH)],
  [0x8b, op('len4', PUSH)],
  [0x8c, op('len1', PUSH_TEXT)],
  [0x8d, op('len8', PUSH_TEXT)],
  [0x8e, op('len8', PUSH)],
  [0x8f, op('none', PUSH)],
  [0x90, op('none', popMark(0))],
  [0x91, op('none', popMark(1))],
  [0x92, op('none', pop(3, 1))],
  [0x93, op('none', { kind: 'stack-global' })],
  [0x94, op('none', { kind: 'memo-put' })],
  [0x95, op(8, NONE)],
  [0x96, op('len8', PUSH)],
  [0x97, op('none', PUSH)],
  [0x98, op('none', NONE)],
];

const OPCODES: ReadonlyMap<number, Opcode> = new Map(
  OPCODE_TABLE.map(([code, opcode]) => [
    typeof code === 'string' ? code.charCodeAt(0) : code,
    opcode,
  ]),
);

/** 이 바이트가 protocol 0~5 의 opcode 인가(표 완결성은 테스트가 CPython 정의와 대조한다). */
export const isKnownPickleOpcode = (code: number): boolean => OPCODES.has(code);

const LENGTH_BYTES = { len1: 1, len4: 4, len8: 8 } as const;

/** 인자 해석 결과: 다음 위치와 (문자열 인자라면) 그 텍스트 조각들. */
type ArgRead = { readonly next: number; readonly parts: readonly Uint8Array[] } | undefined;

const readUintLE = (bytes: Uint8Array, at: number, width: number): number => {
  let value = 0;

  for (let index = width - 1; index >= 0; index -= 1) {
    value = value * 256 + (bytes[at + index] ?? 0);
  }

  return value;
};

const readLine = (bytes: Uint8Array, at: number): ArgRead => {
  const newline = bytes.indexOf(0x0a, at);

  return newline < 0 ? undefined : { next: newline + 1, parts: [bytes.subarray(at, newline)] };
};

const readArg = (bytes: Uint8Array, at: number, shape: ArgShape): ArgRead => {
  if (shape === 'none') {
    return { next: at, parts: [] };
  }
  if (shape === 'line') {
    return readLine(bytes, at);
  }
  if (shape === 'line2') {
    const first = readLine(bytes, at);
    const second = first === undefined ? undefined : readLine(bytes, first.next);

    return first === undefined || second === undefined
      ? undefined
      : { next: second.next, parts: [...first.parts, ...second.parts] };
  }
  if (typeof shape === 'number') {
    return at + shape > bytes.length ? undefined : { next: at + shape, parts: [] };
  }

  const width = LENGTH_BYTES[shape];

  if (at + width > bytes.length) {
    return undefined;
  }

  const length = readUintLE(bytes, at, width);
  const start = at + width;

  return start + length > bytes.length
    ? undefined
    : { next: start + length, parts: [bytes.subarray(start, start + length)] };
};

const decoder = new TextDecoder('utf-8', { fatal: false });

/** 줄 인자 `'os'` 같은 protocol 0 따옴표 문자열을 벗긴다. 모양이 다르면 그대로 둔다. */
const unquote = (text: string): string =>
  text.length >= 2 && (text[0] === "'" || text[0] === '"') && text.at(-1) === text[0]
    ? text.slice(1, -1)
    : text;

const textOf = (part: Uint8Array | undefined): string | undefined =>
  part === undefined || part.length > TEXT_KEEP_MAX ? undefined : unquote(decoder.decode(part));

type Machine = {
  readonly stack: StackValue[];
  readonly memo: Map<string, StackValue>;
  readonly imports: string[];
};

const popTo = (machine: Machine, count: number): boolean => {
  if (machine.stack.length < count) {
    return false;
  }

  machine.stack.length -= count;

  return true;
};

const popToMark = (machine: Machine): boolean => {
  const index = machine.stack.lastIndexOf(MARK);

  if (index < 0) {
    return false;
  }

  machine.stack.length = index;

  return true;
};

const importName = (module: string | undefined, name: string | undefined): string =>
  module === undefined || name === undefined || module === '' || name === ''
    ? UNKNOWN_IMPORT
    : `${module}.${name}`;

/** Python 이 줄 memo 키로 받는 모양 중 우리가 받는 것 — ASCII 10진 숫자만. */
const DECIMAL_KEY = /^[0-9]+$/;

/**
 * 줄 memo 키(`PUT`, `GET`)를 Python 의 `int()` 결과와 같은 정수 표기로 접는다. `p1` 과 `p01` 은
 * Python 에서 같은 자리다 — 텍스트 그대로 키로 쓰면 두 자리로 갈려 허용 목록의 문자열이 위험한
 * 문자열 자리에 풀린다. 부호, `_`, 공백, 유니코드 숫자처럼 Python 은 받지만 우리가 접지 않는
 * 모양은 `undefined`(fail-closed — 호출자가 알 수 없는 import 로 남긴다). 자릿수 제한이 없는
 * 정수라 `Number` 가 아니라 앞자리 0 을 걷어낸 문자열로 접는다(정밀도 손실이 별칭을 다시 만든다).
 */
const lineKey = (bytes: Uint8Array, at: number): string | undefined => {
  const text = decoder.decode(readLine(bytes, at)?.parts[0] ?? new Uint8Array());

  return DECIMAL_KEY.test(text) ? text.replace(/^0+(?=[0-9])/, '') : undefined;
};

/**
 * memo 키 — 줄 인자는 정수 표기, 고정 폭은 LE 정수, `MEMOIZE` 는 현재 크기다. 키가 Python 과 같은
 * 정수 표기로 접혀 있어야 `memo.size` 가 Python 의 `len(memo)` 와 같다(이미 쓰인 키를 덮는
 * 동작까지 같다).
 */
const memoKey = (
  bytes: Uint8Array,
  at: number,
  shape: ArgShape,
  machine: Machine,
): string | undefined =>
  shape === 'line'
    ? lineKey(bytes, at)
    : typeof shape === 'number'
      ? String(readUintLE(bytes, at, shape))
      : String(machine.memo.size);

/**
 * 접지 못한 memo 키 — 그 자리에 무엇이 풀리는지 모르므로 **알 수 없는 import** 를 남기고 해석을
 * 멈춘다(fail-closed). 해석 실패 결과에도 이 import 가 실려 호출자가 검출로 본다.
 */
const unknownKey = (machine: Machine): false => {
  machine.imports.push(UNKNOWN_IMPORT);

  return false;
};

/** opcode 하나의 스택 효과를 적용한다. 스택이 모자라면 `false`(해석 실패)다. */
const apply = (
  machine: Machine,
  effect: Effect,
  parts: readonly Uint8Array[],
  key: () => string | undefined,
): boolean => {
  switch (effect.kind) {
    case 'push':
      machine.stack.push(effect.text === 'arg' ? { text: textOf(parts[0]) } : OTHER);
      return true;
    case 'pop':
      if (!popTo(machine, effect.count)) return false;
      machine.stack.push(...Array.from({ length: effect.push }, () => OTHER));
      return true;
    case 'mark':
      machine.stack.push(MARK);
      return true;
    case 'pop-mark':
      if (!popToMark(machine)) return false;
      machine.stack.push(...Array.from({ length: effect.push }, () => OTHER));
      return true;
    case 'dup': {
      const top = machine.stack.at(-1);
      if (top === undefined) return false;
      machine.stack.push(top);
      return true;
    }
    case 'memo-put': {
      const top = machine.stack.at(-1);
      const slot = key();
      if (slot === undefined) return unknownKey(machine);
      if (top === undefined) return false;
      machine.memo.set(slot, top);
      return true;
    }
    case 'memo-get': {
      const slot = key();
      if (slot === undefined) return unknownKey(machine);
      machine.stack.push(machine.memo.get(slot) ?? OTHER);
      return true;
    }
    case 'global':
      machine.imports.push(importName(textOf(parts[0]), textOf(parts[1])));
      machine.stack.push(OTHER);
      return true;
    case 'inst':
      // Python 의 load_inst 도 pop_mark 가 find_class 보다 먼저다 — 마크가 없으면 import 는 없다.
      if (!popToMark(machine)) return false;
      machine.imports.push(importName(textOf(parts[0]), textOf(parts[1])));
      machine.stack.push(OTHER);
      return true;
    case 'stack-global': {
      const name = machine.stack.at(-1);
      const module = machine.stack.at(-2);
      if (name === undefined || module === undefined || !popTo(machine, 2)) return false;
      machine.imports.push(importName(module.text, name.text));
      machine.stack.push(OTHER);
      return true;
    }
    case 'ext':
      machine.imports.push(UNKNOWN_IMPORT);
      machine.stack.push(OTHER);
      return true;
    default:
      return true;
  }
};

/**
 * `start` 에서 시작하는 pickle 하나를 `STOP` 까지 해석한다. 표에 없는 opcode, 잘린 인자, 스택
 * 부족, `STOP` 없이 끝남은 전부 해석 실패이고, 실패 결과에도 그때까지 모은 import 가 실린다.
 */
export const parsePickleImports = (bytes: Uint8Array, start: number): PickleParse => {
  const machine: Machine = { stack: [], memo: new Map(), imports: [] };
  const failed: PickleParse = { ok: false, imports: machine.imports };
  let at = start;

  while (at < bytes.length) {
    const opcode = OPCODES.get(bytes[at] ?? -1);

    if (opcode === undefined) {
      return failed;
    }

    const argAt = at + 1;
    const arg = readArg(bytes, argAt, opcode.arg);

    if (arg === undefined) {
      return failed;
    }
    if (opcode.effect.kind === 'stop') {
      return { ok: true, imports: machine.imports, end: arg.next };
    }
    if (
      !apply(machine, opcode.effect, arg.parts, () => memoKey(bytes, argAt, opcode.arg, machine))
    ) {
      return failed;
    }

    at = arg.next;
  }

  return failed;
};
