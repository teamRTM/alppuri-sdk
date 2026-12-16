// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining 순환 검출 — DFS 로 back edge 를 찾아 **사이클 경로**를 낸다.
 *
 * 요건이 "순환이 있다/없다"가 아니라 "어느 노드들이 순환을 이루는가"라서 경로를 반환한다.
 * 자기 참조(길이 1 사이클)도 같은 경로로 나온다: `['x']`.
 *
 * 결정성: 노드 순회는 id 순, 인접 순회도 id 순이다. 찾은 경로는 **가장 작은 id 가 앞에 오도록
 * 회전**해 정규화하고 중복을 없앤 뒤 정렬한다. 같은 그래프는 항상 같은 배열을 낸다.
 *
 * ⚠ DFS **시작점**이 노드 순서에서 나오므로, 그 순서가 흔들리면 같은 그래프에서 보고되는 사이클
 * 집합 자체가 달라진다(예: `a→b→c→a` 와 `b→d→c` 가 겹칠 때 시작점에 따라 1개 또는 2개). 그래서
 * 이 파일의 모든 비교는 환경에 독립인 `compareStrings` 로만 한다.
 */
import type { Finding } from '../../findings.js';
import { compareStrings, makeFinding } from '../../findings.js';
import type { ChainingGraph } from './graph.js';
import { adjacency, sitesOf } from './graph.js';

/** 사이클을 이루는 노드 배열. 시작 노드를 끝에 반복하지 않는다. */
export type ChainingCycle = readonly string[];

type Visit = 'visiting' | 'done';

/**
 * 가장 작은 id 가 앞에 오도록 회전한다(같은 사이클을 한 형태로 모은다).
 * 초기값 없는 `reduce` 를 쓰는 이유: 빈 사이클은 이 함수에 오지 않으므로(back edge 대상이 항상
 * 경로 안에 있다) 도달하지 않는 기본값 분기를 만들지 않는다.
 */
const canonicalize = (cycle: ChainingCycle): ChainingCycle => {
  const smallest = cycle.reduce((best, node) => (node < best ? node : best));
  const pivot = cycle.indexOf(smallest);
  return [...cycle.slice(pivot), ...cycle.slice(0, pivot)];
};

/** 그래프의 순환을 찾는다. 강결합 성분마다 최소 1개의 사이클 경로를 낸다. */
export const findCycles = (graph: ChainingGraph): readonly ChainingCycle[] => {
  const neighbours = adjacency(graph);
  const state = new Map<string, Visit>();
  const found = new Map<string, ChainingCycle>();

  const visit = (node: string, path: readonly string[]): void => {
    state.set(node, 'visiting');
    for (const next of neighbours.get(node) ?? []) {
      const seen = state.get(next);
      if (seen === 'visiting') {
        const cycle = canonicalize(path.slice(path.indexOf(next)));
        found.set(cycle.join('>'), cycle);
      } else if (seen === undefined) {
        visit(next, [...path, next]);
      }
    }
    state.set(node, 'done');
  };

  for (const node of graph.nodes) {
    if (state.get(node.id) === undefined) {
      visit(node.id, [node.id]);
    }
  }

  return [...found.entries()]
    .sort(([left], [right]) => compareStrings(left, right))
    .map(([, cycle]) => cycle);
};

/**
 * R05 — 순환 참조. 사이클을 이루는 노드 배열을 `detail.cycle` 에 담는다.
 * 사이클의 각 노드가 선언된 자리마다 finding 을 낸다(어느 선언을 고쳐야 하는지 지목한다).
 */
export const checkCycles = (graph: ChainingGraph): readonly Finding[] =>
  findCycles(graph).flatMap((cycle) =>
    cycle.flatMap((node) =>
      sitesOf(graph, node).map((site) =>
        makeFinding('R05', 'fail', {
          path: site.path,
          pointer: site.pointer,
          detail: { kind: 'chaining-cycle', cycle },
        }),
      ),
    ),
  );
