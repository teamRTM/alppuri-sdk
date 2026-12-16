// SPDX-License-Identifier: Apache-2.0
/**
 * JSON Schema → TypeScript 타입 생성기(순수 함수).
 *
 * 스키마가 정본이고 `src/types.ts` 는 그 생성물이다. drift 테스트가 이 함수의 출력과 커밋된
 * 파일을 바이트 단위로 비교하므로, 스키마만 고치고 타입을 안 고치면 테스트가 실패한다.
 * 외부 생성기를 쓰지 않는 이유는 두 가지다 — 이 패키지의 런타임/개발 의존을 최소로 두고,
 * 출력이 서식기 버전에 흔들리지 않게(바이트 동일 비교가 성립하게) 하기 위해서다.
 *
 * 지원 어휘는 이 리포의 스키마가 실제로 쓰는 부분집합이다: `type`(object, array, string, number,
 * integer, boolean, null), `properties`/`required`, `items`, `enum`, `const`, `$ref`,
 * `oneOf`/`anyOf`, `allOf`, `$defs`. 판정만 하고 타입에 흔적이 없는 어휘(`if`/`then`, `pattern`,
 * `minLength` 등)는 무시한다. 부분집합을 벗어난 스키마가 들어오면 조용히 넘기지 않고 예외를 던진다.
 */
import type { JsonSchemaDocument, SchemaRegistryEntry } from './schemas.js';
import { loadSchemaFile, SCHEMA_REGISTRY } from './schemas.js';

/** 생성 대상 1건: 타입 이름과 스키마 문서. */
export type TypeGenSource = {
  readonly typeName: string;
  readonly document: JsonSchemaDocument;
};

export type TypeGenErrorCode = 'unsupported_schema' | 'unknown_ref';

export class TypeGenError extends Error {
  readonly code: TypeGenErrorCode;

  constructor(code: TypeGenErrorCode, message: string) {
    super(message);
    this.name = 'TypeGenError';
    this.code = code;
  }
}

const BANNER = `// SPDX-License-Identifier: Apache-2.0
/**
 * 이 파일은 생성물이다 — 손으로 고치지 않는다.
 *
 * 정본: \`packages/standards/schemas/**\`
 * 생성: \`pnpm --filter @alppuri/standards gen:types\`
 * 스키마를 고치면 같은 커밋에서 이 파일을 다시 생성한다(drift 테스트가 강제한다).
 */
`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const pascalCase = (name: string): string =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter((part) => part.length > 0)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join('');

const quote = (value: unknown): string =>
  typeof value === 'string' ? `'${value.replace(/'/g, "\\'")}'` : JSON.stringify(value);

const PRIMITIVES: Readonly<Record<string, string>> = {
  string: 'string',
  number: 'number',
  integer: 'number',
  boolean: 'boolean',
  null: 'null',
};

/** 렌더링 문맥: 현재 스키마의 타입 이름과 전체 소스 목록(외부 `$ref` 해소용). */
type Context = {
  readonly typeName: string;
  readonly document: JsonSchemaDocument;
  readonly sources: readonly TypeGenSource[];
};

const localRefName = (context: Context, pointer: string): string => {
  const key = pointer.slice('#/$defs/'.length);
  if (!pointer.startsWith('#/$defs/') || key.length === 0) {
    throw new TypeGenError('unknown_ref', `지원하지 않는 내부 참조: ${pointer}`);
  }
  return `${context.typeName}${pascalCase(key)}`;
};

const refTypeName = (context: Context, ref: string): string => {
  if (ref.startsWith('#')) {
    return localRefName(context, ref);
  }
  // 참조 해소 실패를 그대로 흘리지 않는다 — 원본 예외 문장 대신 사유 코드와 참조만 남긴다.
  const resolved = URL.parse(ref, context.document.$id)?.href;
  const target = context.sources.find((source) => source.document.$id === resolved);
  if (target === undefined) {
    throw new TypeGenError('unknown_ref', `레지스트리에 없는 외부 참조: ${ref}`);
  }
  return target.typeName;
};

/** 유니온과 교차는 배열 원소로 쓸 때 괄호가 필요하다. */
const parenthesize = (rendered: string): string =>
  rendered.includes(' | ') || rendered.includes(' & ') ? `(${rendered})` : rendered;

/** 타입에 흔적을 남기는 어휘가 하나도 없는 subschema(순수 판정 조건)인지. */
const isConstraintOnly = (schema: Record<string, unknown>): boolean =>
  schema.type === undefined &&
  schema.$ref === undefined &&
  schema.properties === undefined &&
  schema.enum === undefined &&
  schema.const === undefined &&
  schema.oneOf === undefined &&
  schema.anyOf === undefined &&
  schema.allOf === undefined;

/**
 * 서식기 폭(`.prettierrc.json` 의 `printWidth`)을 넘는 유니온은 서식기와 같은 모양으로 접는다.
 * 생성물도 `format:check` 를 통과해야 하고, 서식기가 다시 손대면 바이트 동일 비교가 깨진다.
 */
const PRINT_WIDTH = 100;

const statement = (prefix: string, rendered: string, indent: string): string => {
  const oneLine = `${prefix}${rendered};`;
  if (oneLine.length <= PRINT_WIDTH || rendered.includes('\n') || !rendered.includes(' | ')) {
    return oneLine;
  }
  const head = prefix.trimEnd();
  const continued = `${indent}  ${rendered};`;
  // 타입 별칭은 `=` 다음 줄에 유니온을 한 줄로 붙이는 쪽을 먼저 시도한다(서식기와 같은 순서).
  if (prefix.endsWith('= ') && continued.length <= PRINT_WIDTH) {
    return `${head}\n${continued}`;
  }
  const members = rendered
    .split(' | ')
    .map((member) => `${indent}  | ${member}`)
    .join('\n');
  return `${head}\n${members};`;
};

const renderObject = (
  schema: Record<string, unknown>,
  context: Context,
  indent: string,
): string => {
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const inner = `${indent}  `;
  const lines = Object.entries(properties).flatMap(([name, child]) => {
    const optional = required.includes(name) ? '' : '?';
    const doc =
      isRecord(child) && typeof child.description === 'string'
        ? [`${inner}/** ${child.description} */`]
        : [];
    return [
      ...doc,
      statement(`${inner}readonly ${name}${optional}: `, render(child, context, inner), inner),
    ];
  });
  if (lines.length === 0) {
    return 'Readonly<Record<string, unknown>>';
  }
  return `{\n${lines.join('\n')}\n${indent}}`;
};

/**
 * `allOf` 가 전부 `if`/`then: { $ref }`(else 없음) 갈래이면 판별 유니온이다 — 갈래를 먼저 고르고
 * 그 갈래 규칙만 보게 하려고 `oneOf` 대신 쓴 모양이라 타입은 `then` 참조들의 유니온이다.
 */
const branchTargets = (schema: Record<string, unknown>): readonly unknown[] | undefined => {
  const branches = Array.isArray(schema.allOf) ? schema.allOf : [];
  const targetOf = (member: unknown): unknown =>
    isRecord(member) && member.if !== undefined && member.else === undefined
      ? member.then
      : undefined;
  const targets = branches.map(targetOf);
  return targets.length > 0 && targets.every((target) => isRecord(target) && '$ref' in target)
    ? targets
    : undefined;
};

const renderComposition = (
  schema: Record<string, unknown>,
  context: Context,
  indent: string,
): string | undefined => {
  const union = schema.oneOf ?? schema.anyOf ?? branchTargets(schema);
  if (Array.isArray(union)) {
    return union.map((member) => render(member, context, indent)).join(' | ');
  }
  if (Array.isArray(schema.allOf)) {
    const members = schema.allOf
      .filter((member) => !(isRecord(member) && isConstraintOnly(member)))
      .map((member) => render(member, context, indent));
    const own = schema.properties === undefined ? [] : [renderObject(schema, context, indent)];
    const parts = [...members, ...own];
    if (parts.length > 0) {
      return parts.join(' & ');
    }
  }
  return undefined;
};

/** subschema 하나를 TypeScript 타입 표현으로 만든다. */
const render = (value: unknown, context: Context, indent: string): string => {
  if (!isRecord(value)) {
    throw new TypeGenError('unsupported_schema', `subschema 가 객체가 아니다: ${String(value)}`);
  }
  if (typeof value.$ref === 'string') {
    return refTypeName(context, value.$ref);
  }
  if (value.const !== undefined) {
    return quote(value.const);
  }
  if (Array.isArray(value.enum)) {
    return value.enum.map(quote).join(' | ');
  }
  const composed = renderComposition(value, context, indent);
  if (composed !== undefined) {
    return composed;
  }
  // 값을 열어 둔 subschema(설명만 있음)는 `unknown` 이다 — 선언 문법 v1 의 `domain` 값처럼
  // 틀만 문법이 보고 뜻은 다른 층(표준)이 보는 자리다.
  if (isConstraintOnly(value)) {
    return 'unknown';
  }
  if (Array.isArray(value.type)) {
    return value.type.map((type) => render({ ...value, type }, context, indent)).join(' | ');
  }
  if (value.type === 'object') {
    return renderObject(value, context, indent);
  }
  if (value.type === 'array') {
    return `readonly ${parenthesize(render(value.items, context, indent))}[]`;
  }
  const primitive = typeof value.type === 'string' ? PRIMITIVES[value.type] : undefined;
  if (primitive === undefined) {
    throw new TypeGenError('unsupported_schema', `지원하지 않는 type: ${String(value.type)}`);
  }
  return primitive;
};

const docComment = (schema: Record<string, unknown>): string => {
  const parts = [schema.title, schema.description].filter(
    (part): part is string => typeof part === 'string',
  );
  return parts.length === 0 ? '' : `/** ${parts.join(' — ')} */\n`;
};

const renderDeclaration = (
  name: string,
  schema: Record<string, unknown>,
  context: Context,
): string =>
  `${docComment(schema)}${statement(`export type ${name} = `, render(schema, context, ''), '')}\n`;

/** 스키마 목록 전체를 `src/types.ts` 본문으로 만든다. */
export const generateTypesSource = (sources: readonly TypeGenSource[]): string => {
  const blocks = sources.flatMap((source) => {
    const context: Context = { typeName: source.typeName, document: source.document, sources };
    const document = source.document as Record<string, unknown>;
    const defs = isRecord(document.$defs) ? document.$defs : {};
    return [
      renderDeclaration(source.typeName, document, context),
      ...Object.entries(defs).map(([key, def]) => {
        if (!isRecord(def)) {
          throw new TypeGenError('unsupported_schema', `$defs.${key} 가 객체가 아니다`);
        }
        return renderDeclaration(`${source.typeName}${pascalCase(key)}`, def, context);
      }),
    ];
  });
  return `${BANNER}\n${blocks.join('\n')}`;
};

/** 레지스트리 항목을 생성 입력으로 바꾼다. */
export const typeGenSources = (
  entries: readonly SchemaRegistryEntry[] = SCHEMA_REGISTRY,
): readonly TypeGenSource[] =>
  entries.map((entry) => ({ typeName: entry.typeName, document: loadSchemaFile(entry.path) }));

/** 레지스트리 전체로 `src/types.ts` 본문을 만든다(생성기 CLI 와 drift 테스트가 같이 쓴다). */
export const generateTypesFromRegistry = (): string => generateTypesSource(typeGenSources());
