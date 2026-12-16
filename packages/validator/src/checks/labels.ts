// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R03 — 허용 레이블 집합(9 의무 중 6번).
 *
 * 세 갈래를 본다.
 * - `undeclared`: 집합이 없거나 비었다.
 * - `malformed_label`: 규약 밖 레이블 값(빈 값, 공백, 소문자, 32자 초과).
 * - `label_out_of_declared_set`: 출력 레이블 필드의 카테고리가 선언 집합 밖이다.
 *
 * 마지막 갈래는 **레이블 필드 이름 목록을 데이터로 두고** 그 필드에만 적용한다. 출력의 모든
 * 카테고리 필드를 레이블로 취급하면(예: 접수 여부 true/false) 오탐이 된다.
 */
import type { ModelBody, TargetDocument } from '../documents.js';
import { ioLeafFields, joinPointer, modelBodies } from '../documents.js';
import type { Finding, LabelReason } from '../findings.js';
import { makeFinding } from '../findings.js';

/** 레이블 값 규약: 대문자로 시작하는 대문자, 숫자, 밑줄. */
export const LABEL_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/;

/** 출력에서 레이블을 담는 필드 이름. 이 목록 밖의 카테고리 필드는 레이블로 보지 않는다. */
export const LABEL_FIELD_NAMES: readonly string[] = ['verdict', 'label', 'class'];

const LABELS_KEY = 'allowed_labels';

const fail = (
  document: TargetDocument,
  pointer: string,
  reason: LabelReason,
  labels: readonly string[],
): Finding =>
  makeFinding('R03', 'fail', {
    path: document.path,
    pointer,
    detail: { kind: 'label', reason, labels },
  });

const declaredLabels = (model: ModelBody): readonly string[] | undefined => {
  const labels = model.body[LABELS_KEY];
  return Array.isArray(labels) ? labels.filter((label) => typeof label === 'string') : undefined;
};

const malformed = (
  document: TargetDocument,
  model: ModelBody,
  labels: readonly string[],
): readonly Finding[] => {
  const offenders = labels.filter((label) => !LABEL_PATTERN.test(label));
  return offenders.length === 0
    ? []
    : [
        fail(
          document,
          joinPointer(model.pointer, LABELS_KEY),
          'malformed_label',
          // 값 자체가 아니라 "규약을 어긴 레이블"이므로 담아도 된다 — 레이블은 공개 어휘다.
          offenders,
        ),
      ];
};

const outOfSet = (
  document: TargetDocument,
  model: ModelBody,
  labels: readonly string[],
): readonly Finding[] => {
  const allowed = new Set(labels);
  return ioLeafFields(model.body.output, joinPointer(model.pointer, 'output'))
    .filter((field) => LABEL_FIELD_NAMES.includes(field.name) && field.config.kind === 'cat')
    .flatMap((field) => {
      const categories = Array.isArray(field.config.categories) ? field.config.categories : [];
      const outsiders = categories.filter(
        (category): category is string => typeof category === 'string' && !allowed.has(category),
      );
      return outsiders.length === 0
        ? []
        : [fail(document, field.pointer, 'label_out_of_declared_set', outsiders)];
    });
};

/** 문서의 모델 본문마다 허용 레이블 집합을 판정한다. 모델 선언이 아니면 아무것도 내지 않는다. */
export const checkLabels = (document: TargetDocument): readonly Finding[] =>
  modelBodies(document).flatMap((model) => {
    const labels = declaredLabels(model);
    if (labels === undefined || labels.length === 0) {
      return [fail(document, joinPointer(model.pointer, LABELS_KEY), 'undeclared', [])];
    }
    return [...malformed(document, model, labels), ...outOfSet(document, model, labels)];
  });
