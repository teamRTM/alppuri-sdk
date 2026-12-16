// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R02 — 봉투 meta 결합 불변식. 규칙 카탈로그에서 **가장 강한 조건**이다.
 *
 * 스키마가 잡는 것(필드 존재)과 겹치는 부분이 있는 이유는 이 검사가 홀로 서기 때문이다 —
 * 서버 재검이 스키마 단계를 건너뛰고 이 함수만 불러도 같은 판정이 나와야 한다.
 *
 * 스키마가 잡을 수 없는 두 결합도 여기서 본다.
 * - L3(시간창) 봉투의 `timestamp` 가 자기 시간창 밖이면 식별이 성립하지 않는다.
 * - `unit_id` 가 자기 `sources` 에 들어 있으면 자기 자신을 원천으로 승계한 것이다.
 */
import type { TargetDocument } from '../documents.js';
import { isRecord, joinPointer, pointerValue } from '../documents.js';
import type { Finding, MetaInvariantReason } from '../findings.js';
import { makeFinding } from '../findings.js';
import { offsetEpochMs } from '../time.js';

/** meta 결합 불변식이 요구하는 필드 전부. 하나라도 비면 R02 다. */
export const META_INVARIANT_FIELDS = [
  'unit_id',
  'product',
  'recipe',
  'timestamp',
  'source',
  'stage',
  'processing',
  'sources',
  'lineage',
] as const;

const META_POINTER = '/meta';

const isFilled = (value: unknown): boolean => {
  if (value === undefined || value === null) {
    return false;
  }
  if (typeof value === 'string') {
    return value.length > 0;
  }
  return Array.isArray(value) ? true : !isRecord(value) || Object.keys(value).length > 0;
};

const fail = (
  document: TargetDocument,
  pointer: string,
  reason: MetaInvariantReason,
  field: string,
): Finding =>
  makeFinding('R02', 'fail', {
    path: document.path,
    pointer,
    detail: { kind: 'meta-invariant', reason, field },
  });

const missingFields = (
  document: TargetDocument,
  meta: Record<string, unknown>,
): readonly Finding[] =>
  META_INVARIANT_FIELDS.filter((field) => !isFilled(meta[field])).map((field) =>
    fail(document, joinPointer(META_POINTER, field), 'missing_field', field),
  );

/**
 * L3 봉투는 시각이 자기 시간창 안에 있어야 식별이 성립한다.
 *
 * 시각은 **offset 이 명시된 값만** 판정에 들인다. `Date.parse` 는 offset 없는
 * 문자열을 실행 환경 TZ 로 해석하므로, 형식을 먼저 막지 않으면 같은 문서가 서버 설정에 따라
 * 시간창 안이기도 밖이기도 하다. 형식을 못 지난 값은 **판정하지 않는다**(R01 스키마 검사가
 * 그 문서를 이미 실패시킨다 — 여기서 새 실패를 만들면 같은 결함이 두 번 보고된다).
 */
const windowViolations = (
  document: TargetDocument,
  meta: Record<string, unknown>,
): readonly Finding[] => {
  const product = meta.product;
  if (!isRecord(product) || product.level !== 'L3' || !isRecord(product.window)) {
    return [];
  }
  const moments = [meta.timestamp, product.window.from, product.window.to].map(offsetEpochMs);
  const [at, from, to] = moments;
  if (moments.some((moment) => moment === undefined) || at === undefined) {
    return [];
  }
  return at >= (from ?? 0) && at <= (to ?? 0)
    ? []
    : [
        fail(
          document,
          joinPointer(META_POINTER, 'timestamp'),
          'timestamp_outside_window',
          'timestamp',
        ),
      ];
};

/** 자기 자신을 원천으로 선언하면 계보가 스스로를 승계한다(순환의 봉투판). */
const selfSourceViolations = (
  document: TargetDocument,
  meta: Record<string, unknown>,
): readonly Finding[] => {
  const sources = meta.sources;
  if (!Array.isArray(sources) || typeof meta.unit_id !== 'string') {
    return [];
  }
  return sources.includes(meta.unit_id)
    ? [fail(document, joinPointer(META_POINTER, 'sources'), 'self_referencing_source', 'sources')]
    : [];
};

/** 봉투 문서의 meta 결합 불변식을 판정한다. 봉투가 아니면 아무것도 내지 않는다. */
export const checkMetaInvariant = (document: TargetDocument): readonly Finding[] => {
  if (document.kind !== 'envelope') {
    return [];
  }
  const meta = pointerValue(document.value, META_POINTER);
  if (!isRecord(meta)) {
    return [fail(document, META_POINTER, 'missing_field', 'meta')];
  }
  return [
    ...missingFields(document, meta),
    ...windowViolations(document, meta),
    ...selfSourceViolations(document, meta),
  ];
};
