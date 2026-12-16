// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

import type { JsonSchemaDocument, SchemaRegistryEntry } from '../src/schemas.js';
import {
  collectSchemaIdMismatches,
  findSchemaEntry,
  loadAllSchemas,
  loadSchemaFile,
  loadSchemaMap,
  parseSchemaRegistry,
  SCHEMA_REGISTRY,
  schemasDirectory,
  SchemaRegistryError,
  STANDARD_SCHEMA_IDS,
} from '../src/schemas.js';
import { STANDARD_VERSION, STANDARD_VERSION_PATTERN } from '../src/version.js';

const BASE_URI = `https://standards.rtm.ai/alppuri/${STANDARD_VERSION}/`;

/** 2020-12 메타스키마 + strict 모드. 로거 호출은 그 자체가 실패 신호다(경고 0 요건). */
const strictAjv = (): { readonly ajv: Ajv2020; readonly logged: readonly string[] } => {
  const logged: string[] = [];
  const record =
    (level: string) =>
    (...args: readonly unknown[]): void => {
      logged.push(`${level}: ${args.map((arg) => String(arg)).join(' ')}`);
    };
  const ajv = new Ajv2020({
    strict: true,
    allErrors: true,
    logger: { log: record('log'), warn: record('warn'), error: record('error') },
  });
  return { ajv, logged };
};

/** 스키마 문서에서 외부(다른 파일) `$ref` 를 전부 걷어낸다. */
const externalRefs = (value: unknown): readonly string[] => {
  if (Array.isArray(value)) {
    return value.flatMap(externalRefs);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.flatMap(([key, child]) =>
    key === '$ref' && typeof child === 'string' && !child.startsWith('#')
      ? [child]
      : externalRefs(child),
  );
};

describe('스키마 레지스트리', () => {
  const documents = loadAllSchemas();

  it('레지스트리와 파일의 $id 가 일치하고 선언 스키마 6종이 등록돼 있다', () => {
    expect(collectSchemaIdMismatches(SCHEMA_REGISTRY, documents)).toEqual([]);
    expect(
      SCHEMA_REGISTRY.filter((entry) => entry.kind === 'declaration').map((e) => e.typeName),
    ).toEqual([
      'ModelManifest',
      'ModuleManifest',
      'Envelope',
      'FunctionDeclaration',
      'ManifestV0',
      'ManifestV1',
    ]);
    expect(STANDARD_SCHEMA_IDS).toHaveLength(SCHEMA_REGISTRY.length);
    expect(new Set(STANDARD_SCHEMA_IDS).size).toBe(STANDARD_SCHEMA_IDS.length);
  });

  it('모든 $id 가 규격 버전을 담은 base URI 아래에 있다 (버전 축이 어긋나지 않는다)', () => {
    expect(STANDARD_VERSION).toMatch(STANDARD_VERSION_PATTERN);
    expect(STANDARD_SCHEMA_IDS.filter((id) => !id.startsWith(BASE_URI))).toEqual([]);
  });

  it('모든 스키마가 2020-12 메타스키마를 선언한다', () => {
    expect(
      documents.filter((doc) => doc.$schema !== 'https://json-schema.org/draft/2020-12/schema'),
    ).toEqual([]);
  });

  it('외부 $ref 대상이 전부 레지스트리 안이다 (원격 조회가 필요한 참조 0건)', () => {
    const unresolved = documents.flatMap((doc) =>
      externalRefs(doc)
        .map((ref) => new URL(ref, doc.$id).href)
        .filter((resolved) => findSchemaEntry(resolved) === undefined),
    );

    expect(unresolved).toEqual([]);
  });

  it('$id 로 스키마 맵을 만들고, 없는 $id 는 undefined 다', () => {
    const map = loadSchemaMap();

    expect(map.size).toBe(SCHEMA_REGISTRY.length);
    expect(map.get(`${BASE_URI}envelope.schema.json`)?.title).toBe('데이터 봉투 (envelope)');
    expect(findSchemaEntry(`${BASE_URI}nope.schema.json`)).toBeUndefined();
  });

  it('schemas 디렉토리에서 레지스트리 파일을 읽을 수 있다', () => {
    const registryText = readFileSync(`${schemasDirectory()}index.json`, 'utf8');

    expect(parseSchemaRegistry(registryText)).toEqual(SCHEMA_REGISTRY);
  });
});

describe('ajv strict 컴파일', () => {
  it('전 스키마가 strict 모드에서 경고 0으로 컴파일된다', () => {
    const { ajv, logged } = strictAjv();
    const documents = loadAllSchemas();

    for (const document of documents) {
      ajv.addSchema(document);
    }
    const compiled = documents.map((document) => ajv.getSchema(document.$id));

    expect(logged).toEqual([]);
    expect(compiled.filter((validate) => typeof validate !== 'function')).toEqual([]);
  });
});

describe('경계 입력 검증', () => {
  it.each([
    ['../../../etc/passwd', 'schema_path_rejected'],
    ['common/../../secret.schema.json', 'schema_path_rejected'],
    ['/absolute/model-manifest.schema.json', 'schema_path_rejected'],
    ['index.json', 'schema_path_rejected'],
  ] as const)('스키마 경로 %s 는 읽기 전에 거부한다', (path, code) => {
    expect(() => loadSchemaFile(path)).toThrowError(
      expect.objectContaining({ name: 'SchemaRegistryError', code }),
    );
  });

  it('정상 경로는 읽는다', () => {
    expect(loadSchemaFile('common/product.schema.json').$id).toBe(
      `${BASE_URI}common/product.schema.json`,
    );
  });

  it.each([
    ['{}', 'registry_malformed'],
    ['{"schemas":[]}', 'registry_malformed'],
    ['[]', 'registry_malformed'],
    ['{"schemas":["x"]}', 'registry_entry_malformed'],
    [
      '{"schemas":[{"$id":"a","path":"","typeName":"A","kind":"common"}]}',
      'registry_entry_malformed',
    ],
    [
      '{"schemas":[{"$id":"a","path":"p","typeName":"A","kind":"other"}]}',
      'registry_entry_malformed',
    ],
  ] as const)('망가진 레지스트리 %s 는 사유 코드와 함께 거부한다', (text, code) => {
    expect(() => parseSchemaRegistry(text)).toThrowError(expect.objectContaining({ code }));
  });

  it('$id 가 어긋나면 어긋난 경로를 지목한다', () => {
    const entries: readonly SchemaRegistryEntry[] = [
      { $id: 'urn:a', path: 'a.schema.json', typeName: 'A', kind: 'common' },
      { $id: 'urn:b', path: 'b.schema.json', typeName: 'B', kind: 'common' },
    ];
    const documents = [{ $id: 'urn:a' }] as readonly JsonSchemaDocument[];

    expect(collectSchemaIdMismatches(entries, documents)).toEqual([
      'b.schema.json: 레지스트리 urn:b vs 파일 없음',
    ]);
  });

  it('SchemaRegistryError 는 사유 코드를 노출한다', () => {
    const error = new SchemaRegistryError('registry_malformed', '사유');

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe('registry_malformed');
  });
});
