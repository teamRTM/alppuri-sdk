// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining 미선언 경로 — 봉투 `lineage` 가 매니페스트에 없는 경로를 밟았는가.
 *
 * 봉투 `lineage` 는 순서 있는 판정 계보다. 이웃한 두 항목 `(lineage[i], lineage[i+1])` 은
 * "앞 모델의 출력을 뒤 모델이 받았다"는 뜻이므로 매니페스트가 그 간선을 선언했어야 한다.
 *
 * **선언이 없는 대상에서는 판정하지 않는다.** 매니페스트가 하나도 없으면 "선언되지 않았다"고
 * 말할 근거 자체가 없다(그 경우는 R01, R12 가 잡는다). 이 경계를 넓히면 봉투 하나만 올린
 * 업로드에 없는 위반이 생긴다.
 */
import type { TargetDocument } from '../../documents.js';
import { envelopeViews, idVersionEntries, joinPointer } from '../../documents.js';
import type { Finding } from '../../findings.js';
import { makeFinding } from '../../findings.js';
import type { ChainingGraph } from './graph.js';

/** 봉투 lineage 에서 이웃 쌍을 만든다. 항목이 1개면 쌍이 없다. */
export const lineagePairs = (
  lineage: unknown,
): readonly { readonly from: string; readonly to: string; readonly index: number }[] => {
  const entries = idVersionEntries(lineage, 'model_id');
  return entries.flatMap((entry, position) => {
    const previous = entries[position - 1];
    return previous === undefined ? [] : [{ from: previous.id, to: entry.id, index: entry.index }];
  });
};

/** R05 — 미선언 chaining 경로. `detail` 에 (from, to) 쌍을 담는다. */
export const checkDeclaredPaths = (
  graph: ChainingGraph,
  documents: readonly TargetDocument[],
): readonly Finding[] => {
  if (!graph.hasDeclarations) {
    return [];
  }
  const declared = new Set(graph.edges.map((edge) => `${edge.from}>${edge.to}`));
  return envelopeViews(documents).flatMap((envelope) =>
    lineagePairs(envelope.meta.lineage)
      .filter((pair) => !declared.has(`${pair.from}>${pair.to}`))
      .map((pair) =>
        makeFinding('R05', 'fail', {
          path: envelope.path,
          pointer: joinPointer('/meta', 'lineage', pair.index),
          detail: { kind: 'chaining-undeclared-path', from: pair.from, to: pair.to },
        }),
      ),
  );
};
