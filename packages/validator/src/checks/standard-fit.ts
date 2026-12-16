// SPDX-License-Identifier: AGPL-3.0-only
/**
 * M03 — 표준 적합. 선언 문법 v1 의 `domain` 을 **선언한 표준 버전**의 kind 프로필과 코드 목록으로 본다
 * (설계 manifest-standard-v1 4.4절). 판정은 (파일, 선언 버전, 그 버전 번들)의 순수 함수다.
 *
 * - 대상은 M01 을 통과한 v1 선언 하나뿐이다. 문법 위반, 모르는 표준 버전은 M01 이 이미 말한다.
 * - 보는 것: 목록 밖 값, 개수 미달과 초과, 필수 누락, 정수 범위, 자리의 모양(`wrong-type`), 폐기 값.
 * - 등급은 여기서 정하지 않는다. detail 의 status 와 사유로 `makeFinding` 이 정한다(draft 는 info,
 *   published 는 reject, 폐기 값은 warn).
 * - 목록 밖 값에는 비슷한 목록 값을 추천한다(`suggestCodeListValue`).
 */
import type { StandardBundle, StandardCodeList, StandardProfileField } from '@alppuri/standards';
import {
  declaredManifestVersion,
  findCodeList,
  profileOf,
  resolveStandardBundle,
  STANDARD_BUNDLES,
} from '@alppuri/standards';

import type { TargetDocument } from '../documents.js';
import { escapePointerSegment, isRecord } from '../documents.js';
import type { Finding, StandardFitDetail, StandardFitReason } from '../findings.js';
import { makeFinding } from '../findings.js';
import { validManifestV0 } from './manifest-v0.js';

/** 접두 일치 추천을 허용하는 최소 길이. 너무 짧은 입력은 아무 값에나 걸린다. */
const PREFIX_SUGGEST_MIN_LENGTH = 4;

const normalizeKey = (value: string): string => value.toLowerCase().replace(/[_\s]+/g, '-');

/**
 * 비슷한 목록 값. 정규화 키(소문자, `_` 와 공백을 `-` 로)가 같은 값, 없으면 정규화 키가 접두로 한 값에만
 * 맞는 값이다. 둘 이상에 맞으면 추천하지 않는다(모호하다).
 */
export const suggestCodeListValue = (value: string, ids: readonly string[]): string | undefined => {
  const key = normalizeKey(value);
  if (key.length === 0) {
    return undefined;
  }
  const exact = ids.find((id) => normalizeKey(id) === key);
  if (exact !== undefined || key.length < PREFIX_SUGGEST_MIN_LENGTH) {
    return exact;
  }
  const prefixed = ids.filter((id) => normalizeKey(id).startsWith(key));
  return prefixed.length === 1 ? prefixed[0] : undefined;
};

type FieldContext = {
  readonly path: string;
  readonly bundle: StandardBundle;
  readonly field: StandardProfileField;
  readonly pointer: string;
};

type Issue = Partial<Omit<StandardFitDetail, 'kind' | 'reason'>> & {
  readonly reason: StandardFitReason;
  readonly pointer?: string;
};

const toFinding = (context: FieldContext, issue: Issue): Finding => {
  const { reason, pointer, ...rest } = issue;
  return makeFinding('M03', 'fail', {
    path: context.path,
    pointer: pointer ?? context.pointer,
    detail: {
      kind: 'standard-fit',
      reason,
      standardVersion: context.bundle.version,
      standardStatus: context.bundle.status,
      codelist: context.field.codelist ?? null,
      value: null,
      suggestion: null,
      min: context.field.min ?? null,
      max: context.field.max ?? null,
      actual: null,
      ...rest,
    },
  });
};

const countIssues = (field: StandardProfileField, count: number): readonly Issue[] => {
  if (field.min !== undefined && count < field.min) {
    return [{ reason: 'count-below-min', actual: count }];
  }
  return field.max !== undefined && count > field.max
    ? [{ reason: 'count-above-max', actual: count }]
    : [];
};

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const valueIssue = (
  list: StandardCodeList | undefined,
  value: string,
  pointer: string,
): readonly Issue[] => {
  const ids = list?.values.map((entry) => entry.id) ?? [];
  const entry = list?.values.find((candidate) => candidate.id === value);
  if (entry === undefined) {
    const suggestion = suggestCodeListValue(value, ids) ?? null;
    return [{ reason: 'value-not-in-codelist', pointer, value, suggestion }];
  }
  return entry.deprecated === undefined
    ? []
    : [
        {
          reason: 'deprecated-value',
          pointer,
          value,
          suggestion: entry.deprecated.replacedBy ?? null,
        },
      ];
};

const codelistIssues = (context: FieldContext, value: unknown): readonly Issue[] => {
  const list = findCodeList(context.bundle, context.field.codelist ?? '');
  if (typeof value === 'string') {
    return [...countIssues(context.field, 1), ...valueIssue(list, value, context.pointer)];
  }
  if (!isStringArray(value)) {
    return [{ reason: 'wrong-type' }];
  }
  return [
    ...countIssues(context.field, value.length),
    ...value.flatMap((item, index) => valueIssue(list, item, `${context.pointer}/${index}`)),
  ];
};

const integerIssues = (field: StandardProfileField, value: unknown): readonly Issue[] => {
  if (!Number.isInteger(value)) {
    return [{ reason: 'wrong-type' }];
  }
  const outside =
    (field.min !== undefined && (value as number) < field.min) ||
    (field.max !== undefined && (value as number) > field.max);
  return outside ? [{ reason: 'integer-out-of-range', actual: value as number }] : [];
};

const fieldIssues = (context: FieldContext, value: unknown): readonly Issue[] => {
  if (value === undefined) {
    return context.field.required ? [{ reason: 'required-missing' }] : [];
  }
  switch (context.field.type) {
    case 'reserved':
      return [];
    case 'integer':
      return integerIssues(context.field, value);
    case 'string-set':
      return isStringArray(value)
        ? countIssues(context.field, value.length)
        : [{ reason: 'wrong-type' }];
    case 'codelist':
      return codelistIssues(context, value);
  }
};

/** 점 경로(`domain.sensors.types`)의 값. 중간이 객체가 아니면 없는 것으로 본다. */
const valueAt = (root: unknown, segments: readonly string[]): unknown =>
  segments.reduce<unknown>(
    (current, segment) =>
      isRecord(current) && Object.hasOwn(current, segment) ? current[segment] : undefined,
    root,
  );

const documentFindings = (
  document: TargetDocument,
  bundles: readonly StandardBundle[],
): readonly Finding[] => {
  const value = document.value as Readonly<Record<string, unknown>>;
  const bundle = resolveStandardBundle(String(value.standard), bundles);
  const profile = bundle === undefined ? undefined : profileOf(bundle, String(value.kind));
  if (bundle === undefined || profile === undefined) {
    return [];
  }
  return profile.fields.flatMap((field) => {
    const segments = field.path.split('.');
    const context: FieldContext = {
      path: document.path,
      bundle,
      field,
      pointer: `/${segments.map(escapePointerSegment).join('/')}`,
    };
    return fieldIssues(context, valueAt(value, segments)).map((issue) => toFinding(context, issue));
  });
};

/** M03 판정. M01 을 통과한 v1 선언이 없으면 빈 배열이다(pass 는 실행기가 붙인다). */
export const checkStandardFit = (
  documents: readonly TargetDocument[],
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): readonly Finding[] => {
  const document = validManifestV0(documents);
  return document !== undefined && declaredManifestVersion(document.value) === '1'
    ? documentFindings(document, bundles)
    : [];
};
