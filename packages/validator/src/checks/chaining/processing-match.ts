// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining processing 대조 — 봉투 `meta.processing[]` 의 함수 식별자와 버전이 function 선언에 있는가.
 *
 * 식별자는 같고 **버전만 다른** 경우가 이 검사의 핵심이다. 그 경우 봉투는 존재하지 않는 함수
 * 버전으로 만들어졌다고 주장하는 것이고, 재현이 불가능해진다.
 *
 * function 선언이 대상에 하나도 없으면 판정하지 않는다 — 대조 상대가 없다.
 */
import type { TargetDocument } from '../../documents.js';
import { envelopeViews, idVersionEntries, isRecord, joinPointer } from '../../documents.js';
import type { Finding } from '../../findings.js';
import { makeFinding } from '../../findings.js';

/** function 식별자 → 선언된 버전 목록(정렬). */
export type FunctionCatalog = ReadonlyMap<string, readonly string[]>;

export const buildFunctionCatalog = (documents: readonly TargetDocument[]): FunctionCatalog => {
  const declared = new Map<string, Set<string>>();
  for (const document of documents) {
    if (document.kind !== 'function-declaration' || !isRecord(document.value)) {
      continue;
    }
    const { function_id: functionId, version } = document.value;
    if (typeof functionId !== 'string' || typeof version !== 'string') {
      continue;
    }
    const versions = declared.get(functionId) ?? new Set<string>();
    versions.add(version);
    declared.set(functionId, versions);
  }
  return new Map([...declared.entries()].map(([id, versions]) => [id, [...versions].sort()]));
};

/** R05 — processing 대조. 대조 실패한 식별자와 버전을 담는다. */
export const checkProcessingMatch = (documents: readonly TargetDocument[]): readonly Finding[] => {
  const catalog = buildFunctionCatalog(documents);
  if (catalog.size === 0) {
    return [];
  }
  return envelopeViews(documents).flatMap((envelope) =>
    idVersionEntries(envelope.meta.processing, 'function_id').flatMap((step) => {
      const declaredVersions = catalog.get(step.id);
      const reason =
        declaredVersions === undefined
          ? 'unknown_function'
          : declaredVersions.includes(step.version)
            ? undefined
            : 'version_mismatch';
      return reason === undefined
        ? []
        : [
            makeFinding('R05', 'fail', {
              path: envelope.path,
              pointer: joinPointer('/meta', 'processing', step.index),
              detail: {
                kind: 'chaining-processing-mismatch',
                functionId: step.id,
                version: step.version,
                reason,
                declaredVersions: declaredVersions ?? [],
              },
            }),
          ];
    }),
  );
};
