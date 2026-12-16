// SPDX-License-Identifier: AGPL-3.0-only
/**
 * canonical JSON — RFC 8785 JCS(JSON Canonicalization Scheme).
 *
 * 서명과 해시의 입력은 **바이트가 한 벌**이어야 한다. 같은 값을 두 구현(이미지의 검사기와 허브)이
 * 다른 바이트로 적으면 서명이 맞아도 대조가 갈라진다. 그래서 규칙을 좁게 고정한다.
 *
 * - 객체 키는 UTF-16 code unit 오름차순(`Array.prototype.sort` 의 기본 비교가 정확히 그것이다),
 *   공백 없음, 원시값 표기는 ECMAScript `JSON.stringify` 그대로(-0 은 "0").
 * - JSON 값이 아닌 것(NaN, Infinity, undefined, 함수, bigint, symbol, 순환, 평범한 객체가 아닌 것)은
 *   **조용히 빼지 않고 거부한다** — `JSON.stringify` 처럼 빼 버리면 서명한 값과 보이는 값이 달라진다.
 * - 오류에는 사유 코드만 싣는다(입력 값은 싣지 않는다).
 */
import { createHash } from 'node:crypto';

export type CanonicalJsonErrorCode =
  'canonical-non-finite' | 'canonical-unsupported-type' | 'canonical-cycle';

export class CanonicalJsonError extends Error {
  readonly code: CanonicalJsonErrorCode;

  constructor(code: CanonicalJsonErrorCode) {
    super(code);
    this.name = 'CanonicalJsonError';
    this.code = code;
  }
}

const isPlainObject = (value: object): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const primitive = (value: unknown): string | undefined => {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new CanonicalJsonError('canonical-non-finite');
    }
    return JSON.stringify(value);
  }
  return undefined;
};

const encode = (value: unknown, ancestors: readonly object[]): string => {
  const scalar = primitive(value);
  if (scalar !== undefined) {
    return scalar;
  }
  if (typeof value !== 'object' || value === null) {
    throw new CanonicalJsonError('canonical-unsupported-type');
  }
  if (ancestors.includes(value)) {
    throw new CanonicalJsonError('canonical-cycle');
  }
  const path = [...ancestors, value];
  if (Array.isArray(value)) {
    const items = Array.from({ length: value.length }, (_, index) => {
      if (!Object.hasOwn(value, index)) {
        throw new CanonicalJsonError('canonical-unsupported-type');
      }
      return encode(value[index], path);
    });
    return `[${items.join(',')}]`;
  }
  if (!isPlainObject(value)) {
    throw new CanonicalJsonError('canonical-unsupported-type');
  }
  const record = value as Readonly<Record<string, unknown>>;
  const members = Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${encode(record[key], path)}`);
  return `{${members.join(',')}}`;
};

/** 값 → canonical JSON 문자열. JSON 값이 아니면 `CanonicalJsonError`. */
export const canonicalize = (value: unknown): string => encode(value, []);

/** canonical JSON 의 UTF-8 바이트. */
export const canonicalBytes = (value: unknown): Uint8Array =>
  Buffer.from(canonicalize(value), 'utf8');

/** canonical JSON 의 UTF-8 바이트의 sha256(소문자 hex). */
export const canonicalSha256 = (value: unknown): string =>
  createHash('sha256').update(canonicalBytes(value)).digest('hex');
