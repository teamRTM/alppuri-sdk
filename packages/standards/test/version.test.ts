// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import { resolveStandardBundle } from '../src/standard-bundle.js';
import {
  RECORDED_STANDARD_NONE,
  RECORDED_STANDARD_UNKNOWN,
  recordedStandardVersion,
} from '../src/version.js';

describe('판정 기록용 표준 버전', () => {
  it('v1 선언은 선언 표기를 해석한 실제 버전(최신 patch)이다', () => {
    expect(recordedStandardVersion({ manifest_version: '1', standard: '0.1' })).toBe('0.1.0');
  });

  it('선언한 계열의 최신 patch 를 따른다(주입 번들)', () => {
    const base = resolveStandardBundle('0.1');
    const bundles = base === undefined ? [] : [base, { ...base, version: '0.1.4' }];

    expect(recordedStandardVersion({ manifest_version: '1', standard: '0.1' }, bundles)).toBe(
      '0.1.4',
    );
  });

  it.each([
    ['v0 선언', { manifest_version: '0', id: 'x' }],
    ['선언 없음', undefined],
    ['manifest_version 없는 v0.1 선언', { model_id: 'x' }],
    ['모르는 문법 버전', { manifest_version: '7' }],
  ])('%s 은 none 이다', (_name, declaration) => {
    expect(recordedStandardVersion(declaration)).toBe(RECORDED_STANDARD_NONE);
  });

  it.each([
    ['검증기에 없는 표준 버전', { manifest_version: '1', standard: '0.8' }],
    ['standard 가 문자열이 아님', { manifest_version: '1', standard: 0.1 }],
    ['standard 누락', { manifest_version: '1' }],
  ])('v1 인데 %s 이면 unknown 이다', (_name, declaration) => {
    expect(recordedStandardVersion(declaration)).toBe(RECORDED_STANDARD_UNKNOWN);
  });
});
