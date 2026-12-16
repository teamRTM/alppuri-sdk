// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 번들 생성기 CLI. 진입점만 담고 렌더링은 `src/standard-gen.ts` 의 순수 함수에 있다
 * (drift 테스트가 그 함수를 직접 부른다). 정본에 없는 옛 생성물은 지운다.
 *
 * 실행: `pnpm --filter @alppuri/standards gen:standard` (build 가 먼저 부른다)
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderBundlesModule, renderDocsModule } from '../src/standard-gen.js';

import {
  expectedGeneratedFiles,
  GENERATED_ROOT,
  listGeneratedFiles,
  readStandardBundles,
  readStandardDocs,
} from './standard-sources.js';

writeFileSync(
  new URL('../src/standard-bundles.generated.ts', import.meta.url),
  renderBundlesModule(readStandardBundles()),
  'utf8',
);
writeFileSync(
  new URL('../src/standard-docs.generated.ts', import.meta.url),
  renderDocsModule(readStandardDocs()),
  'utf8',
);

const expected = expectedGeneratedFiles();

for (const stale of listGeneratedFiles().filter((path) => !expected.has(path))) {
  rmSync(new URL(stale, GENERATED_ROOT));
}
for (const [path, content] of expected) {
  const target = fileURLToPath(new URL(path, GENERATED_ROOT));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}
