// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R09 — 개인정보 검출 배선.
 *
 * 순회는 `text-scan.ts` 의 엔진이 하고, 패턴 집합과 좁힘 규율(성씨 사전, 일반 명사 stoplist,
 * 주민등록번호 체크섬)은 `../scan-patterns.ts` 가 정본이다. 이 파일이 하는 일은 규칙 id 와
 * 패턴 집합을 묶는 것 하나뿐이다.
 */
import { PII_PATTERNS } from '../scan-patterns.js';

import { patternCheck } from './text-scan.js';

/** 대상 전체에서 개인정보를 찾는다. 검출된 값은 결과에 담기지 않는다. */
export const checkPii = patternCheck('R09', PII_PATTERNS);
