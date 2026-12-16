// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R04 — 9 의무 인터페이스 시그니처 대조와 동결 후 호환 파괴 검출.
 *
 * 9 의무 중 **시그니처가 규격에 고정된 3건**만 여기서 대조한다. 나머지는 다른 축에서 이미
 * 판정되므로 규칙을 이중 귀속시키지 않는다(가장 구체적인 규칙 1건).
 *
 * | 의무 | 어디서 판정하나 |
 * | --- | --- |
 * | 1 retrain(model_id, data, mode) | 이 모듈 |
 * | 2 infer(model_id, input) | 이 모듈 |
 * | 3 evaluate(model_id, model, dataset) | 이 모듈 |
 * | 4 Validation 구현 / 5 Preprocessing 구현 | function 선언의 `kind` (스키마 enum) |
 * | 6 허용 레이블 명시 | R03 |
 * | 7 재학습 데이터 정책 | 모델 본문 required (스키마) |
 * | 8 재학습 이벤트 수신 / 9 재학습 데이터 전송 | v0.1 에 시그니처가 고정되지 않았다 — 고정되면 아래 표에 줄을 추가한다 |
 *
 * 동결(major ≥ 1) 이후에는 **인자를 더하는 것도 호환 파괴**다. io-schema 필드에 optional 표시가
 * 없어서 선언된 필드는 전부 호출자가 채워야 하는 인자이기 때문이다. 그래서 동결본은 필드 집합이
 * 규격과 정확히 같아야 한다.
 */
import type { TargetDocument } from '../documents.js';
import { ioFieldNames, isRecord } from '../documents.js';
import type { Finding, SignatureReason } from '../findings.js';
import { makeFinding } from '../findings.js';

export type MandatorySignature = {
  /** 9 의무 중 몇 번인가(표준 조사 문서 3.4절 나열 순서). */
  readonly ordinal: number;
  readonly functionId: string;
  /** 입력 io-schema 가 담아야 하는 인자 이름(선언 순서). */
  readonly requiredInputFields: readonly string[];
};

export const MANDATORY_SIGNATURES: readonly MandatorySignature[] = [
  { ordinal: 1, functionId: 'retrain', requiredInputFields: ['model_id', 'data', 'mode'] },
  { ordinal: 2, functionId: 'infer', requiredInputFields: ['model_id', 'input'] },
  { ordinal: 3, functionId: 'evaluate', requiredInputFields: ['model_id', 'model', 'dataset'] },
];

/** 의무 인터페이스 전체 수. 시그니처가 고정된 건수와 다르다(위 표 참조). */
export const MANDATORY_INTERFACE_COUNT = 9;

/** 시그니처가 고정된 의무 인터페이스인지. */
export const findMandatorySignature = (functionId: string): MandatorySignature | undefined =>
  MANDATORY_SIGNATURES.find((signature) => signature.functionId === functionId);

/** semver major. 1 이상이면 동결본이다. */
const majorVersion = (version: unknown): number => {
  if (typeof version !== 'string') {
    return 0;
  }
  const [major] = version.split('.');
  const parsed = Number(major);
  return Number.isInteger(parsed) ? parsed : 0;
};

const fail = (
  document: TargetDocument,
  signature: MandatorySignature,
  reason: SignatureReason,
  declaredFields: readonly string[],
): Finding =>
  makeFinding('R04', 'fail', {
    path: document.path,
    pointer: '/input',
    detail: {
      kind: 'signature',
      functionId: signature.functionId,
      reason,
      expectedFields: signature.requiredInputFields,
      declaredFields,
    },
  });

/**
 * function 선언의 시그니처를 대조한다. 의무 인터페이스 이름이 아니면 아무것도 내지 않는다
 * (자유 함수는 이름과 인자를 스스로 정한다).
 */
export const checkMandatoryInterfaces = (document: TargetDocument): readonly Finding[] => {
  if (document.kind !== 'function-declaration' || !isRecord(document.value)) {
    return [];
  }
  const functionId = document.value.function_id;
  const signature = typeof functionId === 'string' ? findMandatorySignature(functionId) : undefined;
  if (signature === undefined) {
    return [];
  }
  const declaredFields = ioFieldNames(document.value.input);
  const missing = signature.requiredInputFields.filter((field) => !declaredFields.includes(field));
  if (missing.length > 0) {
    return [fail(document, signature, 'missing_field', declaredFields)];
  }
  const frozen = majorVersion(document.value.version) >= 1;
  const extra = declaredFields.filter((field) => !signature.requiredInputFields.includes(field));
  return frozen && extra.length > 0
    ? [fail(document, signature, 'frozen_incompatible_change', declaredFields)]
    : [];
};
