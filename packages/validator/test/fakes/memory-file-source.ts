// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 메모리 맵 `FileSource` — 단위 런이 파일시스템을 만지지 않게 하는 fake.
 *
 * 경로 거부 규율은 실제 어댑터와 같다(`..`, 절대 경로는 사유 코드로 거부). 그래야 검사기가
 * fake 에서만 통과하는 경로 가정을 갖지 않는다.
 */
import { createHash } from 'node:crypto';

import type { FileMeta, FileSource } from '../../src/ports.js';
import { FileAccessError } from '../../src/ports.js';

const REJECTED_PATH = /(^\/)|(^[A-Za-z]:)|(^|\/)\.\.(\/|$)/;

const sha256Hex = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/**
 * fake 의 실패 주입 축. 실제 어댑터가 내는 실패와 **같은 사유 코드**만 낼 수 있다 —
 * fake 에서만 나는 실패를 만들면 검사기가 실제로는 없는 갈래를 상대하게 된다.
 */
export type MemoryFileSourceOptions = {
  /**
   * `read` 읽기 상한(바이트). 실제 어댑터의 `READ_MAX_BYTES` 와 같은 의미다 —
   * 상한을 넘는 `read` 는 `size_limit` 으로 거부하고 `readPrefix` 는 상한까지만 준다.
   */
  readonly maxReadBytes?: number;
  /** 읽기가 실패하는 경로(권한, 디코딩 실패에 해당). `stat` 은 성공한다. */
  readonly readFailures?: readonly string[];
};

/** 경로 → utf8 본문 맵으로 `FileSource` 를 만든다. */
export const memoryFileSource = (
  entries: Readonly<Record<string, string>>,
  options: MemoryFileSourceOptions = {},
): FileSource => {
  const files = new Map(Object.entries(entries));
  const readFailures = new Set(options.readFailures ?? []);
  const readLimit = options.maxReadBytes ?? Number.POSITIVE_INFINITY;

  const content = (path: string): string => {
    if (REJECTED_PATH.test(path)) {
      throw new FileAccessError('path_rejected', path);
    }
    const text = files.get(path);
    if (text === undefined) {
      throw new FileAccessError('not_found', path);
    }
    return text;
  };

  const bytesOf = (path: string): Buffer => Buffer.from(content(path), 'utf8');

  return {
    list: (): readonly string[] => [...files.keys()].sort(),
    // 실제 어댑터와 같은 순서로 거른다: 경로 → 존재 → 상한 → 읽기 실패.
    read: (path: string): string => {
      const bytes = bytesOf(path);
      if (bytes.byteLength > readLimit) {
        throw new FileAccessError('size_limit', path);
      }
      if (readFailures.has(path)) {
        throw new FileAccessError('read_failed', path);
      }
      return bytes.toString('utf8');
    },
    // 앞부분 읽기도 실제 어댑터와 같은 의미다(바이트 기준으로 자르고 상한으로 한 번 더 조인다).
    readPrefix: (path: string, maxBytes: number): string => {
      const bytes = bytesOf(path);
      if (readFailures.has(path)) {
        throw new FileAccessError('read_failed', path);
      }
      return bytes.subarray(0, Math.max(0, Math.min(maxBytes, readLimit))).toString('utf8');
    },
    stat: (path: string): FileMeta => {
      const bytes = bytesOf(path);
      return {
        path,
        sizeBytes: bytes.byteLength,
        sha256: sha256Hex(bytes.toString('utf8')),
      };
    },
  };
};

/** JSON 값 맵으로 `FileSource` 를 만든다(선언 fixture 를 코드로 조립할 때 쓴다). */
export const memoryJsonSource = (entries: Readonly<Record<string, unknown>>): FileSource =>
  memoryFileSource(
    Object.fromEntries(
      Object.entries(entries).map(([path, value]) => [path, JSON.stringify(value, null, 2)]),
    ),
  );
