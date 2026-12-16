// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R10 pickle opcode 검사. 표본은 전부 테스트 안에서 바이트로 짓는다(`fakes/pickle-bytes.ts`).
 *
 * 허용과 거부를 **대칭 표**로 둔다 — 같은 모양의 pickle 에서 import 대상만 바꿔, 허용 목록을
 * 걷어내면 허용 칸이, 검출을 걷어내면 거부 칸이 붉어진다.
 */
import { describe, expect, it } from 'vitest';

import {
  UNKNOWN_IMPORT,
  isKnownPickleOpcode,
  parsePickleImports,
} from '../src/checks/pickle-opcodes.js';
import {
  PICKLE_FINDING_CODES,
  PICKLE_SCAN_MAX_BYTES,
  isPickleScanTarget,
  isSafeGlobal,
  scanPickleFile,
} from '../src/checks/pickle-scan.js';
import { readZipEntries } from '../src/checks/zip-entries.js';
import { nodeInflateRaw } from '../src/adapters/node-inflate.js';
import {
  EMPTY_DICT,
  EMPTY_TUPLE,
  MARK,
  MEMOIZE,
  PROTO,
  REDUCE,
  STACK_GLOBAL,
  STOP,
  binUnicode,
  bytesOf,
  callPickle,
  global,
  shortUnicode,
  stackGlobal,
  zipOf,
} from './fakes/pickle-bytes.js';

const DANGEROUS = PICKLE_FINDING_CODES.dangerousImport;
const UNPARSEABLE = PICKLE_FINDING_CODES.unparseable;
const TOO_LARGE = PICKLE_FINDING_CODES.tooLarge;
const ARCHIVE = PICKLE_FINDING_CODES.archiveUnreadable;

const LIMITS = { maxBytes: 10, inflateRaw: nodeInflateRaw };

const codesOf = (path: string, bytes: Uint8Array, maxBytes?: number): readonly string[] =>
  scanPickleFile(path, bytes, { inflateRaw: nodeInflateRaw, maxBytes }).map(
    (finding) => finding.code,
  );

/** torch state_dict 모양 — OrderedDict 에 `_rebuild_tensor_v2(FloatStorage 영속 id, ...)` 한 항목. */
const stateDict = (rebuild: readonly [string, string]): Uint8Array =>
  bytesOf(
    PROTO(2),
    global('collections', 'OrderedDict'),
    'q',
    0,
    EMPTY_TUPLE,
    REDUCE,
    'q',
    1,
    MARK,
    binUnicode('weight'),
    global(rebuild[0], rebuild[1]),
    MARK,
    MARK,
    binUnicode('storage'),
    global('torch', 'FloatStorage'),
    binUnicode('0'),
    binUnicode('cpu'),
    'K',
    4,
    't',
    'Q',
    'K',
    0,
    'K',
    4,
    0x85,
    'K',
    1,
    0x85,
    0x89,
    global('collections', 'OrderedDict'),
    EMPTY_TUPLE,
    REDUCE,
    't',
    REDUCE,
    'u',
    STOP,
  );

/** 허용과 거부의 대칭 표 — 같은 모양에서 import 대상만 다르다. */
const SYMMETRIC: readonly (readonly [
  string,
  readonly [string, string],
  readonly [string, string],
])[] = [
  ['GLOBAL + REDUCE', ['collections', 'OrderedDict'], ['os', 'system']],
  ['GLOBAL + REDUCE (posix)', ['torch._utils', '_rebuild_tensor_v2'], ['posix', 'system']],
  ['GLOBAL + REDUCE (subprocess)', ['numpy', 'dtype'], ['subprocess', 'Popen']],
  ['GLOBAL + REDUCE (builtins)', ['_codecs', 'encode'], ['builtins', 'eval']],
  ['GLOBAL + REDUCE (py2 builtins)', ['torch', 'Size'], ['__builtin__', 'exec']],
];

describe('pickle 검사 — 허용과 거부의 대칭 표', () => {
  it.each(SYMMETRIC)('%s: 허용 import 는 통과, 위험 import 는 검출', (_label, safe, danger) => {
    expect(codesOf('model.pkl', callPickle(safe[0], safe[1]))).toEqual([]);
    expect(codesOf('model.pkl', callPickle(danger[0], danger[1]))).toEqual([DANGEROUS]);
  });

  it.each(SYMMETRIC)('%s: STACK_GLOBAL(protocol 4) 도 같은 판정이다', (_label, safe, danger) => {
    const of = (target: readonly [string, string]): Uint8Array =>
      bytesOf(PROTO(4), stackGlobal(target[0], target[1]), EMPTY_TUPLE, REDUCE, STOP);

    expect(codesOf('model.pkl', of(safe))).toEqual([]);
    expect(codesOf('model.pkl', of(danger))).toEqual([DANGEROUS]);
  });

  it('INST 와 OBJ 가 부르는 import 도 본다', () => {
    const inst = (module: string, name: string): Uint8Array =>
      bytesOf(MARK, 'S', "'echo'\n", `i${module}\n${name}\n`, STOP);
    const obj = (module: string, name: string): Uint8Array =>
      bytesOf(PROTO(2), MARK, global(module, name), binUnicode('x'), 'o', STOP);

    expect(codesOf('a.pkl', inst('collections', 'OrderedDict'))).toEqual([]);
    expect(codesOf('a.pkl', inst('subprocess', 'Popen'))).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', obj('collections', 'OrderedDict'))).toEqual([]);
    expect(codesOf('a.pkl', obj('webbrowser', 'open'))).toEqual([DANGEROUS]);
  });

  it('memo 를 거친 STACK_GLOBAL 도 풀어 본다 (BINGET, LONG_BINGET, GET)', () => {
    const viaMemo = (module: string, name: string): Uint8Array =>
      bytesOf(
        PROTO(4),
        shortUnicode(module),
        'q',
        3,
        '0',
        shortUnicode(name),
        'r',
        [7, 0, 0, 0],
        '0',
        'h',
        3,
        'j',
        [7, 0, 0, 0],
        STACK_GLOBAL,
        EMPTY_TUPLE,
        REDUCE,
        STOP,
      );
    const viaLineMemo = bytesOf(
      shortUnicode('builtins'),
      'p5\n',
      '0',
      'g5\n',
      shortUnicode('exec'),
      STACK_GLOBAL,
      STOP,
    );

    expect(codesOf('a.pkl', viaMemo('collections', 'OrderedDict'))).toEqual([]);
    expect(codesOf('a.pkl', viaMemo('os', 'system'))).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', viaLineMemo)).toEqual([DANGEROUS]);
  });

  it('줄 memo 키는 Python 의 int() 처럼 정수로 접는다 (p1 과 p01 은 같은 자리다)', () => {
    // Python: memo[1] 은 'torch' 뒤 'os' 로, memo[2] 는 'Size' 뒤 'system' 으로 덮인다.
    const aliased = bytesOf(
      binUnicode('torch'),
      'p1\n',
      binUnicode('os'),
      'p01\n',
      binUnicode('Size'),
      'p2\n',
      binUnicode('system'),
      'p02\n',
      'g1\n',
      'g2\n',
      STACK_GLOBAL,
      EMPTY_TUPLE,
      REDUCE,
      STOP,
    );
    // 대조군: 별칭 없이 같은 모양이면 허용 목록 그대로 통과한다.
    const plain = bytesOf(
      binUnicode('torch'),
      'p1\n',
      binUnicode('Size'),
      'p2\n',
      'g0001\n',
      'g2\n',
      STACK_GLOBAL,
      EMPTY_TUPLE,
      REDUCE,
      STOP,
    );

    expect(parsePickleImports(aliased, 0)).toMatchObject({ ok: true, imports: ['os.system'] });
    expect(codesOf('a.pkl', aliased)).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', plain)).toEqual([]);
  });

  it('MEMOIZE 키는 Python 의 len(memo) 다 (줄 키 별칭이 크기를 부풀리지 않는다)', () => {
    // Python: p1, p01 뒤 len(memo) == 1 이라 MEMOIZE 가 memo[1] 을 'system' 으로 덮는다.
    const drift = bytesOf(
      binUnicode('os'),
      'p1\n',
      binUnicode('os'),
      'p01\n',
      binUnicode('system'),
      MEMOIZE,
      binUnicode('Size'),
      'p2\n',
      binUnicode('torch'),
      'p0\n',
      'g0\n',
      'g1\n',
      STACK_GLOBAL,
      STOP,
    );

    expect(parsePickleImports(drift, 0)).toMatchObject({ ok: true, imports: ['torch.system'] });
    expect(codesOf('a.pkl', drift)).toEqual([DANGEROUS]);
  });

  it.each([
    ['부호', 'p+1\n'],
    ['밑줄', 'p1_0\n'],
    ['공백', 'p 1\n'],
    ['유니코드 숫자', 'g\u0661\n'],
    ['빈 키', 'g\n'],
  ])('ASCII 10진이 아닌 memo 키(%s)는 알 수 없는 import 다 (fail-closed)', (_label, memoOp) => {
    const bytes = bytesOf(binUnicode('os'), Buffer.from(memoOp, 'utf8'), STOP);
    const parsed = parsePickleImports(bytes, 0);

    expect(parsed).toMatchObject({ ok: false, imports: [UNKNOWN_IMPORT] });
    expect(codesOf('a.pkl', bytes)).toEqual([DANGEROUS]);
  });

  it('풀리지 않은 import 는 허용 목록 밖이다 (fail-closed)', () => {
    const computed = bytesOf(PROTO(4), 'K', 1, 'K', 2, STACK_GLOBAL, STOP);
    const missingMemo = bytesOf(PROTO(4), 'h', 9, shortUnicode('system'), STACK_GLOBAL, STOP);
    const longText = bytesOf(
      PROTO(4),
      binUnicode('a'.repeat(300)),
      shortUnicode('x'),
      STACK_GLOBAL,
      STOP,
    );
    const ext = bytesOf(PROTO(2), 0x82, 1, EMPTY_TUPLE, REDUCE, STOP);
    const emptyName = bytesOf(global('os', ''), STOP);

    expect(parsePickleImports(computed, 0)).toEqual({
      ok: true,
      imports: [UNKNOWN_IMPORT],
      end: 8,
    });
    expect(codesOf('a.pkl', computed)).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', missingMemo)).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', longText)).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', ext)).toEqual([DANGEROUS]);
    expect(codesOf('a.pkl', emptyName)).toEqual([DANGEROUS]);
  });

  it('import 가 없는 데이터 pickle 은 통과한다 (protocol 0 과 5)', () => {
    const protocol0 = bytesOf(
      MARK,
      'dp0\n',
      "S'k'\n",
      'p1\n',
      'I1\n',
      's',
      'F1.5\n',
      '0',
      'L2\n',
      '0',
      STOP,
    );
    const protocol5 = bytesOf(
      PROTO(5),
      0x95,
      [0, 0, 0, 0, 0, 0, 0, 0],
      EMPTY_DICT,
      MEMOIZE,
      MARK,
      shortUnicode('a'),
      'J',
      [1, 0, 0, 0],
      shortUnicode('b'),
      'G',
      [0, 0, 0, 0, 0, 0, 0, 0],
      shortUnicode('c'),
      'C',
      2,
      'hi',
      shortUnicode('d'),
      'B',
      [1, 0, 0, 0],
      'z',
      shortUnicode('e'),
      0x8e,
      [1, 0, 0, 0, 0, 0, 0, 0],
      'y',
      shortUnicode('f'),
      0x8d,
      [1, 0, 0, 0, 0, 0, 0, 0],
      'w',
      shortUnicode('g'),
      0x96,
      [0, 0, 0, 0, 0, 0, 0, 0],
      shortUnicode('h'),
      0x8a,
      1,
      5,
      shortUnicode('i'),
      0x8b,
      [1, 0, 0, 0],
      5,
      'u',
      ']',
      MARK,
      'N',
      0x88,
      'M',
      [1, 0],
      'U',
      1,
      'x',
      'T',
      [1, 0, 0, 0],
      'y',
      'V',
      'v\n',
      'e',
      '2',
      'a',
      0x8f,
      MARK,
      'K',
      1,
      0x90,
      MARK,
      'K',
      1,
      0x91,
      0x86,
      MARK,
      'K',
      1,
      'l',
      MARK,
      't',
      0x87,
      0x97,
      0x98,
      'P',
      'id\n',
      'Q',
      's',
      MARK,
      'K',
      1,
      '1',
      STOP,
    );

    expect(codesOf('a.pkl', protocol0)).toEqual([]);
    expect(parsePickleImports(protocol5, 0)).toMatchObject({ ok: true, imports: [] });
  });

  it('NEWOBJ 와 NEWOBJ_EX 의 클래스 import 도 허용 목록으로 본다', () => {
    const newobj = (module: string, name: string, ex: boolean): Uint8Array =>
      bytesOf(
        PROTO(4),
        global(module, name),
        EMPTY_TUPLE,
        ...(ex ? [EMPTY_DICT, 0x92] : [0x81]),
        'b',
        STOP,
      );

    expect(codesOf('a.pkl', bytesOf(newobj('collections', 'OrderedDict', false)))).toEqual([]);
    expect(codesOf('a.pkl', bytesOf(newobj('os', 'system', true)))).toEqual([DANGEROUS]);
  });
});

describe('pickle 검사 — 깨진 pickle 은 경고(PICKLE_UNPARSEABLE)다', () => {
  it.each([
    ['STOP 이 없다', bytesOf(PROTO(2), EMPTY_DICT)],
    ['모르는 opcode', bytesOf(PROTO(2), 0xff, STOP)],
    ['스택이 모자란 REDUCE', bytesOf(PROTO(2), REDUCE, STOP)],
    ['마크 없는 POP_MARK', bytesOf('1', STOP)],
    ['마크 없는 INST', bytesOf('ios\nsystem\n', STOP)],
    ['빈 스택 DUP', bytesOf('2', STOP)],
    ['빈 스택 PUT', bytesOf('q', 0, STOP)],
    ['STACK_GLOBAL 스택 부족', bytesOf(shortUnicode('os'), STACK_GLOBAL, STOP)],
    ['잘린 길이 인자', bytesOf(PROTO(4), 'X', [1, 0], STOP)],
    ['길이보다 짧은 데이터', bytesOf(PROTO(4), 'X', [9, 0, 0, 0], 'ab', STOP)],
    ['잘린 고정 인자', bytesOf(PROTO(4), 'J', [1, 0])],
    ['줄 끝이 없는 줄 인자', bytesOf('I12')],
    ['둘째 줄이 없는 GLOBAL', bytesOf('cos\nsystem')],
    ['첫 줄도 없는 GLOBAL', bytesOf('cos')],
    ['텍스트 파일', bytesOf('hello world\n')],
  ])('%s', (_label, bytes) => {
    expect(codesOf('broken.pkl', bytes)).toEqual([UNPARSEABLE]);
  });

  it('깨진 pickle 은 limit-exceeded(거부) 코드가 아니다', () => {
    expect(codesOf('broken.pkl', bytesOf(0xff))).not.toContain(TOO_LARGE);
  });
});

/**
 * Python pickle 은 스트리밍 중에 `GLOBAL` 과 `REDUCE` 를 실행한다 — `STOP` 이 없거나 뒤가 깨져도
 * 그 앞의 `os.system` 은 이미 불렸다. 그래서 해석 실패여도 **이미 모은 import** 로 먼저 판정한다.
 * 대칭 표: 같은 깨진 모양에서 import 만 안전하면 경고(UNPARSEABLE, 예전 형식 꼬리는 통과)로 남는다.
 */
describe('pickle 검사 — 깨진 pickle 도 이미 모은 import 로 먼저 판정한다', () => {
  const call = (module: string, name: string): Uint8Array =>
    bytesOf(PROTO(2), global(module, name), MARK, "S'x'\n", 't', REDUCE);
  const header = bytesOf(PROTO(2), 'K', 1, STOP);
  const cut = (bytes: Uint8Array): Uint8Array => bytes.subarray(0, bytes.length - 2);
  const stateOf = (safe: boolean): Uint8Array =>
    stateDict(safe ? ['torch._utils', '_rebuild_tensor_v2'] : ['os', 'system']);

  const pair = (safe: boolean): readonly [string, string] =>
    safe ? ['collections', 'OrderedDict'] : ['os', 'system'];

  const BROKEN: readonly (readonly [
    string,
    string,
    (safe: boolean) => Uint8Array,
    readonly string[],
  ])[] = [
    ['STOP 없는 GLOBAL + REDUCE', 'x.pkl', (safe) => call(...pair(safe)), [UNPARSEABLE]],
    [
      'GLOBAL + REDUCE 뒤 모르는 opcode',
      'x.pkl',
      (safe) => bytesOf(call(...pair(safe)), 0xff, STOP),
      [UNPARSEABLE],
    ],
    [
      '예전 torch 형식의 잘린 셋째 pickle',
      'legacy.pt',
      (safe) => bytesOf(header, header, cut(stateOf(safe))),
      [],
    ],
    [
      'zip 안의 잘린 data.pkl',
      'model.pt',
      (safe) => zipOf([{ name: 'archive/data.pkl', data: cut(stateOf(safe)) }]),
      [ARCHIVE],
    ],
  ];

  it.each(BROKEN)('%s: 위험 import 는 검출, 안전 import 는 기존 처리', (_l, path, build, safe) => {
    expect(codesOf(path, build(false))).toEqual([DANGEROUS]);
    expect(codesOf(path, build(true))).toEqual(safe);
  });

  it('해석 실패 결과에도 이미 모은 import 가 실린다', () => {
    expect(parsePickleImports(call('os', 'system'), 0)).toEqual({
      ok: false,
      imports: ['os.system'],
    });
  });

  it('마크 없는 INST 는 import 전에 실패한다 (Python 도 pop_mark 가 find_class 보다 먼저다)', () => {
    expect(parsePickleImports(bytesOf('ios\nsystem\n', STOP), 0)).toEqual({
      ok: false,
      imports: [],
    });
  });
});

describe('pickle 검사 — 파일 종류', () => {
  const clean = stateDict(['torch._utils', '_rebuild_tensor_v2']);
  const evil = stateDict(['os', 'system']);

  it('torch state_dict 모양은 허용 목록만으로 통과하고, 재구성 함수를 바꾸면 검출된다', () => {
    expect(codesOf('pytorch_model.pkl', clean)).toEqual([]);
    expect(codesOf('pytorch_model.pkl', evil)).toEqual([DANGEROUS]);
  });

  it.each(['model.pt', 'model.pth', 'pytorch_model.bin'])(
    '%s: zip 안의 */data.pkl 을 본다 (stored 와 deflate)',
    (path) => {
      const zip = (data: Uint8Array, method: 0 | 8): Uint8Array =>
        zipOf([
          { name: 'archive/version', data: bytesOf('3\n') },
          { name: 'archive/data.pkl', data, method },
          { name: 'archive/data/0', data: bytesOf([1, 2, 3, 4]) },
        ]);

      expect(codesOf(path, zip(clean, 0))).toEqual([]);
      expect(codesOf(path, zip(clean, 8))).toEqual([]);
      expect(codesOf(path, zip(evil, 0))).toEqual([DANGEROUS]);
      expect(codesOf(path, zip(evil, 8))).toEqual([DANGEROUS]);
    },
  );

  it('예전 torch 형식(pickle 을 이어 붙인 뒤 원시 바이트)은 앞의 pickle 들을 본다', () => {
    const header = bytesOf(PROTO(2), 'K', 1, STOP);
    const raw = bytesOf([0xde, 0xad, 0xbe, 0xef]);

    expect(codesOf('legacy.pt', bytesOf(header, header, clean, raw))).toEqual([]);
    expect(codesOf('legacy.pth', bytesOf(header, header, evil, raw))).toEqual([DANGEROUS]);
    expect(codesOf('legacy.pt', bytesOf(header))).toEqual([]);
  });

  it('예전 torch 형식은 pickle 다섯 개까지만 해석한다 (원시 저장 바이트를 opcode 로 읽지 않는다)', () => {
    const header = bytesOf(PROTO(2), 'K', 1, STOP);
    // 원시 저장 바이트가 우연히 GLOBAL 모양이어도 torch 는 그 자리를 unpickle 하지 않는다.
    const rawLookingGlobal = bytesOf('cos\nsystem\n');

    expect(
      codesOf('legacy.pt', bytesOf(header, header, header, clean, header, rawLookingGlobal)),
    ).toEqual([]);
    // 대조군: 다섯째 안의 위험 import 는 그대로 검출한다.
    expect(
      codesOf('legacy.pt', bytesOf(header, header, header, clean, evil, rawLookingGlobal)),
    ).toEqual([DANGEROUS]);
  });

  it('.bin 은 첫 opcode 부터 pickle 이 아니면 보지 않는다 (흔한 이름이라 경고를 만들지 않는다)', () => {
    expect(codesOf('tokenizer.bin', bytesOf('not a pickle'))).toEqual([]);
    expect(codesOf('weights.bin', bytesOf([0xde, 0xad, 0xbe, 0xef]))).toEqual([]);
    expect(codesOf('weights.bin', bytesOf(callPickle('os', 'system')))).toEqual([DANGEROUS]);
  });

  it('torch 이름이나 .bin 의 zip 에 pkl 엔트리가 없으면 거부다 (공격자가 고를 수 있는 실패)', () => {
    const noPickle = zipOf([{ name: 'readme.txt', data: bytesOf('x') }]);

    expect(codesOf('model.pt', noPickle)).toEqual([ARCHIVE]);
    expect(codesOf('other.bin', noPickle)).toEqual([ARCHIVE]);
  });

  it('검사 대상이 아닌 이름, 빈 파일, LFS pointer 는 보지 않는다', () => {
    const pointer = bytesOf(
      'version https://git-lfs.github.com/spec/v1\noid sha256:',
      'a'.repeat(64),
      '\nsize 10\n',
    );

    expect(codesOf('README.md', callPickle('os', 'system'))).toEqual([]);
    expect(codesOf('model.pkl', new Uint8Array())).toEqual([]);
    expect(codesOf('model.pt', pointer)).toEqual([]);
    // 앞머리만 pointer 인 파일은 pointer 가 아니다 — 건너뛰지 않고 해석한다.
    expect(codesOf('model.pkl', bytesOf(pointer, callPickle('os', 'system')))).not.toEqual([]);
    expect(isPickleScanTarget('Model.PKL')).toBe(true);
    expect(isPickleScanTarget('data.pickle')).toBe(true);
    expect(isPickleScanTarget('model.safetensors')).toBe(false);
  });

  it('여러 data.pkl 중 하나라도 위험하면 검출이다', () => {
    const zip = zipOf([
      { name: 'a/data.pkl', data: clean },
      { name: 'b/data.pkl', data: evil },
    ]);

    expect(codesOf('model.pt', zip)).toEqual([DANGEROUS]);
  });
});

describe('pickle 검사 — 상한과 깨진 zip', () => {
  const clean = callPickle('collections', 'OrderedDict');

  it('상한을 넘는 pickle 스트림은 거부 코드다 (큰 파일로 검사를 끄지 못한다)', () => {
    expect(codesOf('big.pkl', clean, clean.length - 1)).toEqual([TOO_LARGE]);
    expect(codesOf('big.pkl', clean, clean.length)).toEqual([]);
    expect(PICKLE_SCAN_MAX_BYTES).toBe(64 * 1024 * 1024);
  });

  it('zip 안의 data.pkl 이 풀린 뒤 상한을 넘으면 거부다 (stored, deflate 모두 — zip bomb)', () => {
    const padded = bytesOf(PROTO(2), 'N', ...Array.from({ length: 512 }, () => '0N'), '0', STOP);

    expect(
      codesOf('model.pt', zipOf([{ name: 'x/data.pkl', data: padded, method: 0 }]), 100),
    ).toEqual([TOO_LARGE]);
    expect(
      codesOf('model.pt', zipOf([{ name: 'x/data.pkl', data: padded, method: 8 }]), 100),
    ).toEqual([TOO_LARGE]);
  });

  it.each([
    ['EOCD 가 없다', (zip: Uint8Array) => zip.subarray(0, zip.length - 22)],
    [
      '중앙 디렉토리 서명이 깨졌다',
      (zip: Uint8Array) => {
        const copy = Uint8Array.from(zip);
        const central = Buffer.from(copy).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
        copy[central] = 0;
        return copy;
      },
    ],
    [
      '로컬 헤더 서명이 깨졌다',
      (zip: Uint8Array) => {
        const copy = Uint8Array.from(zip);
        copy[0] = 0x50;
        copy[1] = 0x4b;
        const second = Buffer.from(copy).indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 4);
        copy[second] = 0;
        return copy;
      },
    ],
  ])('%s 이면 거부다 (torch 저장물을 읽지 못한 것은 유보가 아니다)', (_label, damage) => {
    const zip = zipOf([
      { name: 'x/version', data: bytesOf('3') },
      { name: 'x/data.pkl', data: clean },
    ]);

    expect(codesOf('model.pt', damage(zip))).toEqual([ARCHIVE]);
  });

  it('지원하지 않는 압축과 깨진 deflate 스트림은 거부다', () => {
    const bzip = zipOf([{ name: 'x/data.pkl', data: clean, method: 12 }]);
    const deflated = zipOf([{ name: 'x/data.pkl', data: clean, method: 8 }]);
    const corrupt = Uint8Array.from(deflated);
    const payloadAt = 30 + 'x/data.pkl'.length;

    corrupt[payloadAt] = 0xff;
    corrupt[payloadAt + 1] = 0xff;

    expect(codesOf('model.pt', bzip)).toEqual([ARCHIVE]);
    expect(codesOf('model.pt', corrupt)).toEqual([ARCHIVE]);
  });

  it('ZIP64 표시와 범위 밖 좌표는 읽지 못하고, torch 저장물이면 거부다', () => {
    const zip = zipOf([{ name: 'x/data.pkl', data: clean }]);
    const withEnd = (patch: (view: DataView, end: number) => void): Uint8Array => {
      const copy = Uint8Array.from(zip);
      patch(new DataView(copy.buffer), copy.length - 22);
      return copy;
    };
    const centralAt = Buffer.from(zip).indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const withCentral = (field: number, value: number): Uint8Array => {
      const copy = Uint8Array.from(zip);
      new DataView(copy.buffer).setUint32(centralAt + field, value, true);
      return copy;
    };

    expect(
      readZipEntries(
        withEnd((view, end) => view.setUint16(end + 10, 0xffff, true)),
        () => true,
        LIMITS,
      ).ok,
    ).toBe(false);
    expect(
      readZipEntries(
        withEnd((view, end) => view.setUint32(end + 16, 0xffffffff, true)),
        () => true,
        LIMITS,
      ).ok,
    ).toBe(false);
    expect(
      readZipEntries(
        withEnd((view, end) => view.setUint32(end + 16, 0x7fffffff, true)),
        () => true,
        LIMITS,
      ).ok,
    ).toBe(false);
    expect(codesOf('model.pt', withCentral(42, 0xffffffff))).toEqual([ARCHIVE]);
    expect(codesOf('pytorch_model.bin', withCentral(20, 0xffffffff))).toEqual([ARCHIVE]);
    expect(codesOf('model.pth', withCentral(20, 0x7fffffff))).toEqual([ARCHIVE]);
  });
});

describe('pickle 검사 — 저장물 이름과 형식의 대칭 표', () => {
  const protocol0 = (module: string, name: string): Uint8Array =>
    bytesOf(global(module, name), MARK, "S'id'\n", 't', REDUCE, STOP);
  const protocol1 = (module: string, name: string): Uint8Array =>
    bytesOf(global(module, name), EMPTY_TUPLE, REDUCE, STOP);
  const zipped =
    (entry: string) =>
    (module: string, name: string): Uint8Array =>
      zipOf([
        { name: 'archive/version', data: bytesOf('3\n') },
        { name: entry, data: callPickle(module, name), method: 8 },
      ]);

  const TABLE: readonly (readonly [
    string,
    string,
    (module: string, name: string) => Uint8Array,
  ])[] = [
    ['protocol 0 .bin', 'pytorch_model.bin', protocol0],
    ['protocol 1 .bin', 'pytorch_model.bin', protocol1],
    ['protocol 0 .pt(예전 형식)', 'model.pt', protocol0],
    ['대문자 DATA.PKL 엔트리 .pt', 'model.pt', zipped('archive/DATA.PKL')],
    ['대문자 DATA.PKL 엔트리 .bin', 'pytorch_model.bin', zipped('archive/DATA.PKL')],
    ['data.pkl 이 아닌 pkl 엔트리', 'model.pth', zipped('archive/extra.pkl')],
    ['대문자 확장자의 pkl 엔트리', 'model.pt', zipped('x/State.Pkl')],
  ];

  it.each(TABLE)('%s: 허용 import 는 통과, 위험 import 는 검출', (_label, path, build) => {
    expect(codesOf(path, build('collections', 'OrderedDict'))).toEqual([]);
    expect(codesOf(path, build('os', 'system'))).toEqual([DANGEROUS]);
  });

  it('pkl 스트림 그 자체의 해석 실패는 유보(경고)로 남는다', () => {
    expect(codesOf('model.pkl', bytesOf(PROTO(2), 'K'))).toEqual([UNPARSEABLE]);
    expect(codesOf('model.pkl', bytesOf('not a pickle'))).toEqual([UNPARSEABLE]);
  });

  it('pkl 이름의 zip 은 zip 으로 풀지 않고 pickle 스트림으로 본다', () => {
    const zip = zipOf([{ name: 'data.pkl', data: callPickle('os', 'system') }]);

    expect(codesOf('model.pkl', zip)).not.toEqual([]);
  });

  it('torch 저장물 안의 pickle 을 해석하지 못하면 거부다 (유보로 접지 않는다)', () => {
    const broken = zipOf([{ name: 'archive/data.pkl', data: bytesOf(PROTO(2), 'K') }]);

    expect(codesOf('model.pt', broken)).toEqual([ARCHIVE]);
    expect(codesOf('pytorch_model.bin', broken)).toEqual([ARCHIVE]);
  });
});

describe('pickle opcode 표 — protocol 0~5 전부를 안다', () => {
  // CPython Lib/pickle.py 의 opcode 정의 전부(모르는 유효 opcode 로 조기 실패하면 뒤 import 를 못 본다).
  const CPYTHON_OPCODES = '(.012FIJKLMNPQRSTUVXabcd}eghijl]opqrst)uGBC';
  const PROTOCOL_2_TO_5 = [
    0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f,
    0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98,
  ];

  it('CPython 이 정의한 opcode 는 모두 표에 있고, 그 밖의 바이트는 없다', () => {
    const known = [...CPYTHON_OPCODES].map((char) => char.charCodeAt(0)).concat(PROTOCOL_2_TO_5);

    expect(known.filter((code) => !isKnownPickleOpcode(code))).toEqual([]);
    expect(
      Array.from({ length: 256 }, (_unused, code) => code).filter(
        (code) => isKnownPickleOpcode(code) && !known.includes(code),
      ),
    ).toEqual([]);
  });
});

describe('pickle 검사 — 노출 규약', () => {
  it('finding 에는 경로, 코드, 심각도만 있다 (import 이름도 파일 내용도 없다)', () => {
    const findings = scanPickleFile('evil.pkl', callPickle('os', 'system'), {
      inflateRaw: nodeInflateRaw,
    });

    expect(findings).toEqual([{ path: 'evil.pkl', code: DANGEROUS, severity: 'high' }]);
    expect(JSON.stringify(findings)).not.toContain('system');
  });

  it('허용 목록 판정은 마지막 점을 기준으로 모듈과 이름을 가른다', () => {
    expect(isSafeGlobal('torch._utils._rebuild_tensor_v2')).toBe(true);
    expect(isSafeGlobal('collections.OrderedDict.fromkeys')).toBe(false);
    expect(isSafeGlobal('OrderedDict')).toBe(false);
    expect(isSafeGlobal(UNKNOWN_IMPORT)).toBe(false);
  });
});
