// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining lineage 승계 — 재진입 결과가 원천 meta 를 승계하고 lineage 를 **덧붙였는가**.
 *
 * 재진입(모델 출력이 다시 입력이 되는 경로)의 결과 봉투는 원천 봉투의 판정 맥락을 그대로 이어야
 * 한다. 두 갈래를 본다.
 * - **원천 meta 필드 누락**: 승계 대상 필드가 없거나 값이 달라졌다.
 * - **lineage 덮어쓰기**: 원천 lineage 항목이 결과 lineage 에서 사라졌다(잘렸다).
 *
 * 원천은 `meta.sources[]` 의 `unit_id` 로 찾는다. 대상에 없는 원천은 대조 상대가 없어 넘긴다.
 *
 * ⚠ 여기서 보는 `lineage` 는 **판정 계보**다. model tree(`base_model` 파생 족보)와 섞지 않는다.
 */
import type { EnvelopeView, TargetDocument } from '../../documents.js';
import { envelopeViews, idVersionEntries } from '../../documents.js';
import type { Finding } from '../../findings.js';
import { makeFinding } from '../../findings.js';

/** 재진입 결과가 원천에서 그대로 승계해야 하는 meta 필드. */
export const INHERITED_META_FIELDS: readonly string[] = ['recipe', 'stage'];

const lineageKeys = (meta: Record<string, unknown>): readonly string[] =>
  idVersionEntries(meta.lineage, 'model_id').map((entry) => `${entry.id}@${entry.version}`);

const notInherited = (result: EnvelopeView, source: EnvelopeView): readonly string[] =>
  INHERITED_META_FIELDS.filter((field) => result.meta[field] !== source.meta[field]);

const dropped = (result: EnvelopeView, source: EnvelopeView): readonly string[] => {
  const kept = new Set(lineageKeys(result.meta));
  return lineageKeys(source.meta).filter((key) => !kept.has(key));
};

/** R05 — lineage 승계. 누락된 meta 필드와 잘린 lineage 항목을 담는다. */
export const checkLineageInheritance = (
  documents: readonly TargetDocument[],
): readonly Finding[] => {
  const envelopes = envelopeViews(documents);
  const byUnitId = new Map(
    envelopes.flatMap((envelope) =>
      typeof envelope.meta.unit_id === 'string' ? [[envelope.meta.unit_id, envelope] as const] : [],
    ),
  );

  return envelopes.flatMap((result) => {
    const sources = Array.isArray(result.meta.sources)
      ? result.meta.sources.filter((source): source is string => typeof source === 'string')
      : [];
    return [...sources].sort().flatMap((unitId) => {
      const source = byUnitId.get(unitId);
      if (source === undefined || source === result) {
        return [];
      }
      const missingMetaFields = notInherited(result, source);
      const droppedLineage = dropped(result, source);
      return missingMetaFields.length === 0 && droppedLineage.length === 0
        ? []
        : [
            makeFinding('R05', 'fail', {
              path: result.path,
              pointer: '/meta',
              detail: {
                kind: 'chaining-lineage',
                sourceUnitId: unitId,
                missingMetaFields,
                droppedLineage,
              },
            }),
          ];
    });
  });
};
