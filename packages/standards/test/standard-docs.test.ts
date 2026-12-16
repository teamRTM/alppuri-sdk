// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 번들 — 명세 장, 가이드, kind 별 예제. 정본은 `standard/<버전>/spec`, `guide`,
 * `examples` 이고 허브 화면은 생성물(`standard-docs.generated.ts`)만 읽는다.
 */
import { describe, expect, it } from 'vitest';

import { readStandardDocs } from '../scripts/standard-sources.js';
import { ARTIFACT_KINDS } from '../src/paths.js';
import { STANDARD_BUNDLES } from '../src/standard-bundle.js';
import type { StandardDocsSource } from '../src/standard-docs.js';
import {
  parseStandardDocs,
  STANDARD_DOCS,
  standardDocsOf,
  StandardDocsError,
} from '../src/standard-docs.js';

const source = (patch: Partial<StandardDocsSource> = {}): StandardDocsSource => ({
  version: '0.1.0',
  spec: [
    { file: '02-file-structure.md', text: '# 2. 파일 구조\n\n본문' },
    { file: '01-overview.md', text: '\n# 1. 개요\n\n본문' },
  ],
  guides: [{ file: 'first-manifest.md', text: '# 첫 매니페스트 쓰기\n' }],
  examples: [
    { kind: 'model', name: 'pass-fail-judge', source: 'kind: model\n' },
    { kind: 'dataset', name: 'eddy-current-samples', source: 'kind: dataset\n' },
  ],
  ...patch,
});

const reasonOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof StandardDocsError ? `${error.code}:${error.message}` : 'other';
  }
  return 'no-error';
};

describe('parseStandardDocs — 정본 한 버전의 문서를 정규화한다', () => {
  it('파일 이름이 slug, 첫 # 제목이 title 이고 장은 slug 순, 예제는 kind 순서다', () => {
    const docs = parseStandardDocs(source());

    expect(docs.spec.map((page) => [page.slug, page.title])).toEqual([
      ['01-overview', '1. 개요'],
      ['02-file-structure', '2. 파일 구조'],
    ]);
    expect(docs.guides.map((page) => page.slug)).toEqual(['first-manifest']);
    expect(docs.examples.map((example) => example.kind)).toEqual(['dataset', 'model']);
    expect(docs.spec[0]?.markdown).toBe('\n# 1. 개요\n\n본문');
  });

  it.each([
    ['md 가 아닌 파일', { spec: [{ file: 'overview.txt', text: '# 개요' }] }, 'spec/overview.txt'],
    ['대문자 파일 이름', { guides: [{ file: 'First.md', text: '# 가이드' }] }, 'guide/First.md'],
    ['제목 없음', { spec: [{ file: 'a.md', text: '본문만' }] }, 'spec/a.md'],
    [
      'slug 중복',
      {
        guides: [
          { file: 'a.md', text: '# 가' },
          { file: 'a.md', text: '# 나' },
        ],
      },
      'guide/a',
    ],
    ['모르는 kind', { examples: [{ kind: 'space', name: 'x', source: '' }] }, 'examples/space'],
    [
      '예제 이름 형식',
      { examples: [{ kind: 'model', name: '../x', source: '' }] },
      'examples/model',
    ],
    [
      '예제 이름 중복',
      {
        examples: [
          { kind: 'model', name: 'x', source: '' },
          { kind: 'model', name: 'x', source: '' },
        ],
      },
      'examples/model/x',
    ],
  ])('%s 는 위치를 담은 docs_malformed 로 거부된다', (_name, patch, where) => {
    expect(reasonOf(() => parseStandardDocs(source(patch)))).toMatch(
      new RegExp(`^docs_malformed:${where.replace(/[.]/gu, '\\.')}: `, 'u'),
    );
  });
});

describe('실린 문서 — 표준 0.1', () => {
  const docs = standardDocsOf('0.1.0');

  it('버전마다 번들이 있고, 모르는 버전은 undefined 다', () => {
    expect(STANDARD_DOCS.map((entry) => entry.version)).toEqual(
      STANDARD_BUNDLES.map((bundle) => bundle.version),
    );
    expect(standardDocsOf('0.1.9')).toBeUndefined();
  });

  it('명세 md 여섯 장(0~4장, 8장)과 가이드 "첫 매니페스트 쓰기" 가 있다', () => {
    expect(docs?.spec.map((page) => page.slug)).toEqual([
      '00-foreword',
      '01-scope',
      '02-references',
      '03-terms',
      '04-file-structure',
      '08-extensions',
    ]);
    expect(docs?.guides.map((page) => [page.slug, page.title])).toEqual([
      ['first-manifest', '첫 매니페스트 쓰기'],
    ]);
  });

  it('kind 다섯마다 예제가 하나씩 있고, 예제의 kind 선언이 디렉토리와 같다', () => {
    expect(docs?.examples.map((example) => example.kind)).toEqual([...ARTIFACT_KINDS]);
    for (const example of docs?.examples ?? []) {
      expect(example.source).toContain(`\nkind: ${example.kind}\n`);
      expect(example.source).toContain(`\nid: ${example.name}\n`);
    }
  });

  it('실린 문서가 정본 디렉토리에서 다시 읽은 것과 같다', () => {
    expect(STANDARD_DOCS).toEqual(readStandardDocs());
  });
});
