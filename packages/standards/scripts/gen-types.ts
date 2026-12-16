// SPDX-License-Identifier: Apache-2.0
/**
 * 타입 생성기 CLI. 진입점만 담고 로직은 `src/type-gen.ts` 의 순수 함수에 있다
 * (drift 테스트가 그 순수 함수를 직접 부른다).
 *
 * 실행: `pnpm --filter @alppuri/standards gen:types`
 */
import { writeFileSync } from 'node:fs';

import { generateTypesFromRegistry } from '../src/type-gen.js';

writeFileSync(new URL('../src/types.ts', import.meta.url), generateTypesFromRegistry(), 'utf8');
