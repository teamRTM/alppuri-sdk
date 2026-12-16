// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';

import { STANDARD_BUNDLES } from '@alppuri/standards';
import type { StandardBundle } from '@alppuri/standards';

import {
  declaredStandardOf,
  recordedStandardVersionOf,
  signedStandardOf,
} from '../src/standard-version.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const V1 = 'manifest_version: "1"\nstandard: "0.1"\nid: x\n';

describe('판정 기록용 표준 버전 — 트리의 루트 선언에서', () => {
  it.each([
    ['v1 manifest.yaml', { 'manifest.yaml': V1 }, '0.1.0'],
    [
      'v1 manifest.json',
      { 'manifest.json': JSON.stringify({ manifest_version: '1', standard: '0.1' }) },
      '0.1.0',
    ],
    [
      'v1 이 모르는 표준',
      { 'manifest.yaml': 'manifest_version: "1"\nstandard: "3.1"\n' },
      'unknown',
    ],
    ['v0 선언', { 'manifest.yaml': 'manifest_version: "0"\n' }, 'none'],
    ['선언 없음', { 'README.md': '# x' }, 'none'],
    [
      '두 이름이 함께 있음(정본을 정할 수 없다)',
      { 'manifest.yaml': V1, 'manifest.json': '{}' },
      'none',
    ],
    ['하위 디렉토리의 같은 이름은 선언이 아니다', { 'sub/manifest.yaml': V1 }, 'none'],
    ['깨진 YAML', { 'manifest.yaml': 'manifest_version: "1"\nstandard: [' }, 'none'],
  ])('%s → %s', (_name, tree, expected) => {
    expect(recordedStandardVersionOf(memoryFileSource(tree))).toBe(expected);
  });

  it('루트 선언을 읽지 못하면 none 이다(예외를 흘리지 않는다)', () => {
    const files = memoryFileSource({ 'manifest.yaml': V1 }, { readFailures: ['manifest.yaml'] });

    expect(recordedStandardVersionOf(files)).toBe('none');
  });
});

describe('서명 보고서용 선언 표준 문자열', () => {
  it.each([
    ['v1 이 밝힌 표준', { 'manifest.yaml': V1 }, '0.1'],
    [
      'v1 이 모르는 표준도 그대로',
      { 'manifest.yaml': 'manifest_version: "1"\nstandard: "3.1"\n' },
      '3.1',
    ],
    [
      'v1 인데 표준이 문자열이 아님',
      { 'manifest.yaml': 'manifest_version: "1"\nstandard: 0.1\n' },
      undefined,
    ],
    [
      'v1 인데 표기가 major.minor 가 아님(patch, 개행)',
      { 'manifest.yaml': 'manifest_version: "1"\nstandard: "0.1.1\\n"\n' },
      undefined,
    ],
    [
      'v1 인데 표기가 너무 김',
      { 'manifest.yaml': `manifest_version: "1"\nstandard: "${'9'.repeat(300)}.0"\n` },
      undefined,
    ],
    ['v0 선언', { 'manifest.yaml': 'manifest_version: "0"\nstandard: "0.1"\n' }, undefined],
    ['선언 없음', { 'README.md': '# x' }, undefined],
  ])('%s', (_name, tree, expected) => {
    expect(declaredStandardOf(memoryFileSource(tree))).toBe(expected);
  });
});

describe('서명 보고서의 표준 status 와 번들 digest', () => {
  const draft = STANDARD_BUNDLES.find((bundle) => bundle.version === '0.1.0') as StandardBundle;
  const published: StandardBundle = {
    ...draft,
    version: '7.1.0',
    series: '7.1',
    status: 'published',
    publishedAt: '2026-10-01T00:00:00+09:00',
  };

  it('검증기가 싣은 번들의 status 와 내용 digest 다', () => {
    expect(draft.status).toBe('draft');
    expect(signedStandardOf('0.1.0')).toEqual({
      status: 'draft',
      bundleDigest: expect.stringMatching(/^sha256:[0-9a-f]{64}$/u) as unknown,
    });
    expect(signedStandardOf('7.1.0', [published]).status).toBe('published');
  });

  it('draft 내용이 바뀌면 digest 도 바뀐다 — 같은 판 번호의 다른 내용을 가른다', () => {
    const edited: StandardBundle = { ...draft, title: `${draft.title} (개정)` };

    expect(signedStandardOf('0.1.0', [edited]).bundleDigest).not.toBe(
      signedStandardOf('0.1.0', [draft]).bundleDigest,
    );
  });

  it.each(['none', 'unknown', '0.1', '9.9.9'])(
    '번들이 없는 값(%s)은 표준 주장이 없는 unknown 이고 digest 가 없다',
    (resolved) => {
      expect(signedStandardOf(resolved)).toEqual({ status: 'unknown' });
    },
  );
});
