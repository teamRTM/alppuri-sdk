// SPDX-License-Identifier: AGPL-3.0-only
/**
 * pickle 과 zip 표본을 **테스트 안에서 바이트로** 짓는 도구. 바이너리 fixture 파일을 두지 않는다 —
 * 무엇이 허용이고 무엇이 거부인지가 표본의 opcode 로 읽혀야 한다.
 */
import { deflateRawSync } from 'node:zlib';

export type Piece = string | number | Uint8Array | readonly number[];

/** 문자열은 latin1 바이트, 숫자는 한 바이트, 배열은 그대로 잇는다. */
export const bytesOf = (...pieces: readonly Piece[]): Uint8Array =>
  Uint8Array.from(
    pieces.flatMap((piece) =>
      typeof piece === 'string'
        ? [...Buffer.from(piece, 'latin1')]
        : typeof piece === 'number'
          ? [piece]
          : [...piece],
    ),
  );

const le32 = (value: number): readonly number[] => [
  value & 0xff,
  (value >>> 8) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 24) & 0xff,
];
const le16 = (value: number): readonly number[] => [value & 0xff, (value >>> 8) & 0xff];

export const PROTO = (version: number): Uint8Array => bytesOf(0x80, version);
export const STOP = '.';
export const MARK = '(';
export const REDUCE = 'R';
export const EMPTY_TUPLE = ')';
export const EMPTY_DICT = '}';
export const MEMOIZE = 0x94;
export const STACK_GLOBAL = 0x93;

/** `GLOBAL module name`. */
export const global = (module: string, name: string): string => `c${module}\n${name}\n`;
/** `SHORT_BINUNICODE text`. */
export const shortUnicode = (text: string): Uint8Array =>
  bytesOf(0x8c, Buffer.byteLength(text, 'utf8'), Buffer.from(text, 'utf8'));
/** `BINUNICODE text` (4바이트 길이). */
export const binUnicode = (text: string): Uint8Array =>
  bytesOf('X', le32(Buffer.byteLength(text, 'utf8')), Buffer.from(text, 'utf8'));
/** protocol 4 식 `STACK_GLOBAL` — 모듈과 이름을 문자열로 올리고 memo 에도 남긴다. */
export const stackGlobal = (module: string, name: string): Uint8Array =>
  bytesOf(shortUnicode(module), MEMOIZE, shortUnicode(name), MEMOIZE, STACK_GLOBAL);

/** `callable()` 을 부르는 pickle — `GLOBAL` + 빈 인자 + `REDUCE`. */
export const callPickle = (module: string, name: string): Uint8Array =>
  bytesOf(PROTO(2), global(module, name), EMPTY_TUPLE, REDUCE, STOP);

type ZipMember = {
  readonly name: string;
  readonly data: Uint8Array;
  readonly method?: 0 | 8 | 12;
};

/** 최소 zip — 로컬 헤더, 중앙 디렉토리, EOCD. deflate 는 `node:zlib` 으로 만든다. */
export const zipOf = (members: readonly ZipMember[]): Uint8Array => {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const member of members) {
    const method = member.method ?? 0;
    const payload = method === 8 ? deflateRawSync(member.data) : member.data;
    const name = Buffer.from(member.name, 'utf8');
    const local = bytesOf(
      le32(0x04034b50),
      le16(20),
      le16(0),
      le16(method),
      le32(0),
      le32(0),
      le32(payload.length),
      le32(member.data.length),
      le16(name.length),
      le16(0),
      name,
      payload,
    );
    const central = bytesOf(
      le32(0x02014b50),
      le16(20),
      le16(20),
      le16(0),
      le16(method),
      le32(0),
      le32(0),
      le32(payload.length),
      le32(member.data.length),
      le16(name.length),
      le16(0),
      le16(0),
      le16(0),
      le16(0),
      le32(0),
      le32(offset),
      name,
    );

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const directory = bytesOf(...centrals);
  const end = bytesOf(
    le32(0x06054b50),
    le16(0),
    le16(0),
    le16(members.length),
    le16(members.length),
    le32(directory.length),
    le32(offset),
    le16(0),
  );

  return bytesOf(...locals, directory, end);
};
