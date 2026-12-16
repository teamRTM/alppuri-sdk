// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 장 목차 — KS/ISO 형식의 0~8장과 부속서 A, B. 명세 md 는 include 지시자로 생성 표를
 * 끼우고, 5, 6, 7장과 부속서는 정본과 카탈로그에서 생성한다.
 */
import { describe, expect, it } from 'vitest';

import { loadSchemaFile } from '../src/schemas.js';
import type { StandardBundle } from '../src/standard-bundle.js';
import { resolveStandardBundle } from '../src/standard-bundle.js';
import type { ChapterInputs } from '../src/standard-chapters.js';
import { withStandardChapters } from '../src/standard-chapters.js';
import { renderConformanceChapter } from '../src/standard-conformance.js';
import type { StandardDocs, StandardDocsBase } from '../src/standard-docs.js';
import {
  chapterHeading,
  standardChapterOf,
  standardDocsOf,
  StandardDocsError,
} from '../src/standard-docs.js';

const grammar = loadSchemaFile('manifest-v1.schema.json');
const bundle = resolveStandardBundle('0.1') as StandardBundle;

const page = (slug: string, markdown: string) => ({
  slug,
  title: markdown.split('\n')[0]?.slice(2) ?? '',
  markdown,
});

const base = (spec: StandardDocsBase['spec']): StandardDocsBase => ({
  version: bundle.version,
  spec,
  guides: [],
  examples: [{ kind: 'model', name: 'm', source: 'kind: model\nid: m\n' }],
});

const inputs = (patch: Partial<ChapterInputs> = {}): ChapterInputs => ({
  docs: base([
    page('00-foreword', '# 0. 머리말\n\n<!-- alppuri:include standard-meta -->\n'),
    page('08-extensions', '# 8. 확장\n\n<!-- alppuri:include contents -->\n'),
  ]),
  bundle,
  grammar,
  exampleDocuments: [{ kind: 'model', name: 'm', document: { kind: 'model', id: 'm' } }],
  changelog: '# 표준 변경 이력\n\n## 0.1.0\n\n- 첫 판\n',
  conformance: '# 7. 적합성\n',
  ...patch,
});

const reasonOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof StandardDocsError ? error.message : 'other';
  }
  return 'no-error';
};

describe('withStandardChapters — 목차', () => {
  const docs = withStandardChapters(inputs());

  it('명세 장과 생성 장을 번호 순서(숫자 다음 부속서)로 잇는다', () => {
    expect(docs.chapters.map((chapter) => [chapter.number, chapter.slug, chapter.kind])).toEqual([
      ['0', 'foreword', 'spec'],
      ['5', 'profiles', 'profiles'],
      ['6', 'codelists', 'codelists'],
      ['7', 'conformance', 'conformance'],
      ['8', 'extensions', 'spec'],
      ['A', 'examples', 'examples'],
      ['B', 'changelog', 'changelog'],
    ]);
    expect(docs.chapters.map(chapterHeading)).toContain('부속서 A. 예제 (참고)');
    expect(chapterHeading({ number: '8', title: '확장' })).toBe('8. 확장');
  });

  it('머리말 include 가 판, 선언 표기, 상태, 부속서 B 링크로 풀린다(spec 과 장 본문이 같다)', () => {
    const foreword = standardChapterOf(docs, 'foreword');

    expect(foreword?.markdown).toContain('| 표준 판 | `0.1.0` |');
    expect(foreword?.markdown).toContain('| 선언 표기 | `standard: "0.1"` |');
    expect(foreword?.markdown).toContain('draft(초안)');
    expect(foreword?.markdown).toContain('| 발행 예정일 | 정하지 않았다 |');
    expect(foreword?.markdown).toContain('[부속서 B](changelog)');
    expect(foreword?.markdown).not.toContain('alppuri:include');
    expect(docs.spec[0]?.markdown).toBe(foreword?.markdown);
  });

  it('contents include 는 목차 전체를 장 주소 링크로 푼다', () => {
    expect(standardChapterOf(docs, 'extensions')?.markdown).toContain(
      '- [7. 적합성](conformance)\n- [8. 확장](extensions)\n- [부속서 A. 예제 (참고)](examples)',
    );
  });

  it('published 번들은 발행일을 싣는다', () => {
    const published = withStandardChapters(
      inputs({
        bundle: { ...bundle, status: 'published', publishedAt: '2027-01-04T10:00:00+09:00' },
      }),
    );

    expect(standardChapterOf(published, 'foreword')?.markdown).toContain(
      '| 발행일 | 2027-01-04T10:00:00+09:00 |',
    );
    expect(standardChapterOf(published, 'foreword')?.markdown).toContain('published(발행)');
  });

  it('없는 장 주소는 undefined 다', () => {
    expect(standardChapterOf(docs, 'nope')).toBeUndefined();
  });
});

describe('withStandardChapters — 생성 장', () => {
  const docs = withStandardChapters(inputs());

  it('5장은 kind 요약 표와 kind 마다 뜻, 왜, 예 칸이 있는 하위 페이지를 갖는다', () => {
    const chapter = standardChapterOf(docs, 'profiles');
    const model = chapter?.pages.find((sub) => sub.slug === 'model');

    expect(chapter?.markdown).toContain('| [model](profiles/model) | `domain.product_level`');
    expect(chapter?.pages.map((sub) => sub.slug)).toEqual(bundle.profiles.map((p) => p.kind));
    expect(model?.title).toMatch(/^5\.\d+ model$/u);
    expect(model?.markdown).toContain(
      '| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |',
    );
    expect(model?.markdown).toContain('[process-type](../codelists/process-type)');
    expect(model?.markdown).toContain('`[eddy-current-inspection]`');
  });

  it('6장은 목록 요약과 목록마다 설명 칸이 있는 값 표를 갖는다', () => {
    const chapter = standardChapterOf(docs, 'codelists');
    const process = chapter?.pages.find((sub) => sub.slug === 'process-type');

    expect(chapter?.markdown).toContain('| [process-type](codelists/process-type) | 공정 유형 |');
    expect(process?.title).toMatch(/^6\.\d+ process-type — 공정 유형$/u);
    expect(process?.markdown).toContain('| `rolling` | 압연 | 회전하는 롤');
  });

  it('7장은 주입한 본문, 기본은 카탈로그 생성 본문이다', () => {
    expect(standardChapterOf(docs, 'conformance')?.markdown).toBe('# 7. 적합성\n');
    const real = withStandardChapters({
      docs: inputs().docs,
      bundle,
      grammar,
      exampleDocuments: [],
      changelog: '',
    });

    expect(standardChapterOf(real, 'conformance')?.markdown).toBe(renderConformanceChapter());
  });

  it('부속서 A 는 예제 원문을, 부속서 B 는 변경 이력 본문을 싣는다', () => {
    expect(standardChapterOf(docs, 'examples')?.markdown).toContain(
      '## A.1 model/m\n\n```yaml\nkind: model\nid: m\n```',
    );
    expect(standardChapterOf(docs, 'changelog')?.markdown).toBe(
      '# 부속서 B. 변경 이력 (참고)\n\n## 0.1.0\n\n- 첫 판\n',
    );
  });

  it('폐기 값과 설명 없는 목록, 선택 경로가 없는 프로필도 그린다', () => {
    const odd: StandardBundle = {
      ...bundle,
      codelists: [
        {
          id: 'x',
          title: 't',
          values: [
            { id: 'a', name: 'A', description: 'd', since: '0.1' },
            {
              id: 'b',
              name: 'B',
              description: 'd',
              since: '0.1',
              deprecated: { replacedBy: 'a', note: '통일' },
            },
            { id: 'c', name: 'C', description: 'd', since: '0.1', deprecated: {} },
          ],
        },
      ],
      profiles: [
        {
          kind: 'function',
          catCodelist: false,
          fields: [
            {
              path: 'domain.role',
              type: 'integer',
              required: true,
              description: 'd',
              why: 'w',
              example: '1',
            },
          ],
        },
      ],
    };
    const docsOdd = withStandardChapters(inputs({ bundle: odd }));
    const list = standardChapterOf(docsOdd, 'codelists');

    expect(list?.markdown).toContain('| [x](codelists/x) | t |  | 3 |');
    expect(list?.pages[0]?.markdown).toContain('| `b` | B | d | 0.1 | 폐기(), 대체 `a`, 통일 |');
    expect(list?.pages[0]?.markdown).toContain('| `c` | C | d | 0.1 | 폐기() |');
    expect(standardChapterOf(docsOdd, 'profiles')?.markdown).toContain(
      '| `domain.role` | 없음 | 불가 |',
    );
    expect(standardChapterOf(docsOdd, 'profiles')?.pages[0]?.markdown).toContain(
      '| `domain.role` | integer | 예 |  |  |',
    );
  });
});

describe('withStandardChapters — 명세 md 결함은 위치를 담아 거부한다', () => {
  const withSpec = (slug: string, markdown: string) => () =>
    withStandardChapters(inputs({ docs: base([page(slug, markdown)]) }));

  it.each([
    ['파일 번호 없음', 'foreword', '# 0. 머리말', 'spec/foreword.md: 파일 이름이'],
    ['제목 번호 없음', '01-scope', '# 적용 범위', 'spec/01-scope.md: 제목이'],
    ['번호 불일치', '01-scope', '# 2. 적용 범위', '제목 번호 2 가 파일 번호 1 와 다르다'],
    ['생성 장 번호', '05-profiles', '# 5. 요구사항', '5장은 생성 장이다'],
    ['생성 장과 주소 겹침', '09-examples', '# 9. 예', 'spec/examples: 장 주소가 겹친다'],
    [
      '모르는 include',
      '01-scope',
      '# 1. 범위\n<!-- alppuri:include nope -->',
      '모르는 include nope',
    ],
  ])('%s', (_name, slug, markdown, why) => {
    expect(reasonOf(withSpec(slug, markdown))).toContain(why);
  });

  it('장 번호가 두 번 나오면 거부한다', () => {
    const twice = () =>
      withStandardChapters(
        inputs({ docs: base([page('01-scope', '# 1. 범위'), page('01-range', '# 1. 범위')]) }),
      );

    expect(reasonOf(twice)).toContain('장 번호가 겹친다');
  });
});

describe('실린 문서 — 표준 0.1 의 장 목차', () => {
  const docs = standardDocsOf('0.1.0') as StandardDocs;

  it('0~8장과 부속서 A, B 가 순서대로 있다', () => {
    expect(docs.chapters.map((chapter) => chapter.number)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      'A',
      'B',
    ]);
    expect(docs.chapters.map((chapter) => chapter.slug)).toEqual([
      'foreword',
      'scope',
      'references',
      'terms',
      'file-structure',
      'profiles',
      'codelists',
      'conformance',
      'extensions',
      'examples',
      'changelog',
    ]);
  });

  it('모든 장 본문은 목차와 같은 제목으로 시작하고 풀리지 않은 include 가 없다', () => {
    for (const chapter of docs.chapters) {
      expect(chapter.markdown.startsWith(`# ${chapterHeading(chapter)}`)).toBe(true);
      expect(chapter.markdown).not.toContain('alppuri:include');
    }
  });

  it('4장은 문법 스키마의 최상위 필드를 전부 표로 싣는다', () => {
    const structure = standardChapterOf(docs, 'file-structure')?.markdown ?? '';
    const fields = Object.keys(grammar.properties as object);

    expect(fields.filter((field) => !structure.includes(`| \`${field}\` |`))).toEqual([]);
  });
});
