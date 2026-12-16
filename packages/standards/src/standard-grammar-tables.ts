// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 4장(선언 파일 구조)의 생성 표 — 순수 함수. 최상위 필드 표와 입출력 값 선언 유형 표를 문법
 * 스키마(`manifest-v1.schema.json`)에서 그린다. 명세 md 가 include 지시자로 이 표를 끼운다
 * (`<!-- alppuri:include top-level-fields -->`, `interface-field-kinds`). 손으로 쓴 필드 표는 두지 않는다
 * — 문법이 바뀌면 표가 따라온다.
 */
import type { JsonSchemaDocument } from './schemas.js';

type Node = Readonly<Record<string, unknown>>;

/** 예 칸의 원천: 표준 예제(부속서 A) 선언을 파싱한 값. */
export type ExampleDocument = {
  readonly kind: string;
  readonly name: string;
  readonly document: unknown;
};

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const nodeAt = (value: unknown): Node => (isNode(value) ? value : {});

const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** `#/$defs/이름` 참조를 한 단계 푼다. 참조가 아니면 그대로다. */
const resolve = (grammar: JsonSchemaDocument, node: Node): Node => {
  const ref = node.$ref;
  if (typeof ref !== 'string' || !ref.startsWith('#/$defs/')) {
    return node;
  }
  return nodeAt(nodeAt(grammar.$defs)[ref.slice('#/$defs/'.length)]);
};

const typeOf = (node: Node): string => {
  if (node.const !== undefined) {
    return `const \`${JSON.stringify(node.const)}\``;
  }
  if (Array.isArray(node.enum)) {
    return `enum: ${node.enum.map((value) => `\`${String(value)}\``).join(', ')}`;
  }
  if (typeof node.type === 'string') {
    return node.type;
  }
  return Array.isArray(node.oneOf) ? 'string 또는 array' : '';
};

/** 필드 이름 → 필수가 되는 kind 목록(`allOf` 의 `if kind … then required`). */
const conditionalKinds = (grammar: JsonSchemaDocument): ReadonlyMap<string, readonly string[]> => {
  const entries = (Array.isArray(grammar.allOf) ? grammar.allOf : []).flatMap((branch) => {
    const kindNode = nodeAt(nodeAt(nodeAt(nodeAt(branch).if).properties).kind);
    const kinds = Array.isArray(kindNode.enum)
      ? kindNode.enum.map(String)
      : [String(kindNode.const)];
    const required = nodeAt(nodeAt(branch).then).required;
    return (Array.isArray(required) ? required : []).map(
      (field) => [String(field), kinds] as const,
    );
  });
  return entries.reduce(
    (map, [field, kinds]) => new Map([...map, [field, [...(map.get(field) ?? []), ...kinds]]]),
    new Map<string, readonly string[]>(),
  );
};

/** 필드마다 M01(문법) 밖에 더 걸리는 규칙. 문법 스키마에는 규칙 번호가 없어 여기에 적는다. */
const EXTRA_RULES: Readonly<Record<string, string>> = {
  run: 'M02(`run.build` 파일이 있어야 한다)',
  data: 'M02(`data.files` 가 파일을 잡아야 한다)',
  examples: 'M02(가리키는 파일이 있어야 한다)',
  domain: 'M03(값과 개수는 표준 판이 본다)',
};

const ruleOf = (field: string, node: Node): string => {
  const pattern = typeof node.pattern === 'string' ? ` 형식 \`${node.pattern}\`` : '';
  const extra = Object.hasOwn(EXTRA_RULES, field) ? `, ${EXTRA_RULES[field]}` : '';
  return cell(`M01${pattern}${extra}`);
};

const requiredOf = (
  field: string,
  required: readonly unknown[],
  conditional: ReadonlyMap<string, readonly string[]>,
): string => {
  if (required.includes(field)) {
    return '예';
  }
  const kinds = conditional.get(field);
  return kinds === undefined ? '아니오' : `kind 가 ${kinds.join(', ')} 일 때`;
};

const exampleOf = (field: string, examples: readonly ExampleDocument[]): string => {
  const found = examples.find((entry) => Object.hasOwn(nodeAt(entry.document), field));
  if (found === undefined) {
    return '';
  }
  const value = nodeAt(found.document)[field];
  return typeof value === 'object' && value !== null
    ? `부속서 A 의 \`${found.kind}/${found.name}\``
    : cell(`\`${JSON.stringify(value)}\``);
};

/** 4장 최상위 필드 전수 표(필드, 타입, 필수, 뜻, 예, 검사 규칙). */
export const renderTopLevelFields = (
  grammar: JsonSchemaDocument,
  examples: readonly ExampleDocument[],
): string => {
  const required = Array.isArray(grammar.required) ? grammar.required : [];
  const conditional = conditionalKinds(grammar);
  const rows = Object.entries(nodeAt(grammar.properties)).map(([field, raw]) => {
    const node = resolve(grammar, nodeAt(raw));
    const description = typeof node.description === 'string' ? node.description : '';
    return `| \`${field}\` | ${cell(typeOf(node))} | ${requiredOf(field, required, conditional)} | ${cell(
      description,
    )} | ${exampleOf(field, examples)} | ${ruleOf(field, node)} |`;
  });
  return [
    '| 필드 | 타입 | 필수 | 뜻 | 예 | 검사 규칙 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
};

const propertyList = (node: Node, names: readonly string[]): string =>
  names
    .map((name) => {
      const description = nodeAt(nodeAt(node.properties)[name]).description;
      return typeof description === 'string' ? `\`${name}\`(${description})` : `\`${name}\``;
    })
    .join(', ');

/** 4장 입출력 값 선언 유형 표(`config.kind` 마다 뜻, 필수 속성, 선택 속성). */
export const renderInterfaceFieldKinds = (grammar: JsonSchemaDocument): string => {
  const config = nodeAt(nodeAt(grammar.$defs).ioConfig);
  const rows = (Array.isArray(config.allOf) ? config.allOf : []).map((branch) => {
    const node = resolve(grammar, nodeAt(nodeAt(branch).then));
    const kind = String(nodeAt(nodeAt(node.properties).kind).const);
    const required = (Array.isArray(node.required) ? node.required.map(String) : []).filter(
      (name) => name !== 'kind',
    );
    const optional = Object.keys(nodeAt(node.properties)).filter(
      (name) => name !== 'kind' && !required.includes(name),
    );
    return `| \`${kind}\` | ${cell(String(node.description ?? ''))} | ${cell(
      propertyList(node, required),
    )} | ${cell(propertyList(node, optional))} |`;
  });
  return ['| `kind` | 뜻 | 필수 속성 | 선택 속성 |', '| --- | --- | --- | --- |', ...rows].join(
    '\n',
  );
};
