// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R06 — 시크릿 검출 배선.
 *
 * 순회는 `text-scan.ts` 의 엔진이 하고, 패턴 집합은 `../scan-patterns.ts` 가 정본이다
 * (노출 규약도 같은 정본을 읽어야 해서 검사기 밖에 둔다). 이 파일이 하는 일은 규칙 id 와
 * 패턴 집합을 묶는 것 하나뿐이다.
 */
import { SECRET_PATTERNS } from '../scan-patterns.js';

import { patternCheck } from './text-scan.js';

/** 대상 전체에서 시크릿을 찾는다. 검출된 값은 결과에 담기지 않는다. */
export const checkSecrets = patternCheck('R06', SECRET_PATTERNS);
