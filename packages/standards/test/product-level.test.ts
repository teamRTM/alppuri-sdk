// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import type { ProductLevel, ProductRef } from '../src/product-level.js';
import {
  commonProductLevel,
  isProductLevel,
  PRODUCT_LEVEL_ORDER,
  PRODUCT_LEVELS,
  ProductLevelError,
} from '../src/product-level.js';

/**
 * 실제 봉투에 실리는 product 는 수준별 필수 필드(serial, window)를 함께 담는다.
 * 판정 함수는 `level` 과 `lot` 만 읽는다는 것을 이 넓은 타입으로 드러낸다.
 */
type TestProduct = ProductRef & {
  readonly serial?: string;
  readonly window?: { readonly source: string; readonly from: string; readonly to: string };
};

const l1 = (serial: string, lot?: string): TestProduct =>
  lot === undefined ? { level: 'L1', serial } : { level: 'L1', serial, lot };
const l2 = (lot: string): TestProduct => ({ level: 'L2', lot });
const l3 = (source: string): TestProduct => ({
  level: 'L3',
  window: { source, from: '2026-08-19T00:00:00Z', to: '2026-08-19T01:00:00Z' },
});

describe('생산품 식별 수준 격자', () => {
  it('L1 개체, L2 그룹, L3 시간창 순서가 고정돼 있다 (L3 가 가장 느슨한 상한)', () => {
    expect(PRODUCT_LEVELS).toEqual(['L1', 'L2', 'L3']);
    expect(PRODUCT_LEVEL_ORDER.L1).toBeLessThan(PRODUCT_LEVEL_ORDER.L2);
    expect(PRODUCT_LEVEL_ORDER.L2).toBeLessThan(PRODUCT_LEVEL_ORDER.L3);
    expect(isProductLevel('L2')).toBe(true);
    expect(isProductLevel('L4')).toBe(false);
  });
});

describe('commonProductLevel — 강등 표 6행', () => {
  it.each([
    ['product 1개는 그 수준 그대로', [l1('s1')], 'L1'],
    ['L1 여러 개, lot 동일 → L2', [l1('s1', 'lot-a'), l1('s2', 'lot-a')], 'L2'],
    ['L1 여러 개, lot 상이 → L3', [l1('s1', 'lot-a'), l1('s2', 'lot-b')], 'L3'],
    ['L2 여러 개, lot 동일 → L2', [l2('lot-a'), l2('lot-a')], 'L2'],
    ['L2 여러 개, lot 상이 → L3', [l2('lot-a'), l2('lot-b')], 'L3'],
    ['하나라도 L3 → L3', [l1('s1', 'lot-a'), l3('press-1')], 'L3'],
  ] as const)('%s', (_name, products, expected) => {
    expect(commonProductLevel(products)).toBe(expected as ProductLevel);
  });

  it('단독 입력은 L3 도 L2 도 그 수준 그대로다 (강등할 상대가 없다)', () => {
    expect(commonProductLevel([l3('press-1')])).toBe('L3');
    expect(commonProductLevel([l2('lot-a')])).toBe('L2');
  });

  it('lot 이 없는 L1 여러 개는 랏을 공통으로 볼 근거가 없어 L3 로 강등한다', () => {
    expect(commonProductLevel([l1('s1'), l1('s2')])).toBe('L3');
    expect(commonProductLevel([l1('s1', 'lot-a'), l1('s2')])).toBe('L3');
  });

  it('입력 순서가 결과를 바꾸지 않는다', () => {
    const products = [l1('s1', 'lot-a'), l3('press-1'), l2('lot-a')];

    expect(commonProductLevel(products)).toBe(commonProductLevel([...products].reverse()));
  });

  it('빈 배열은 사유 코드와 함께 예외다', () => {
    expect(() => commonProductLevel([])).toThrowError(
      expect.objectContaining({ name: 'ProductLevelError', code: 'empty_products' }),
    );
    expect(new ProductLevelError('empty_products', '사유')).toBeInstanceOf(Error);
  });
});
