// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining product 강등 규칙 — 집계는 식별 수준을 **느슨하게만** 만든다.
 *
 * 강등은 격자 순서값을 키우는 방향이다(L1 개체 → L2 그룹 → L3 시간창). 여러 원천을 합치면
 * 공통 상위 수준(`commonProductLevel`)까지 느슨해지므로, 그보다 **강한(구체적인) 수준을
 * 선언하면** 존재하지 않는 식별력을 주장하는 것이다.
 *
 * 두 자리에서 본다.
 * - **매니페스트**: 모델의 `product_level` 대 상류 모델들의 선언 수준. 상류가 L3 인데 L1 을
 *   선언하는 식의 강등 위반을 잡는다.
 * - **봉투**: 여러 `sources` 를 승계한 집계 봉투의 `product` 대 원천 봉투들의 `product`.
 *   랏이 갈린 L1 원천 2건을 합치면 공통 수준이 L3 이므로 L1 선언은 위반이다.
 *
 * 원천 일부만 대상에 있어도 판정할 수 있다 — 원천이 적으면 계산 수준은 **더 강해지므로**,
 * 부분 정보로 찾은 위반은 전체 정보에서도 위반이다(오탐이 생기지 않는 방향이다).
 */
import type { ProductLevel, ProductRef } from '@alppuri/standards';
import { commonProductLevel, isProductLevel, PRODUCT_LEVEL_ORDER } from '@alppuri/standards';

import type { TargetDocument } from '../../documents.js';
import { envelopeViews, isRecord, joinPointer } from '../../documents.js';
import type { Finding } from '../../findings.js';
import { makeFinding } from '../../findings.js';
import type { ChainingGraph } from './graph.js';
import { findChainingNode, sitePointer, upstreamsOf } from './graph.js';

/** 선언 수준이 계산된 공통 수준보다 강한가(= 강등 규칙 위반). */
export const isStricterThan = (declared: ProductLevel, computed: ProductLevel): boolean =>
  PRODUCT_LEVEL_ORDER[declared] < PRODUCT_LEVEL_ORDER[computed];

const downgradeFinding = (
  path: string,
  pointer: string,
  declaredLevel: ProductLevel,
  computedLevel: ProductLevel,
  sources: readonly string[],
): Finding =>
  makeFinding('R05', 'fail', {
    path,
    pointer,
    detail: { kind: 'chaining-product-downgrade', declaredLevel, computedLevel, sources },
  });

/** 매니페스트 자리: 모델의 선언 수준 대 상류 모델들의 선언 수준. */
const manifestViolations = (graph: ChainingGraph): readonly Finding[] =>
  graph.nodes.flatMap((node) => {
    const declaredLevel = node.declaredLevel;
    if (declaredLevel === null) {
      return [];
    }
    const sources = upstreamsOf(graph, node.id);
    const refs = sources.flatMap<ProductRef>((source) => {
      const level = findChainingNode(graph, source)?.declaredLevel;
      return level === null || level === undefined ? [] : [{ level }];
    });
    if (refs.length === 0) {
      return [];
    }
    const computedLevel = commonProductLevel(refs);
    return isStricterThan(declaredLevel, computedLevel)
      ? node.declaredAt.map((site) =>
          downgradeFinding(
            site.path,
            sitePointer(site, 'product_level'),
            declaredLevel,
            computedLevel,
            sources,
          ),
        )
      : [];
  });

const productRef = (meta: Record<string, unknown>): ProductRef | undefined => {
  const product = meta.product;
  if (!isRecord(product) || typeof product.level !== 'string' || !isProductLevel(product.level)) {
    return undefined;
  }
  return typeof product.lot === 'string'
    ? { level: product.level, lot: product.lot }
    : { level: product.level };
};

/** 봉투 자리: 집계 봉투의 product 대 원천 봉투들의 product. */
const envelopeViolations = (documents: readonly TargetDocument[]): readonly Finding[] => {
  const envelopes = envelopeViews(documents);
  const byUnitId = new Map(
    envelopes.flatMap((envelope) =>
      typeof envelope.meta.unit_id === 'string' ? [[envelope.meta.unit_id, envelope] as const] : [],
    ),
  );

  return envelopes.flatMap((envelope) => {
    const declared = productRef(envelope.meta);
    const sources = Array.isArray(envelope.meta.sources)
      ? envelope.meta.sources.filter((source): source is string => typeof source === 'string')
      : [];
    if (declared === undefined || sources.length < 2) {
      return [];
    }
    const refs = sources.flatMap<ProductRef>((source) => {
      const found = byUnitId.get(source);
      const ref = found === undefined ? undefined : productRef(found.meta);
      return ref === undefined ? [] : [ref];
    });
    if (refs.length === 0) {
      return [];
    }
    const computedLevel = commonProductLevel(refs);
    return isStricterThan(declared.level, computedLevel)
      ? [
          downgradeFinding(
            envelope.path,
            joinPointer('/meta', 'product', 'level'),
            declared.level,
            computedLevel,
            sources,
          ),
        ]
      : [];
  });
};

/** R05 — product 강등 규칙. 선언 수준, 계산된 수준, 원천 목록을 함께 담는다. */
export const checkProductDowngrade = (
  graph: ChainingGraph,
  documents: readonly TargetDocument[],
): readonly Finding[] => [...manifestViolations(graph), ...envelopeViolations(documents)];
