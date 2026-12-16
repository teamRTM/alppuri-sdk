// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `InflateRaw` 의 Node 구현 — pickle 검사가 PyTorch zip 저장물의 `data.pkl` 을 풀 때 쓴다.
 *
 * 출력 상한은 zlib 의 `maxOutputLength` 로 강제한다(선언된 크기를 믿지 않는다 — zip bomb).
 * 상한 초과는 zlib 이 `RangeError` 로 알리고, 그 밖의 실패는 깨진 스트림이다. 원 예외는 버린다.
 */
import { inflateRawSync } from 'node:zlib';

import type { InflateRaw } from '../checks/zip-entries.js';

export const nodeInflateRaw: InflateRaw = (payload, maxBytes) => {
  try {
    return { data: inflateRawSync(payload, { maxOutputLength: maxBytes }) };
  } catch (error: unknown) {
    return { failure: error instanceof RangeError ? 'too-large' : 'unparseable' };
  }
};
