// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 번들 — 버전별 명세 장, 가이드, kind 별 예제(설계 manifest-standard-v1 7절).
 *
 * 정본은 `standard/<버전>/spec/*.md`, `guide/*.md`, `examples/<kind>/<이름>/manifest.yaml` 이다.
 * 생성기(`scripts/gen-standard.ts`)가 그 파일들을 이 모듈의 `parseStandardDocs` 로 검증해
 * `standard-docs.generated.ts` 에 싣는다 — 허브 화면은 파일 시스템 없이 빌드에 든 문서를 읽기만 한다.
 * 레퍼런스 표와 코드 목록 표는 여기 없다: 그것은 번들(`standard-bundle.ts`)에서 그린다.
 */
import type { ArtifactKind } from './paths.js';
import { ARTIFACT_KINDS } from './paths.js';
import { GENERATED_STANDARD_DOCS } from './standard-docs.generated.js';

/** 명세 장 하나 또는 가이드 하나. `markdown` 은 원문 그대로다(렌더와 sanitize 는 화면이 한다). */
export type StandardDocPage = {
  /** 파일 이름에서 `.md` 를 뗀 값(`01-overview`). 주소의 마지막 세그먼트다. */
  readonly slug: string;
  /** 본문 첫 `# ` 제목. */
  readonly title: string;
  readonly markdown: string;
};

/** kind 별 예제 선언 한 장. `source` 는 파일 바이트 그대로다(복사 버튼이 이 값을 넣는다). */
export type StandardExample = {
  readonly kind: ArtifactKind;
  readonly name: string;
  readonly source: string;
};

/**
 * 장의 원천. `spec` 은 명세 md(`spec/NN-이름.md`, include 지시자를 풀어 싣는다), 나머지는 생성 페이지다
 * — `profiles`(5장, kind 별 요구사항), `codelists`(6장), `conformance`(7장, 규칙 카탈로그),
 * `examples`(부속서 A), `changelog`(부속서 B).
 */
export type StandardChapterKind =
  'spec' | 'profiles' | 'codelists' | 'conformance' | 'examples' | 'changelog';

/** 장 아래 하위 페이지(5장의 kind 하나, 6장의 코드 목록 하나). */
export type StandardSubPage = {
  /** 주소의 마지막 세그먼트(kind 또는 코드 목록 id). */
  readonly slug: string;
  /** 본문 첫 `# ` 제목(`5.1 model`). */
  readonly title: string;
  readonly markdown: string;
};

/**
 * 표준 문서의 장 하나. 목차는 이 배열 순서 그대로다(0~8장, 부속서 A, B). 화면은 `number`,
 * `title` 로 목차를 그리고 `markdown` 을 본문으로, `pages` 를 하위 목차로 그린다.
 */
export type StandardChapter = {
  /** 장 번호(`0`~`8`) 또는 부속서 문자(`A`, `B`). */
  readonly number: string;
  /** 주소 세그먼트(`foreword`, `profiles`, `conformance`). 판 안에서 유일하다. */
  readonly slug: string;
  /** 번호를 뺀 장 제목(`머리말`). 목차 표기는 `chapterHeading` 이 만든다. */
  readonly title: string;
  readonly kind: StandardChapterKind;
  /** 장 본문(md, 첫 줄이 `# ` 제목). */
  readonly markdown: string;
  readonly pages: readonly StandardSubPage[];
};

/** 정본 파일에서 검증한 문서(장 목차를 만들기 전). */
export type StandardDocsBase = {
  /** 번들의 실제 버전(`0.1.0`). */
  readonly version: string;
  readonly spec: readonly StandardDocPage[];
  readonly guides: readonly StandardDocPage[];
  readonly examples: readonly StandardExample[];
};

export type StandardDocs = StandardDocsBase & {
  /** 표준 문서 장 목차와 본문(생성기가 만든다). */
  readonly chapters: readonly StandardChapter[];
};

/** 정본 파일을 읽기만 한 입력(검증 전). */
export type StandardDocsSource = {
  readonly version: string;
  readonly spec: readonly { readonly file: string; readonly text: string }[];
  readonly guides: readonly { readonly file: string; readonly text: string }[];
  readonly examples: readonly {
    readonly kind: string;
    readonly name: string;
    readonly source: string;
  }[];
};

/** 문서 정본 결함. 메시지는 위치(디렉토리/파일)와 사유만 담는다. */
export class StandardDocsError extends Error {
  readonly code = 'docs_malformed';

  constructor(message: string) {
    super(message);
    this.name = 'StandardDocsError';
  }
}

const PAGE_FILE_PATTERN = /^([a-z0-9][a-z0-9-]{0,62})\.md$/u;
const EXAMPLE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/u;
const TITLE_PATTERN = /^# (.+)$/u;

const fail = (where: string, why: string): never => {
  throw new StandardDocsError(`${where}: ${why}`);
};

const titleOf = (text: string, where: string): string =>
  text
    .split('\n')
    .find((line) => line.trim().length > 0)
    ?.match(TITLE_PATTERN)?.[1]
    ?.trim() ?? fail(where, '첫 줄이 # 제목이 아니다');

const firstDuplicate = (ids: readonly string[]): string | undefined =>
  ids.find((id, index) => ids.indexOf(id) !== index);

const parsePages = (dir: string, files: StandardDocsSource['spec']): readonly StandardDocPage[] => {
  const pages = files.map(({ file, text }) => {
    const where = `${dir}/${file}`;
    const slug = PAGE_FILE_PATTERN.exec(file)?.[1] ?? fail(where, '파일 이름 형식이 아니다');
    return { slug, title: titleOf(text, where), markdown: text };
  });
  const duplicate = firstDuplicate(pages.map((page) => page.slug));
  if (duplicate !== undefined) {
    fail(`${dir}/${duplicate}`, 'slug 가 중복된다');
  }
  return [...pages].sort((a, b) => (a.slug < b.slug ? -1 : 1));
};

const parseExample = (entry: StandardDocsSource['examples'][number]): StandardExample => {
  const kind =
    ARTIFACT_KINDS.find((candidate) => candidate === entry.kind) ??
    fail(`examples/${entry.kind}`, '모르는 kind');
  const name = EXAMPLE_NAME_PATTERN.test(entry.name)
    ? entry.name
    : fail(`examples/${kind}`, '예제 이름 형식이 아니다');
  return { kind, name, source: entry.source };
};

const kindOrder = (example: StandardExample): number => ARTIFACT_KINDS.indexOf(example.kind);

const parseExamples = (entries: StandardDocsSource['examples']): readonly StandardExample[] => {
  const examples = entries.map(parseExample);
  const duplicate = firstDuplicate(examples.map((example) => `${example.kind}/${example.name}`));
  if (duplicate !== undefined) {
    fail(`examples/${duplicate}`, '예제가 중복된다');
  }
  // 같은 kind 안에서는 입력 순서(정본 읽기가 이름순으로 준다)를 지킨다 — sort 는 안정 정렬이다.
  return [...examples].sort((a, b) => kindOrder(a) - kindOrder(b));
};

/** 정본 한 버전의 문서를 검증하고 정규화한다(순수 함수). 결함이면 위치를 담은 `StandardDocsError`. */
export const parseStandardDocs = (source: StandardDocsSource): StandardDocsBase => ({
  version: source.version,
  spec: parsePages('spec', source.spec),
  guides: parsePages('guide', source.guides),
  examples: parseExamples(source.examples),
});

/** 허브가 싣는 모든 표준 버전의 문서(생성물). */
export const STANDARD_DOCS: readonly StandardDocs[] = GENERATED_STANDARD_DOCS;

/** 실제 버전(`0.1.0`)의 문서. 없으면 `undefined`. */
export const standardDocsOf = (
  version: string,
  docs: readonly StandardDocs[] = STANDARD_DOCS,
): StandardDocs | undefined => docs.find((entry) => entry.version === version);

/** 목차 표기: 장은 `0. 머리말`, 부속서는 `부속서 A. 예제`. */
export const chapterHeading = (chapter: Pick<StandardChapter, 'number' | 'title'>): string =>
  /^\d+$/u.test(chapter.number)
    ? `${chapter.number}. ${chapter.title}`
    : `부속서 ${chapter.number}. ${chapter.title}`;

/** 판 문서에서 주소 세그먼트로 장을 찾는다. 없으면 `undefined`. */
export const standardChapterOf = (docs: StandardDocs, slug: string): StandardChapter | undefined =>
  docs.chapters.find((chapter) => chapter.slug === slug);
