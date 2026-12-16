// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { CanonicalJsonError, canonicalize, canonicalSha256 } from '../src/canonical.js';
import { VECTORS } from './vectors.js';

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

const cyclic = (): unknown => {
  const node: { self?: unknown } = {};
  node.self = node;
  return node;
};

/** 벡터 파일의 거부 이름 → 실제 입력. 이름이 늘면 이 표가 없는 이름을 만나 테스트가 깨진다. */
const REJECT_INPUTS: Readonly<Record<string, unknown>> = {
  NaN: { v: Number.NaN },
  Infinity: [Number.POSITIVE_INFINITY],
  '-Infinity': [Number.NEGATIVE_INFINITY],
  undefined: { v: undefined },
  function: { v: () => 1 },
  bigint: [1n],
  cycle: cyclic(),
};

const codeOf = (action: () => unknown): string => {
  try {
    action();
    return 'no-throw';
  } catch (error) {
    return error instanceof CanonicalJsonError ? error.code : 'other';
  }
};

describe('canonicalize — RFC 8785 JCS 벡터', () => {
  it.each(VECTORS.canonicalJson.map((vector) => [vector.name, vector] as const))(
    '%s',
    (_name, vector) => {
      const text = canonicalize(vector.input);

      expect(text).toBe(vector.expected);
      expect(sha256(text)).toBe(vector.expectedSha256);
      expect(canonicalSha256(vector.input)).toBe(vector.expectedSha256);
    },
  );

  it('-0 은 "0" 이다', () => {
    expect(canonicalize([-0])).toBe('[0]');
  });

  it('벡터의 거부 목록 전부가 전용 오류로 거부된다', () => {
    const codes = VECTORS.canonicalJsonRejects.map((name) => {
      expect(Object.hasOwn(REJECT_INPUTS, name), name).toBe(true);
      return codeOf(() => canonicalize(REJECT_INPUTS[name]));
    });

    expect(codes).toEqual([
      'canonical-non-finite',
      'canonical-non-finite',
      'canonical-non-finite',
      'canonical-unsupported-type',
      'canonical-unsupported-type',
      'canonical-unsupported-type',
      'canonical-cycle',
    ]);
  });

  it('JSON 이 아닌 객체(Date, Map, 배열 구멍)는 거부한다', () => {
    expect(codeOf(() => canonicalize({ at: new Date(0) }))).toBe('canonical-unsupported-type');
    expect(codeOf(() => canonicalize(new Map()))).toBe('canonical-unsupported-type');
    expect(codeOf(() => canonicalize(new Array<number>(2)))).toBe('canonical-unsupported-type');
    expect(codeOf(() => canonicalize(Symbol('x')))).toBe('canonical-unsupported-type');
  });

  it('같은 객체를 두 번 참조하는 것은 순환이 아니다', () => {
    const shared = { a: 1 };

    expect(canonicalize({ x: shared, y: shared })).toBe('{"x":{"a":1},"y":{"a":1}}');
  });

  it('prototype 없는 객체도 평범한 객체로 본다', () => {
    const bare = Object.assign(Object.create(null) as object, { b: 1, a: 2 });

    expect(canonicalize(bare)).toBe('{"a":2,"b":1}');
  });

  it('오류 메시지에 입력 값이 실리지 않는다', () => {
    const sentinel = 'FAKE-SECRET-SENTINEL-0001';
    const thrown = ((): unknown => {
      try {
        return canonicalize({ [sentinel]: Number.NaN });
      } catch (error) {
        return error;
      }
    })();

    expect(thrown).toBeInstanceOf(CanonicalJsonError);
    expect((thrown as Error).message).not.toContain(sentinel);
  });
});
