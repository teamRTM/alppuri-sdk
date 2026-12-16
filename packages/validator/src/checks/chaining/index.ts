// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R05 — chaining 계약 5규칙 조합.
 *
 * 그래프는 **한 번만** 구성해 5검사가 공유한다(같은 매니페스트를 다섯 번 훑지 않는다).
 * 5규칙: 순환 참조 / 미선언 경로 / product 강등 / processing 대조 / lineage 승계.
 *
 * 알뿌리 고유 검사의 전부가 여기 있다 — 기성 도구가 커버하지 않는 유일한 영역이라 직접 만든다.
 */
import type { TargetDocument } from '../../documents.js';
import type { Finding } from '../../findings.js';
import { checkCycles } from './cycle.js';
import { checkDeclaredPaths } from './declared-path.js';
import { buildChainingGraph } from './graph.js';
import { checkLineageInheritance } from './lineage.js';
import { checkProcessingMatch } from './processing-match.js';
import { checkProductDowngrade } from './product-downgrade.js';

export type { ChainingCycle } from './cycle.js';
export { checkCycles, findCycles } from './cycle.js';
export { checkDeclaredPaths, lineagePairs } from './declared-path.js';
export type { ChainingEdge, ChainingGraph, ChainingNode, DeclarationSite } from './graph.js';
export {
  adjacency,
  buildChainingGraph,
  findChainingNode,
  REPO_NODE_PREFIX,
  sitesOf,
  upstreamsOf,
} from './graph.js';
export { checkLineageInheritance, INHERITED_META_FIELDS } from './lineage.js';
export type { FunctionCatalog } from './processing-match.js';
export { buildFunctionCatalog, checkProcessingMatch } from './processing-match.js';
export { checkProductDowngrade, isStricterThan } from './product-downgrade.js';

/** chaining 5규칙을 한 번에 판정한다. 그래프 구성은 1회다. */
export const checkChaining = (documents: readonly TargetDocument[]): readonly Finding[] => {
  const graph = buildChainingGraph(documents);
  return [
    ...checkCycles(graph),
    ...checkDeclaredPaths(graph, documents),
    ...checkProductDowngrade(graph, documents),
    ...checkProcessingMatch(documents),
    ...checkLineageInheritance(documents),
  ];
};
