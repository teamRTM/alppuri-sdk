// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 장 목차 생성기 — 순수 함수. KS/ISO 표준 문서 형식으로 0~8장과 부속서 A, B 를 만든다.
 *
 * | 장 | 원천 |
 * | --- | --- |
 * | 0~4, 8 | 명세 md(`spec/NN-이름.md`). include 지시자를 생성 표로 푼다 |
 * | 5 산출물 종류별 요구사항 | 프로필(`profiles/*.yaml`) — kind 마다 하위 페이지 |
 * | 6 코드 목록 | 코드 목록(`codelists/*.yaml`) — 목록마다 하위 페이지 |
 * | 7 적합성 | 규칙 카탈로그(`standard-conformance.ts`) |
 * | 부속서 A 예제 | `examples/` |
 * | 부속서 B 변경 이력 | `standard/CHANGELOG.md` |
 *
 * 생성기(`scripts/standard-sources.ts`)가 파일을 읽어 넘기고 결과를 문서 모듈에 싣는다. 화면은 이 목차 순서와
 * 번호, 제목을 그대로 그린다(장 번호를 화면이 다시 정하지 않는다).
 */
import type { JsonSchemaDocument } from './schemas.js';
import type { StandardBundle, StandardCodeList, StandardProfile } from './standard-bundle.js';
import { renderConformanceChapter } from './standard-conformance.js';
import type {
  StandardChapter,
  StandardDocPage,
  StandardDocs,
  StandardDocsBase,
  StandardSubPage,
} from './standard-docs.js';
import { chapterHeading, StandardDocsError } from './standard-docs.js';
import type { ExampleDocument } from './standard-grammar-tables.js';
import { renderInterfaceFieldKinds, renderTopLevelFields } from './standard-grammar-tables.js';

export type ChapterInputs = {
  readonly docs: StandardDocsBase;
  readonly bundle: StandardBundle;
  readonly grammar: JsonSchemaDocument;
  readonly exampleDocuments: readonly ExampleDocument[];
  /** `standard/CHANGELOG.md` 원문. */
  readonly changelog: string;
  /** 7장 본문. 기본은 검사기 카탈로그로 그린 것이다(시험만 주입한다). */
  readonly conformance?: string;
};

type ChapterMeta = Pick<StandardChapter, 'number' | 'slug' | 'title' | 'kind'>;

/** 생성 장 넷(5, 6, 7장과 부속서 둘). 명세 md 는 이 번호를 쓸 수 없다. */
const GENERATED_CHAPTERS: readonly ChapterMeta[] = [
  { number: '5', slug: 'profiles', title: '산출물 종류별 요구사항', kind: 'profiles' },
  { number: '6', slug: 'codelists', title: '코드 목록', kind: 'codelists' },
  { number: '7', slug: 'conformance', title: '적합성', kind: 'conformance' },
  { number: 'A', slug: 'examples', title: '예제 (참고)', kind: 'examples' },
  { number: 'B', slug: 'changelog', title: '변경 이력 (참고)', kind: 'changelog' },
];

const SPEC_SLUG_PATTERN = /^(\d{2})-([a-z0-9][a-z0-9-]*)$/u;
const SPEC_TITLE_PATTERN = /^(\d+)\. (.+)$/u;
const INCLUDE_PATTERN = /^<!-- alppuri:include ([a-z-]+) -->$/gmu;

const fail = (where: string, why: string): never => {
  throw new StandardDocsError(`${where}: ${why}`);
};

const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** 명세 md 한 장의 목차 칸. 파일 번호와 제목 번호가 같고 생성 장 번호와 겹치지 않아야 한다. */
const specMeta = (page: StandardDocPage): ChapterMeta => {
  const where = `spec/${page.slug}.md`;
  const [, fileNumber = '', slug = ''] =
    SPEC_SLUG_PATTERN.exec(page.slug) ?? fail(where, '파일 이름이 NN-이름.md 가 아니다');
  const [, titleNumber = '', title = ''] =
    SPEC_TITLE_PATTERN.exec(page.title) ?? fail(where, '제목이 "N. 제목" 이 아니다');
  const number = String(Number(fileNumber));
  if (titleNumber !== number) {
    fail(where, `제목 번호 ${titleNumber} 가 파일 번호 ${number} 와 다르다`);
  }
  if (GENERATED_CHAPTERS.some((chapter) => chapter.number === number)) {
    fail(where, `${number}장은 생성 장이다`);
  }
  return { number, slug, title, kind: 'spec' };
};

const chapterOrder = (chapter: ChapterMeta): number =>
  /^\d+$/u.test(chapter.number) ? Number(chapter.number) : 100 + chapter.number.charCodeAt(0);

const statusRow = (bundle: StandardBundle): string =>
  bundle.status === 'draft'
    ? 'draft(초안). 표준 위반(M03)은 참고로만 보이고 등재를 막지 않는다'
    : 'published(발행). 표준 위반(M03)은 새 commit 을 막는다';

const publishRow = (bundle: StandardBundle): string => {
  if (bundle.publishedAt !== undefined) {
    return `발행일 | ${bundle.publishedAt}`;
  }
  return `발행 예정일 | ${bundle.plannedPublishAt ?? '정하지 않았다'}`;
};

const renderStandardMeta = (bundle: StandardBundle): string =>
  [
    '| 항목 | 값 |',
    '| --- | --- |',
    `| 표준 | ${cell(bundle.title)} |`,
    `| 표준 판 | \`${bundle.version}\` |`,
    `| 선언 표기 | \`standard: "${bundle.series}"\` |`,
    `| 상태 | ${statusRow(bundle)} |`,
    `| ${publishRow(bundle)} |`,
    '| 변경 이력 | [부속서 B](changelog) |',
  ].join('\n');

const renderContents = (metas: readonly ChapterMeta[]): string =>
  metas.map((meta) => `- [${chapterHeading(meta)}](${meta.slug})`).join('\n');

/** 명세 md 의 include 지시자를 푼다. 모르는 이름은 위치를 담아 거부한다. */
const expandIncludes = (
  page: StandardDocPage,
  renderers: Readonly<Record<string, () => string>>,
): string =>
  page.markdown.replace(INCLUDE_PATTERN, (_line, name: string) =>
    Object.hasOwn(renderers, name)
      ? (renderers[name] as () => string)()
      : fail(`spec/${page.slug}.md`, `모르는 include ${name}`),
  );

const countOf = (min: number | undefined, max: number | undefined): string =>
  min === undefined && max === undefined ? '' : `${min ?? ''}~${max ?? ''}`;

const profilePage = (profile: StandardProfile, index: number): StandardSubPage => {
  const title = `5.${index + 1} ${profile.kind}`;
  const rows = profile.fields.map((field) =>
    [
      `\`${field.path}\``,
      field.type,
      field.required ? '예' : '아니오',
      field.codelist === undefined ? '' : `[${field.codelist}](../codelists/${field.codelist})`,
      countOf(field.min, field.max),
      cell(field.description),
      cell(field.why),
      `\`${cell(field.example)}\``,
    ].join(' | '),
  );
  const markdown = [
    `# ${title}`,
    '',
    `\`kind: ${profile.kind}\` 선언의 \`domain\` 에 적는 필드다. 필수 경로가 빠지거나 코드 목록 밖 값, 개수 위반이 있으면 M03 이다.`,
    '',
    '| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row} |`),
    '',
    `입출력 \`cat\` 필드의 \`codelist\` 참조: ${profile.catCodelist ? '허용' : '불가'}`,
    '',
  ].join('\n');
  return { slug: profile.kind, title, markdown };
};

const pathsOf = (profile: StandardProfile, required: boolean): string =>
  profile.fields
    .filter((field) => field.required === required)
    .map((field) => `\`${field.path}\``)
    .join(', ') || '없음';

const profilesChapter = (bundle: StandardBundle) => ({
  markdown: [
    '# 5. 산출물 종류별 요구사항',
    '',
    '산출물 종류(`kind`)마다 `domain` 에 적는 필드와 그 제약(프로필)을 정한다. 선언 파일은 자기 kind 의 프로필을',
    '따라야 한다(M03). 표는 검사기가 쓰는 정본(`profiles/*.yaml`)에서 생성한다.',
    '',
    '| kind | 필수 경로 | 선택 경로 | 입출력 `cat` 의 `codelist` |',
    '| --- | --- | --- | --- |',
    ...bundle.profiles.map(
      (profile) =>
        `| [${profile.kind}](profiles/${profile.kind}) | ${pathsOf(profile, true)} | ${pathsOf(
          profile,
          false,
        )} | ${profile.catCodelist ? '허용' : '불가'} |`,
    ),
    '',
  ].join('\n'),
  pages: bundle.profiles.map(profilePage),
});

const deprecationOf = (value: StandardCodeList['values'][number]): string =>
  value.deprecated === undefined
    ? ''
    : [
        `폐기(${value.deprecated.since ?? ''})`,
        value.deprecated.replacedBy === undefined ? '' : `대체 \`${value.deprecated.replacedBy}\``,
        cell(value.deprecated.note ?? ''),
      ]
        .filter((part) => part.length > 0)
        .join(', ');

const codelistPage = (list: StandardCodeList, index: number): StandardSubPage => {
  const title = `6.${index + 1} ${list.id} — ${list.title}`;
  const markdown = [
    `# ${title}`,
    '',
    ...(list.description === undefined ? [] : [cell(list.description), '']),
    '선언에는 이름이 아니라 영구 id 를 적는다.',
    '',
    '| id | 이름 | 설명 | 도입 판 | 폐기와 대체 |',
    '| --- | --- | --- | --- | --- |',
    ...list.values.map(
      (value) =>
        `| \`${value.id}\` | ${cell(value.name)} | ${cell(value.description)} | ${value.since} | ${deprecationOf(value)} |`,
    ),
    '',
  ].join('\n');
  return { slug: list.id, title, markdown };
};

const codelistsChapter = (bundle: StandardBundle) => ({
  markdown: [
    '# 6. 코드 목록',
    '',
    '코드 목록은 `domain` 필드와 입출력 `cat` 필드가 고르는 값의 집합이다. 값마다 영구 id 가 있고, 한 번 발행한 id 는',
    '지우거나 뜻을 바꾸지 않고 폐기만 한다. 표는 검사기가 쓰는 정본(`codelists/*.yaml`)에서 생성한다.',
    '',
    '| 코드 목록 | 제목 | 설명 | 값 수 |',
    '| --- | --- | --- | --- |',
    ...bundle.codelists.map(
      (list) =>
        `| [${list.id}](codelists/${list.id}) | ${cell(list.title)} | ${cell(
          list.description ?? '',
        )} | ${list.values.length} |`,
    ),
    '',
  ].join('\n'),
  pages: bundle.codelists.map(codelistPage),
});

const examplesChapter = (docs: StandardDocsBase): string =>
  [
    '# 부속서 A. 예제 (참고)',
    '',
    'kind 마다 이 판의 검사를 통과하는 선언 예제다. 그대로 복사해 값만 고쳐 쓸 수 있다.',
    '',
    ...docs.examples.flatMap((example, index) => [
      `## A.${index + 1} ${example.kind}/${example.name}`,
      '',
      '```yaml',
      example.source.trimEnd(),
      '```',
      '',
    ]),
  ].join('\n');

const changelogChapter = (changelog: string): string => {
  const body = changelog.replace(/^# .*\n/u, '').trimStart();
  return ['# 부속서 B. 변경 이력 (참고)', '', body].join('\n');
};

const generatedBody = (meta: ChapterMeta, inputs: ChapterInputs) => {
  switch (meta.kind) {
    case 'profiles':
      return profilesChapter(inputs.bundle);
    case 'codelists':
      return codelistsChapter(inputs.bundle);
    case 'conformance':
      return { markdown: inputs.conformance ?? renderConformanceChapter(), pages: [] };
    case 'examples':
      return { markdown: examplesChapter(inputs.docs), pages: [] };
    default:
      return { markdown: changelogChapter(inputs.changelog), pages: [] };
  }
};

/**
 * 한 판의 문서에 장 목차를 붙인다. 명세 md 의 include 를 풀어 `spec` 과 장 본문 둘 다에 싣는다(화면이 어느
 * 쪽을 읽어도 같은 본문이다).
 */
export const withStandardChapters = (inputs: ChapterInputs): StandardDocs => {
  const specMetas = inputs.docs.spec.map(specMeta);
  const metas = [...specMetas, ...GENERATED_CHAPTERS].sort(
    (a, b) => chapterOrder(a) - chapterOrder(b),
  );
  const slugs = metas.map((meta) => meta.slug);
  const clash = slugs.find((slug, index) => slugs.indexOf(slug) !== index);
  if (clash !== undefined) {
    fail(`spec/${clash}`, '장 주소가 겹친다');
  }
  const numbers = metas.map((meta) => meta.number);
  const twice = numbers.find((number, index) => numbers.indexOf(number) !== index);
  if (twice !== undefined) {
    fail(`spec/${twice}장`, '장 번호가 겹친다');
  }
  const renderers: Readonly<Record<string, () => string>> = {
    'standard-meta': () => renderStandardMeta(inputs.bundle),
    contents: () => renderContents(metas),
    'top-level-fields': () => renderTopLevelFields(inputs.grammar, inputs.exampleDocuments),
    'interface-field-kinds': () => renderInterfaceFieldKinds(inputs.grammar),
  };
  const spec = inputs.docs.spec.map((page) => ({
    ...page,
    markdown: expandIncludes(page, renderers),
  }));
  const chapters = metas.map((meta): StandardChapter => {
    const index = specMetas.indexOf(meta);
    return index >= 0
      ? { ...meta, markdown: (spec[index] as StandardDocPage).markdown, pages: [] }
      : { ...meta, ...generatedBody(meta, inputs) };
  });
  return { ...inputs.docs, spec, chapters };
};
