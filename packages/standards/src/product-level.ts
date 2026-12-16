// SPDX-License-Identifier: Apache-2.0
/**
 * 생산품 식별 수준 격자와 강등 함수.
 *
 * L1 개체(시리얼), L2 그룹(랏, 코일, 배치), L3 시간창(발생원 + 시각 구간). 최소 요건이 L3 이므로
 * "식별 불가 탈락"은 구조적으로 없다. 집계형 chaining 이 여러 원천의 product 를 하나로 합칠 때
 * 공통 상위 수준으로 강등하는 것이 `commonProductLevel` 이다(chaining 계약, 규칙 R05).
 *
 * chaining 그래프 순회와 순환 검출은 이 패키지 소관이 아니다 — 여기는 수준 격자와 강등만 준다.
 */

export type ProductLevel = 'L1' | 'L2' | 'L3';

/** 좁은(구체적인) 수준부터의 순서. */
export const PRODUCT_LEVELS: readonly ProductLevel[] = ['L1', 'L2', 'L3'];

/** 격자 순서값. 클수록 느슨하다 — 강등은 값을 키우는 방향이다. */
export const PRODUCT_LEVEL_ORDER: Readonly<Record<ProductLevel, number>> = {
  L1: 1,
  L2: 2,
  L3: 3,
};

/**
 * 강등 판정에 필요한 최소 형태. 생성 타입 `Product` 가 이 형태에 그대로 들어맞는다 —
 * 판정 함수를 생성 타입에 묶지 않으려고 구조만 요구한다.
 */
export type ProductRef = {
  readonly level: ProductLevel;
  readonly lot?: string;
};

export class ProductLevelError extends Error {
  readonly code: 'empty_products';

  constructor(code: 'empty_products', message: string) {
    super(message);
    this.name = 'ProductLevelError';
    this.code = code;
  }
}

/** 문자열이 생산품 식별 수준인지. */
export const isProductLevel = (value: string): value is ProductLevel =>
  PRODUCT_LEVELS.some((level) => level === value);

/**
 * 여러 product 를 하나로 합칠 때의 공통 수준.
 *
 * - 1개면 그 수준 그대로다(강등할 상대가 없다).
 * - 하나라도 L3 면 L3 다(가장 느슨한 수준이 상한).
 * - 그 밖에는 랏이 하나로 모이면 L2, 랏이 갈리거나 랏을 모르면 L3 다.
 */
export const commonProductLevel = (products: readonly ProductRef[]): ProductLevel => {
  const [first, ...rest] = products;
  if (first === undefined) {
    throw new ProductLevelError('empty_products', '강등 판정에 product 가 최소 1개 필요하다');
  }
  if (rest.length === 0) {
    return first.level;
  }
  if (products.some((product) => product.level === 'L3')) {
    return 'L3';
  }
  const lots = new Set(products.map((product) => product.lot));
  return lots.size === 1 && !lots.has(undefined) ? 'L2' : 'L3';
};
