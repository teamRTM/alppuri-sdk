// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 최소 zip 읽기 — PyTorch 의 zip 저장 형식(`*.pt`, `*.pth`, `*.bin`)에서 `data.pkl` 만 꺼내려고 둔다.
 *
 * 범위는 좁다: 중앙 디렉토리(central directory)를 읽어 이름이 맞는 항목만 꺼내고, 압축은 stored(0)와
 * deflate(8)만 푼다. ZIP64 확장 필드, 암호화, 다른 압축은 **해석 실패**다(조용히 건너뛰지 않는다).
 *
 * 풀린 크기는 `maxBytes` 로 묶는다 — 선언된 크기를 믿지 않고 inflate 출력 상한으로 강제한다
 * (zip bomb 이 메모리를 채우지 못하게).
 *
 * deflate 풀기는 **주입**이다(`InflateRaw`) — 검사기 본문은 `node:` 모듈을 모른다. Node 구현은
 * `src/adapters/node-inflate.ts` 하나다.
 */

export type ZipFailure = 'unparseable' | 'too-large';

/** raw deflate 풀기. 출력이 `maxBytes` 를 넘으면 `too-large`, 깨진 스트림이면 `unparseable` 이다. */
export type InflateRaw = (
  payload: Uint8Array,
  maxBytes: number,
) => { readonly data: Uint8Array } | { readonly failure: ZipFailure };

export type ZipLimits = {
  readonly maxBytes: number;
  readonly inflateRaw: InflateRaw;
};

export type ZipEntry = { readonly name: string; readonly data: Uint8Array };

export type ZipRead =
  | { readonly ok: true; readonly entries: readonly ZipEntry[] }
  | { readonly ok: false; readonly reason: 'unparseable' | 'too-large' };

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;
const END_OF_CENTRAL_MIN = 22;
/** EOCD 뒤의 주석 최대 길이(65535) + EOCD 크기. 이 범위 밖에서는 EOCD 를 찾지 않는다. */
const END_SEARCH_SPAN = 0xffff + END_OF_CENTRAL_MIN;
const CENTRAL_HEADER_SIZE = 46;
const LOCAL_HEADER_SIZE = 30;
const ZIP64_MARK = 0xffffffff;
const STORED = 0;
const DEFLATE = 8;
/** EOCD 의 항목 수가 이 값이면 실제 수는 ZIP64 레코드에 있다(여기서는 해석 실패). */
const ZIP64_COUNT_MARK = 0xffff;

const u16 = (bytes: Uint8Array, at: number): number =>
  (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
const u32 = (bytes: Uint8Array, at: number): number =>
  u16(bytes, at) + u16(bytes, at + 2) * 0x10000;

export const isZip = (bytes: Uint8Array): boolean =>
  bytes.length >= 4 && u32(bytes, 0) === LOCAL_HEADER;

const findEndOfCentral = (bytes: Uint8Array): number => {
  const floor = Math.max(0, bytes.length - END_SEARCH_SPAN);

  for (let at = bytes.length - END_OF_CENTRAL_MIN; at >= floor; at -= 1) {
    if (u32(bytes, at) === END_OF_CENTRAL) {
      return at;
    }
  }

  return -1;
};

type CentralRecord = {
  readonly name: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly localOffset: number;
  readonly next: number;
};

const decoder = new TextDecoder('utf-8', { fatal: false });

const centralRecordAt = (bytes: Uint8Array, at: number): CentralRecord | undefined => {
  if (at + CENTRAL_HEADER_SIZE > bytes.length || u32(bytes, at) !== CENTRAL_HEADER) {
    return undefined;
  }

  const nameLength = u16(bytes, at + 28);
  const extraLength = u16(bytes, at + 30);
  const commentLength = u16(bytes, at + 32);
  const nameStart = at + CENTRAL_HEADER_SIZE;

  return {
    name: decoder.decode(bytes.subarray(nameStart, nameStart + nameLength)),
    method: u16(bytes, at + 10),
    compressedSize: u32(bytes, at + 20),
    localOffset: u32(bytes, at + 42),
    next: nameStart + nameLength + extraLength + commentLength,
  };
};

const payloadOf = (bytes: Uint8Array, record: CentralRecord): Uint8Array | undefined => {
  const at = record.localOffset;

  if (at + LOCAL_HEADER_SIZE > bytes.length || u32(bytes, at) !== LOCAL_HEADER) {
    return undefined;
  }

  const start = at + LOCAL_HEADER_SIZE + u16(bytes, at + 26) + u16(bytes, at + 28);
  const end = start + record.compressedSize;

  return end > bytes.length ? undefined : bytes.subarray(start, end);
};

const inflate = (
  payload: Uint8Array,
  method: number,
  limits: ZipLimits,
): ReturnType<InflateRaw> => {
  if (method === STORED) {
    return payload.length > limits.maxBytes ? { failure: 'too-large' } : { data: payload };
  }

  return method === DEFLATE
    ? limits.inflateRaw(payload, limits.maxBytes)
    : { failure: 'unparseable' };
};

type Collected = { readonly entries: ZipEntry[]; readonly failure?: ZipFailure };

const collect = (
  bytes: Uint8Array,
  first: number,
  count: number,
  wanted: (name: string) => boolean,
  limits: ZipLimits,
): Collected => {
  const entries: ZipEntry[] = [];
  let at = first;

  for (let index = 0; index < count; index += 1) {
    const record = centralRecordAt(bytes, at);

    if (record === undefined || record.localOffset === ZIP64_MARK) {
      return { entries, failure: 'unparseable' };
    }
    if (wanted(record.name)) {
      const payload = payloadOf(bytes, record);
      const inflated =
        payload === undefined || record.compressedSize === ZIP64_MARK
          ? ({ failure: 'unparseable' } as const)
          : inflate(payload, record.method, limits);

      if ('failure' in inflated) {
        return { entries, failure: inflated.failure };
      }

      entries.push({ name: record.name, data: inflated.data });
    }

    at = record.next;
  }

  return { entries };
};

/** 이름이 `wanted` 를 만족하는 항목만 풀어 준다. 항목 하나라도 풀지 못하면 전체가 실패다. */
export const readZipEntries = (
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  limits: ZipLimits,
): ZipRead => {
  const end = findEndOfCentral(bytes);

  if (end < 0) {
    return { ok: false, reason: 'unparseable' };
  }

  const count = u16(bytes, end + 10);
  const offset = u32(bytes, end + 16);

  if (count === ZIP64_COUNT_MARK || offset === ZIP64_MARK || offset >= bytes.length) {
    return { ok: false, reason: 'unparseable' };
  }

  const collected = collect(bytes, offset, count, wanted, limits);

  return collected.failure === undefined
    ? { ok: true, entries: collected.entries }
    : { ok: false, reason: collected.failure };
};
