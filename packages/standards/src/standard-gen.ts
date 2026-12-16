// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 번들 생성기의 순수 렌더러. 파일 입출력과 yaml 파싱은 `scripts/` 에 있고, drift 테스트가 이
 * 함수들을 직접 불러 커밋된 생성물과 바이트 대조한다.
 *
 * 생성물 셋:
 * - `src/standard-bundles.generated.ts` — 런타임 번들(검증기가 싣는다)
 * - `generated/standard-<버전>/<kind>.schema.json` — 문법 v1 + 프로필 + 코드 목록을 합친 JSON Schema(편집기용)
 * - `generated/standard-<버전>/reference/*.md` — kind 별 필드 표와 코드 목록 표
 * - `src/standard-docs.generated.ts` — 명세 장, 가이드, 예제(허브 표준 문서 화면이 싣는다)
 */
import type { JsonSchemaDocument } from './schemas.js';
import type {
  StandardBundle,
  StandardCodeList,
  StandardProfile,
  StandardProfileField,
} from './standard-bundle.js';
import { codeListValueIds, findCodeList } from './standard-bundle.js';
import type { StandardDocs } from './standard-docs.js';

const GENERATED_BANNER = [
  '// SPDX-License-Identifier: Apache-2.0',
  '// 이 파일은 생성물이다 — 손으로 고치지 않는다.',
  '// 정본: packages/standards/standard/<버전>/, 생성: pnpm --filter @alppuri/standards gen:standard',
].join('\n');

const MD_BANNER =
  '<!-- 이 파일은 생성물이다 — 손으로 고치지 않는다. 정본: packages/standards/standard/<버전>/ -->';

/** 표준 번들 생성물의 `$id` 기준 주소(식별자이지 다운로드 주소가 아니다). */
export const GENERATED_SCHEMA_BASE = 'https://standards.rtm.ai/alppuri/';

/** 런타임 번들 모듈(`src/standard-bundles.generated.ts`) 본문. */
export const renderBundlesModule = (bundles: readonly StandardBundle[]): string =>
  [
    GENERATED_BANNER,
    "import type { StandardBundle } from './standard-bundle.js';",
    '',
    `export const GENERATED_STANDARD_BUNDLES: readonly StandardBundle[] = ${JSON.stringify(bundles, null, 2)};`,
    '',
  ].join('\n');

/** 문서 모듈(`src/standard-docs.generated.ts`) 본문. */
export const renderDocsModule = (docs: readonly StandardDocs[]): string =>
  [
    GENERATED_BANNER,
    "import type { StandardDocs } from './standard-docs.js';",
    '',
    `export const GENERATED_STANDARD_DOCS: readonly StandardDocs[] = ${JSON.stringify(docs, null, 2)};`,
    '',
  ].join('\n');

type SchemaNode = Readonly<Record<string, unknown>>;

const leafSchema = (bundle: StandardBundle, field: StandardProfileField): SchemaNode => {
  const bounds = (min: string, max: string): SchemaNode => ({
    ...(field.min === undefined ? {} : { [min]: field.min }),
    ...(field.max === undefined ? {} : { [max]: field.max }),
  });
  switch (field.type) {
    case 'integer':
      return { type: 'integer', ...bounds('minimum', 'maximum') };
    case 'string-set':
      return {
        type: 'array',
        items: { type: 'string', minLength: 1 },
        uniqueItems: true,
        ...bounds('minItems', 'maxItems'),
      };
    case 'reserved':
      return { type: 'string' };
    case 'codelist': {
      const values = { enum: codeListValueIds(findCodeList(bundle, field.codelist ?? '')) };
      return field.max === 1
        ? values
        : { type: 'array', items: values, uniqueItems: true, ...bounds('minItems', 'maxItems') };
    }
  }
};

type FieldTree = {
  readonly leaf?: StandardProfileField;
  readonly children: ReadonlyMap<string, FieldTree>;
};

const insertField = (
  tree: FieldTree,
  segments: readonly string[],
  field: StandardProfileField,
): FieldTree => {
  const [head, ...rest] = segments;
  if (head === undefined) {
    return { ...tree, leaf: field };
  }
  const child = tree.children.get(head) ?? { children: new Map() };
  return {
    ...tree,
    children: new Map([...tree.children, [head, insertField(child, rest, field)]]),
  };
};

const isRequired = (tree: FieldTree): boolean =>
  tree.leaf?.required === true || [...tree.children.values()].some(isRequired);

const nodeSchema = (bundle: StandardBundle, tree: FieldTree): SchemaNode => {
  if (tree.leaf !== undefined) {
    // 편집기가 hover 로 보여 주는 설명. 표준 문서 5장의 뜻과 예를 그대로 싣는다.
    return {
      description: `${tree.leaf.description} (예: ${tree.leaf.example})`,
      ...leafSchema(bundle, tree.leaf),
    };
  }
  const entries = [...tree.children.entries()];
  const required = entries.filter(([, child]) => isRequired(child)).map(([name]) => name);
  return {
    type: 'object',
    properties: Object.fromEntries(
      entries.map(([name, child]) => [name, nodeSchema(bundle, child)]),
    ),
    ...(required.length === 0 ? {} : { required }),
    patternProperties: { '^x-': {} },
    additionalProperties: false,
  };
};

const domainTree = (profile: StandardProfile): FieldTree =>
  profile.fields.reduce<FieldTree>(
    (tree, field) => insertField(tree, field.path.split('.').slice(1), field),
    { children: new Map() },
  );

/** 생성물 디렉토리 이름(`standard-0.1`). patch 가 0 이면 계열 표기, 아니면 전체 버전이다. */
export const generatedDirName = (bundle: StandardBundle): string =>
  `standard-${bundle.version.endsWith('.0') ? bundle.series : bundle.version}`;

/** kind 하나의 합성 스키마. 문법 v1 에 kind, standard 를 고정하고 domain 을 프로필로 바꾼다. */
export const renderKindSchema = (
  grammar: JsonSchemaDocument,
  bundle: StandardBundle,
  profile: StandardProfile,
): JsonSchemaDocument => {
  const tree = domainTree(profile);
  const properties = grammar.properties as SchemaNode;
  const required = grammar.required as readonly string[];
  return {
    ...grammar,
    $id: `${GENERATED_SCHEMA_BASE}${generatedDirName(bundle)}/${profile.kind}.schema.json`,
    title: `${bundle.title} (${bundle.version}, ${bundle.status}) — ${profile.kind}`,
    properties: {
      ...properties,
      kind: { const: profile.kind },
      standard: { const: bundle.series },
      domain: nodeSchema(bundle, tree),
    },
    required: isRequired(tree) ? [...required, 'domain'] : required,
  };
};

const cell = (value: string | number | undefined): string =>
  value === undefined ? '' : String(value).replaceAll('|', '\\|');

const countOf = (field: StandardProfileField): string =>
  field.min === undefined && field.max === undefined ? '' : `${cell(field.min)}~${cell(field.max)}`;

/** kind 하나의 필드 레퍼런스 표(md). */
export const renderKindReference = (bundle: StandardBundle, profile: StandardProfile): string =>
  [
    MD_BANNER,
    '',
    `# ${profile.kind} — 표준 ${bundle.version} (${bundle.status})`,
    '',
    '| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...profile.fields.map(
      (field) =>
        `| \`${field.path}\` | ${field.type} | ${field.required ? '예' : '아니오'} | ${
          field.codelist === undefined ? '' : `[${field.codelist}](codelist-${field.codelist}.md)`
        } | ${countOf(field)} | ${cell(field.description)} | ${cell(field.why)} | \`${cell(field.example)}\` |`,
    ),
    '',
    `입출력 \`cat\` 필드의 \`codelist\` 참조: ${profile.catCodelist ? '허용' : '불가'}`,
    '',
  ].join('\n');

const deprecationOf = (value: StandardCodeList['values'][number]): string =>
  value.deprecated === undefined
    ? ''
    : [
        `폐기(${value.deprecated.since ?? ''})`,
        value.deprecated.replacedBy === undefined ? '' : `대체 \`${value.deprecated.replacedBy}\``,
        cell(value.deprecated.note),
      ]
        .filter((part) => part.length > 0)
        .join(', ');

/** 코드 목록 하나의 값 표(md). */
export const renderCodeListReference = (bundle: StandardBundle, list: StandardCodeList): string =>
  [
    MD_BANNER,
    '',
    `# ${list.id} — ${cell(list.title)} (표준 ${bundle.version})`,
    '',
    ...(list.description === undefined ? [] : [cell(list.description), '']),
    '| id | 이름 | 설명 | since | 폐기 |',
    '| --- | --- | --- | --- | --- |',
    ...list.values.map(
      (value) =>
        `| \`${value.id}\` | ${cell(value.name)} | ${cell(value.description)} | ${value.since} | ${deprecationOf(value)} |`,
    ),
    '',
  ].join('\n');

/** 번들 하나가 만드는 `generated/` 아래 파일(상대 경로 → 본문). */
export const renderGeneratedFiles = (
  grammar: JsonSchemaDocument,
  bundle: StandardBundle,
): ReadonlyMap<string, string> => {
  const dir = generatedDirName(bundle);
  return new Map([
    ...bundle.profiles.map(
      (profile) =>
        [
          `${dir}/${profile.kind}.schema.json`,
          `${JSON.stringify(renderKindSchema(grammar, bundle, profile), null, 2)}\n`,
        ] as const,
    ),
    ...bundle.profiles.map(
      (profile) =>
        [`${dir}/reference/${profile.kind}.md`, renderKindReference(bundle, profile)] as const,
    ),
    ...bundle.codelists.map(
      (list) =>
        [`${dir}/reference/codelist-${list.id}.md`, renderCodeListReference(bundle, list)] as const,
    ),
  ]);
};
