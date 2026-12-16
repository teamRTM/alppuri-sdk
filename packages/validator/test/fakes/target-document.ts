// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검사기 1개만 떼어 부를 때 쓰는 `TargetDocument` 조립기(테스트 전용).
 * 분류를 우회하지 않는다 — 종류는 실제 `classifyDocument` 가 정한다.
 */
import type { TargetDocument } from '../../src/documents.js';
import { classifyDocument, DOCUMENT_SCHEMA_IDS } from '../../src/documents.js';

export const asDocument = (value: unknown, path = 'x.json'): TargetDocument => {
  const kind = classifyDocument(value);
  return { path, kind, value, schemaId: DOCUMENT_SCHEMA_IDS[kind] };
};
