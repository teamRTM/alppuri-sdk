// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 표준 판 재번호 — 알뿌리 표준의 첫 판은 `0.1` 이고 옛 번호 `0.9` 는 어디에도 실리지 않는다.
 * 선언 `standard: "0.1"` 은 그 계열의 최신 patch(`0.1.0`)로 풀리고, 옛 번호 `"0.9"` 를 적은 선언은
 * 검증기가 모르는 표준 버전이라 M01(`/standard`, unknown-standard-version)로 거부된다.
 *
 * 이 파일은 옛 번호를 일부러 담는 유일한 검사다(전수 검사 `standard-version-references.test.ts` 의 허용 목록).
 */
import { resolveStandardBundle, STANDARD_BUNDLES, STANDARD_DOCS } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { collectFindings } from '../src/run.js';
import { recordedStandardVersionOf } from '../src/standard-version.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const RETIRED = '0.9';
const CURRENT = '0.1';

/** 표준 문서의 model 예제 원문(선언 한 장). 표준 판만 바꿔 쓴다. */
const modelExample = ((): string => {
  const docs = STANDARD_DOCS.find((entry) => entry.version === `${CURRENT}.0`);
  const source = docs?.examples.find((example) => example.kind === 'model')?.source;
  if (source === undefined) throw new Error('0.1 model 예제가 없다');
  return source;
})();

const declaring = (series: string): string =>
  modelExample.replace(/^standard: ".*"$/mu, `standard: "${series}"`);

const m01Of = (manifest: string) =>
  collectFindings({ files: memoryFileSource({ 'manifest.yaml': manifest }) })
    .filter((finding) => finding.ruleId === 'M01' && finding.status === 'fail')
    .map((finding) => [finding.pointer, finding.detail]);

describe('표준 판 재번호 — 0.1 은 풀리고 옛 번호 0.9 는 거부된다', () => {
  it('실린 번들의 표준 판은 0.1.0(draft)이고 옛 번호 0.9 계열 번들은 없다', () => {
    expect(resolveStandardBundle(CURRENT)).toMatchObject({ version: '0.1.0', status: 'draft' });
    expect(resolveStandardBundle(RETIRED)).toBeUndefined();
    expect(STANDARD_BUNDLES.map((bundle) => bundle.series)).not.toContain(RETIRED);
  });

  it('standard: "0.1" 선언은 계열 최신 patch 0.1.0 으로 기록되고 M01 이 없다', () => {
    const manifest = declaring(CURRENT);

    expect(manifest).toContain('standard: "0.1"');
    expect(recordedStandardVersionOf(memoryFileSource({ 'manifest.yaml': manifest }))).toBe(
      '0.1.0',
    );
    expect(m01Of(manifest)).toEqual([]);
  });

  it('standard: "0.9" 선언은 모르는 표준 버전으로 M01 거부되고 기록 값은 unknown 이다', () => {
    const manifest = declaring(RETIRED);

    expect(manifest).toContain('standard: "0.9"');
    expect(m01Of(manifest)).toEqual([['/standard', { kind: 'unknown-standard-version' }]]);
    expect(recordedStandardVersionOf(memoryFileSource({ 'manifest.yaml': manifest }))).toBe(
      'unknown',
    );
  });
});
