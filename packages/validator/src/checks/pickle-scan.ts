// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R10 — 위험한 pickle 정적 검사. picklescan 의 규칙을 옮겼다.
 *
 * pickle 은 불러오는 순간 import 한 함수를 부를 수 있다(`GLOBAL` + `REDUCE` 가 `os.system` 이 된다).
 * 그래서 **역직렬화하지 않고** opcode 만 읽어(`pickle-opcodes.ts`) import 대상을 모으고, 허용 목록
 * (텐서와 배열을 다시 짓는 함수들) 밖의 import 가 하나라도 있으면 검출한다.
 *
 * 대상
 * - `*.pkl`, `*.pickle` — pickle 그 자체.
 * - `*.pt`, `*.pth`, `*.bin` — PyTorch 저장물. zip 형식이면 안의 `*.pkl` 엔트리 전부를(대소문자
 *   무시 — torch 의 miniz 조회가 그렇다), 예전 형식(pickle 을 이어 붙인 것)이면 앞의 pickle 들을
 *   본다. protocol 0/1 pickle 은 `PROTO` 로 시작하지 않으므로 첫 바이트로 거르지 않는다. `*.bin` 은
 *   이름이 흔해서 **import 하나 없이 해석이 실패하면** pickle 이 아닌 것으로 보고 건너뛴다(그 자리까지
 *   Python 도 import 한 것이 없다).
 * - git LFS pointer 는 보지 않는다 — 그 경로에 실제로 있는 것은 pointer 텍스트다.
 *
 * 결과 코드
 * - `PICKLE_DANGEROUS_IMPORT` — 허용 목록 밖 import(풀리지 않은 import 포함, fail-closed).
 * - `PICKLE_UNPARSEABLE` — pickle 스트림(`*.pkl`, 예전 torch 형식)을 해석하지 못했다. **거부가 아니라
 *   경고**다(서버가 판정 유보로 남긴다).
 * - `PICKLE_ARCHIVE_UNREADABLE` — torch 이름이나 `.bin` 의 **zip** 을 끝까지 보지 못했다(우리 리더가
 *   못 읽는 형식, pkl 엔트리 없음, 안의 pickle 해석 실패). 그 형식은 공격자가 고를 수 있고 torch 는
 *   그대로 불러오므로 유보가 아니라 **거부**다.
 * - `PICKLE_TOO_LARGE` — pickle 스트림이 상한을 넘는다. 큰 파일로 검사를 끄지 못하게 **거부**다.
 *
 * finding 에는 경로와 코드만 담는다 — import 이름도 파일 내용도 싣지 않는다.
 */
import type { ScanFinding } from '../ports.js';

import { parsePickleImports } from './pickle-opcodes.js';
import type { InflateRaw, ZipLimits } from './zip-entries.js';
import { isZip, readZipEntries } from './zip-entries.js';

export const PICKLE_FINDING_CODES = {
  dangerousImport: 'PICKLE_DANGEROUS_IMPORT',
  unparseable: 'PICKLE_UNPARSEABLE',
  tooLarge: 'PICKLE_TOO_LARGE',
  archiveUnreadable: 'PICKLE_ARCHIVE_UNREADABLE',
} as const;

/** pickle 스트림 하나(원본 또는 zip 안에서 풀린 `data.pkl`)의 바이트 상한. */
export const PICKLE_SCAN_MAX_BYTES = 64 * 1024 * 1024;

/**
 * 예전 torch 형식은 pickle 5개(magic, protocol, sys_info, 본체, storage 키)를 이어 붙이고 그 뒤에
 * 원시 저장 바이트를 둔다. torch 는 다섯 개까지만 unpickle 하므로 그 뒤를 opcode 로 읽으면
 * 텐서 값이 우연히 GLOBAL 모양일 때 거짓 검출이 난다 — 정확히 다섯 개까지만 본다.
 */
const MAX_SEQUENTIAL_PICKLES = 5;

/**
 * 허용 import — 모듈별 이름. picklescan 의 safe globals 에 torch 의 텐서/파라미터 재구성 함수와
 * dtype, numpy 2 의 모듈 경로를 더했다. **이 밖의 import 는 전부 검출이다**(알 수 없음 포함).
 */
export const PICKLE_SAFE_GLOBALS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['collections', new Set(['OrderedDict'])],
  [
    'torch',
    new Set([
      'BFloat16Storage',
      'BoolStorage',
      'ByteStorage',
      'CharStorage',
      'ComplexDoubleStorage',
      'ComplexFloatStorage',
      'DoubleStorage',
      'FloatStorage',
      'HalfStorage',
      'IntStorage',
      'LongStorage',
      'QInt32Storage',
      'QInt8Storage',
      'QUInt2x4Storage',
      'QUInt4x2Storage',
      'QUInt8Storage',
      'ShortStorage',
      'Size',
      'bfloat16',
      'bool',
      'float16',
      'float32',
      'float64',
      'int8',
      'int16',
      'int32',
      'int64',
      'uint8',
    ]),
  ],
  [
    'torch._utils',
    new Set([
      '_rebuild_tensor',
      '_rebuild_tensor_v2',
      '_rebuild_parameter',
      '_rebuild_parameter_with_state',
    ]),
  ],
  ['torch._tensor', new Set(['_rebuild_from_type_v2'])],
  ['numpy', new Set(['dtype', 'ndarray'])],
  ['numpy.core.multiarray', new Set(['_reconstruct', 'scalar'])],
  ['numpy._core.multiarray', new Set(['_reconstruct', 'scalar'])],
  // protocol 2 로 저장한 numpy 배열이 bytes 를 싣는 방식이다(문자열 인코딩만 한다).
  ['_codecs', new Set(['encode'])],
]);

const PICKLE_EXTENSIONS = ['.pkl', '.pickle'] as const;
const TORCH_EXTENSIONS = ['.pt', '.pth'] as const;
const BIN_EXTENSION = '.bin';
const ARCHIVE_PICKLE_EXTENSION = '.pkl';
const LFS_POINTER_MAX_BYTES = 1024;
const LFS_POINTER_SHAPE =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\noid sha256:[0-9a-f]{64}\nsize (0|[1-9][0-9]*)\n$/;

const endsWithAny = (path: string, extensions: readonly string[]): boolean => {
  const lower = path.toLowerCase();

  return extensions.some((extension) => lower.endsWith(extension));
};

/** 이 경로가 pickle 검사 대상 이름인가(내용 판정은 `scanPickleFile` 이 한다). */
export const isPickleScanTarget = (path: string): boolean =>
  endsWithAny(path, [...PICKLE_EXTENSIONS, ...TORCH_EXTENSIONS, BIN_EXTENSION]);

/** 허용 목록 안인가. `module.name` 에서 마지막 점을 기준으로 가른다. */
export const isSafeGlobal = (qualified: string): boolean => {
  const dot = qualified.lastIndexOf('.');

  return (
    dot > 0 &&
    (PICKLE_SAFE_GLOBALS.get(qualified.slice(0, dot))?.has(qualified.slice(dot + 1)) ?? false)
  );
};

type StreamVerdict = 'clean' | 'dangerous' | 'unparseable' | 'too-large';

/**
 * 스트림 판정 — 파일 판정에 더해 `not-pickle`(첫 pickle 이 import 하나 없이 실패)을 가른다.
 * 그 자리는 이름에 따라 해석 실패(`*.pkl`, 예전 torch)이거나 대상 아님(`*.bin`)이다.
 */
type StreamRead = StreamVerdict | 'not-pickle';

/**
 * pickle 스트림 하나 — 이어 붙은 pickle 을 차례로 본다. 해석이 실패해도 **그때까지 모은 import**
 * 로 먼저 판정한다(Python 은 스트리밍 중에 import 하고 부른다). 위험하지 않은 실패는 첫 pickle
 * 이면 해석 실패, 그 뒤면 끝이다.
 */
const judgeStream = (bytes: Uint8Array, maxBytes: number): StreamRead => {
  if (bytes.length > maxBytes) {
    return 'too-large';
  }

  let at = 0;

  for (let index = 0; index < MAX_SEQUENTIAL_PICKLES && at < bytes.length; index += 1) {
    const parsed = parsePickleImports(bytes, at);

    if (parsed.imports.some((qualified) => !isSafeGlobal(qualified))) {
      return 'dangerous';
    }
    if (!parsed.ok) {
      // 예전 torch 형식은 pickle 뒤에 원시 저장 바이트가 온다 — 첫 pickle 뒤의 실패는 끝이다.
      if (index > 0) return 'clean';
      return parsed.imports.length === 0 ? 'not-pickle' : 'unparseable';
    }

    at = parsed.end;
  }

  return 'clean';
};

const isArchivePickle = (name: string): boolean =>
  name.toLowerCase().endsWith(ARCHIVE_PICKLE_EXTENSION);

/**
 * zip 저장물(torch 이름 또는 `.bin`) — 안의 `*.pkl` 엔트리 전부. 끝까지 보지 못한 모든 갈래(리더가
 * 못 읽는 형식, pkl 엔트리 없음, 안의 pickle 해석 실패)는 **거부**(`archive-unreadable`)다.
 */
const judgeArchive = (bytes: Uint8Array, limits: ZipLimits): FileVerdict => {
  const read = readZipEntries(bytes, isArchivePickle, limits);

  if (!read.ok) {
    return read.reason === 'too-large' ? 'too-large' : 'archive-unreadable';
  }
  if (read.entries.length === 0) {
    return 'archive-unreadable';
  }

  const verdicts = read.entries.map((entry) => judgeStream(entry.data, limits.maxBytes));

  if (verdicts.includes('dangerous')) return 'dangerous';
  if (verdicts.includes('too-large')) return 'too-large';

  return verdicts.every((verdict) => verdict === 'clean') ? 'clean' : 'archive-unreadable';
};

/**
 * git LFS pointer 텍스트인가 — **규격 그대로의 세 줄만**(1 KiB 이하, `version`, `oid sha256:`,
 * `size` 각 줄이 `\n` 으로 끝나고 그 뒤에 아무것도 없다). 앞머리만 비교하면 pointer 줄 뒤에 악성
 * 바이트를 붙인 파일이 검사를 건너뛴다. 규칙은 `@alppuri/shared` 의 `tryParseLfsPointer` 와 같고
 * (validator 는 shared 에 의존하지 않아 옮겨 적었다) api 의 동치 테스트가 둘을 맞춘다.
 */
export const isLfsPointer = (bytes: Uint8Array): boolean => {
  if (bytes.length > LFS_POINTER_MAX_BYTES) {
    return false;
  }

  const size = LFS_POINTER_SHAPE.exec(new TextDecoder().decode(bytes))?.[1];

  return size !== undefined && Number.isSafeInteger(Number(size));
};

type FileVerdict = StreamVerdict | 'archive-unreadable';

/** 파일 하나의 판정. 검사 대상이 아니면 `undefined` 다. */
const judgeFile = (path: string, bytes: Uint8Array, limits: ZipLimits): FileVerdict | undefined => {
  if (!isPickleScanTarget(path) || bytes.length === 0 || isLfsPointer(bytes)) {
    return undefined;
  }
  // `*.pkl` 은 pickle 로 불린다 — zip 모양이어도 pickle.load 는 zip 으로 풀지 않는다.
  if (!endsWithAny(path, PICKLE_EXTENSIONS) && isZip(bytes)) {
    return judgeArchive(bytes, limits);
  }

  const verdict = judgeStream(bytes, limits.maxBytes);

  if (verdict !== 'not-pickle') {
    return verdict;
  }

  return endsWithAny(path, [BIN_EXTENSION]) ? undefined : 'unparseable';
};

const FINDING_OF: Readonly<Record<Exclude<FileVerdict, 'clean'>, Omit<ScanFinding, 'path'>>> = {
  dangerous: { code: PICKLE_FINDING_CODES.dangerousImport, severity: 'high' },
  unparseable: { code: PICKLE_FINDING_CODES.unparseable, severity: 'low' },
  'too-large': { code: PICKLE_FINDING_CODES.tooLarge, severity: 'medium' },
  'archive-unreadable': { code: PICKLE_FINDING_CODES.archiveUnreadable, severity: 'medium' },
};

export type PickleScanOptions = {
  /** zip 안 deflate 풀기(주입). Node 구현은 `nodeInflateRaw` 다. */
  readonly inflateRaw: InflateRaw;
  /** pickle 스트림 하나의 상한. 기본 `PICKLE_SCAN_MAX_BYTES`(테스트가 작은 값으로 상한 갈래를 본다). */
  readonly maxBytes?: number | undefined;
};

/** 파일 하나를 검사한다. 대상이 아니거나 깨끗하면 빈 목록이다. */
export const scanPickleFile = (
  path: string,
  bytes: Uint8Array,
  options: PickleScanOptions,
): readonly ScanFinding[] => {
  const verdict = judgeFile(path, bytes, {
    inflateRaw: options.inflateRaw,
    maxBytes: options.maxBytes ?? PICKLE_SCAN_MAX_BYTES,
  });

  return verdict === undefined || verdict === 'clean' ? [] : [{ path, ...FINDING_OF[verdict] }];
};
