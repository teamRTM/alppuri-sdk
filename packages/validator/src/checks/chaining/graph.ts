// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining 그래프 — 5검사가 공유하는 단 하나의 구성물.
 *
 * 간선은 `models[].input_from` 에서만 나온다(`kind: 'model'` 은 같은 모듈 안, `kind: 'repo'` 는
 * 다른 repo, `kind: 'target'` 은 공정 target 이라 간선이 없다). 방향은 **상류 → 하류**다:
 * 모델 M 이 `input_from: {kind:'model', model_id:'N'}` 을 선언하면 N → M 이다.
 *
 * 노드는 모델 1개당 1개지만 **선언 위치는 여럿일 수 있다**(모델 매니페스트와 모듈 매니페스트가
 * 같은 모델을 담는다). 그래서 `declaredAt` 이 배열이고, 리포트는 위반한 선언 위치를 모두 지목한다.
 *
 * ⚠ 봉투 `lineage`(판정 계보)만 본다. model tree(`base_model` 파생 족보)는 다른 축이고 이
 * 패키지가 보지 않는다.
 */
import type { ProductLevel } from '@alppuri/standards';
import { isProductLevel } from '@alppuri/standards';

import type { TargetDocument } from '../../documents.js';
import { isRecord, joinPointer, modelBodies } from '../../documents.js';
import { compareStrings } from '../../findings.js';

/** 선언이 놓인 자리. finding 의 (path, pointer) 가 여기서 온다. */
export type DeclarationSite = {
  readonly path: string;
  readonly pointer: string;
};

/** 다른 repo 참조 노드의 id 접두사. 모델 식별자 형식에 `:` 가 없어 충돌하지 않는다. */
export const REPO_NODE_PREFIX = 'repo:';

export type ChainingNode = {
  readonly id: string;
  /** 선언된 생산품 식별 수준. 매니페스트에 선언이 없으면(외부 참조 노드) `null`. */
  readonly declaredLevel: ProductLevel | null;
  /** 이 노드를 선언한 자리 목록(경로, pointer 순 정렬). */
  readonly declaredAt: readonly DeclarationSite[];
};

export type ChainingEdge = {
  /** 상류(출력을 내는 쪽). */
  readonly from: string;
  /** 하류(입력으로 받는 쪽). */
  readonly to: string;
  /** 이 간선을 선언한 자리. */
  readonly site: DeclarationSite;
};

export type ChainingGraph = {
  readonly nodes: readonly ChainingNode[];
  readonly edges: readonly ChainingEdge[];
  /** 매니페스트가 대상에 하나라도 있었는가. 없으면 "선언되지 않았다"고 말할 근거가 없다. */
  readonly hasDeclarations: boolean;
};

type Draft = {
  readonly id: string;
  level: ProductLevel | null;
  readonly sites: DeclarationSite[];
};

const compareSites = (left: DeclarationSite, right: DeclarationSite): number =>
  compareStrings(left.path, right.path) || compareStrings(left.pointer, right.pointer);

const upstreamId = (inputFrom: unknown): string | undefined => {
  if (!isRecord(inputFrom)) {
    return undefined;
  }
  if (inputFrom.kind === 'model' && typeof inputFrom.model_id === 'string') {
    return inputFrom.model_id;
  }
  return inputFrom.kind === 'repo' && typeof inputFrom.repo === 'string'
    ? `${REPO_NODE_PREFIX}${inputFrom.repo}`
    : undefined;
};

const declaredLevelOf = (body: Record<string, unknown>): ProductLevel | null => {
  const level = body.product_level;
  return typeof level === 'string' && isProductLevel(level) ? level : null;
};

const touch = (drafts: Map<string, Draft>, id: string): Draft => {
  const existing = drafts.get(id);
  if (existing !== undefined) {
    return existing;
  }
  const created: Draft = { id, level: null, sites: [] };
  drafts.set(id, created);
  return created;
};

const MANIFEST_KINDS: readonly TargetDocument['kind'][] = ['model-manifest', 'module-manifest'];

/**
 * 매니페스트 문서들로 그래프를 만든다. 결과는 노드 id 순, 간선 (from, to, path, pointer) 순으로
 * 정렬되어 있다 — Map 순회 결과를 그대로 내보내지 않는 것이 결정성 계약이다.
 */
export const buildChainingGraph = (documents: readonly TargetDocument[]): ChainingGraph => {
  const drafts = new Map<string, Draft>();
  const edges: ChainingEdge[] = [];
  const manifests = documents.filter((document) => MANIFEST_KINDS.includes(document.kind));

  for (const document of manifests) {
    for (const model of modelBodies(document)) {
      const modelId = model.body.model_id;
      if (typeof modelId !== 'string') {
        continue;
      }
      const site = { path: document.path, pointer: model.pointer };
      const node = touch(drafts, modelId);
      node.level = declaredLevelOf(model.body) ?? node.level;
      node.sites.push(site);
      const from = upstreamId(model.body.input_from);
      if (from !== undefined) {
        touch(drafts, from);
        edges.push({ from, to: modelId, site });
      }
    }
  }

  return {
    hasDeclarations: manifests.length > 0,
    nodes: [...drafts.values()]
      .map((draft) => ({
        id: draft.id,
        declaredLevel: draft.level,
        declaredAt: [...draft.sites].sort(compareSites),
      }))
      .sort((left, right) => compareStrings(left.id, right.id)),
    edges: [...edges].sort(
      (left, right) =>
        compareStrings(left.from, right.from) ||
        compareStrings(left.to, right.to) ||
        compareSites(left.site, right.site),
    ),
  };
};

/** 하류 → 상류 조회. 집계형 입력의 원천 목록이 이것이다(정렬됨, 중복 제거). */
export const upstreamsOf = (graph: ChainingGraph, id: string): readonly string[] =>
  [...new Set(graph.edges.filter((edge) => edge.to === id).map((edge) => edge.from))].sort();

/** 인접 목록(상류 → 하류들). 값도 정렬해 순회 순서를 고정한다. */
export const adjacency = (graph: ChainingGraph): ReadonlyMap<string, readonly string[]> =>
  new Map(
    graph.nodes.map((node) => [
      node.id,
      [
        ...new Set(graph.edges.filter((edge) => edge.from === node.id).map((edge) => edge.to)),
      ].sort(),
    ]),
  );

/** 노드를 id 로 찾는다. */
export const findChainingNode = (graph: ChainingGraph, id: string): ChainingNode | undefined =>
  graph.nodes.find((node) => node.id === id);

/** 노드를 선언한 자리 목록. 없으면 대상 전체를 가리키는 한 자리를 준다. */
export const sitesOf = (graph: ChainingGraph, id: string): readonly DeclarationSite[] => {
  const node = findChainingNode(graph, id);
  return node === undefined || node.declaredAt.length === 0
    ? [{ path: '', pointer: '' }]
    : node.declaredAt;
};

/** 선언 자리에서 필드 하나를 가리키는 pointer. */
export const sitePointer = (site: DeclarationSite, field: string): string =>
  joinPointer(site.pointer, field);
