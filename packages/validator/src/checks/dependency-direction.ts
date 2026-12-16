// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R07 부분 — 의존성 방향.
 *
 * R07 전체는 서버 판정이다(비공개 코드 혼입 판정에 허브 컨텍스트가 필요하다). 그중 **"공개물이
 * 비공개, 상용 코드를 import 하는가"** 한 갈래는 패키지 의존 그래프만 있으면 판정되므로 여기서
 * 순수 함수로 제공한다. 그래프 수집(워크스페이스 순회)은 서버와 CI 몫이고, 이 패키지는 자기
 * 자신에게도 이 함수를 적용해 스스로를 지킨다(`test/boundary.test.ts`).
 *
 * 반대 방향(비공개가 공개를 쓰는 것)은 정상이다 — 허브가 공개 검증기를 소비하는 것이 설계다.
 */
import type { Finding } from '../findings.js';
import { makeFinding, sortFindings } from '../findings.js';

/** 공개 예정물인가, 비공개, 상용물인가. */
export type PackageVisibility = 'public' | 'private';

export type PackageNode = {
  readonly name: string;
  readonly visibility: PackageVisibility;
  /** 이 패키지가 import 하는 패키지 이름. 그래프 밖 이름(외부 의존)은 무시된다. */
  readonly imports: readonly string[];
};

export type PackageGraph = readonly PackageNode[];

/**
 * 공개 패키지가 비공개 패키지를 import 하는 간선을 전부 낸다.
 * 그래프에 없는 import 이름은 외부 의존으로 보고 판정하지 않는다.
 */
export const checkDependencyDirection = (graph: PackageGraph): readonly Finding[] => {
  const visibility = new Map(graph.map((node) => [node.name, node.visibility]));
  return sortFindings(
    graph
      .filter((node) => node.visibility === 'public')
      .flatMap((node) =>
        node.imports
          .filter((target) => visibility.get(target) === 'private')
          .map((target) =>
            makeFinding('R07', 'fail', {
              detail: { kind: 'dependency-direction', from: node.name, to: target },
            }),
          ),
      ),
  );
};
