// SPDX-License-Identifier: Apache-2.0
/**
 * 스키마 레지스트리 — `schemas/**` 의 JSON Schema 문서를 `$id` 기준 맵으로 노출한다.
 *
 * 스키마 본문은 JSON 파일이 정본이다(TS 로 옮겨 적지 않는다). 그래야 이 패키지를 쓰지 않는
 * 검증기(다른 언어)도 같은 파일을 그대로 읽는다.
 * `$id` 는 식별자이지 다운로드 주소가 아니다 — 검증기는 이 레지스트리로 전 스키마를 로컬 등록한 뒤
 * 컴파일하고 원격 조회를 하지 않는다.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** JSON Schema 문서 1건. 본문 키는 스키마 어휘라 열어 두고 `$id` 만 계약으로 고정한다. */
export type JsonSchemaDocument = {
  readonly $id: string;
  readonly [key: string]: unknown;
};

/** 스키마의 역할. `common` 은 다른 스키마가 `$ref` 로 쓰는 조각, `declaration` 은 정본 선언 형식. */
export type SchemaKind = 'common' | 'declaration';

/** 레지스트리 항목 1건. */
export type SchemaRegistryEntry = {
  readonly $id: string;
  /** `schemas/` 기준 상대 경로. */
  readonly path: string;
  /** 생성 타입 이름(`src/types.ts`). */
  readonly typeName: string;
  readonly kind: SchemaKind;
};

/** 레지스트리 오류 사유. 메시지에 파일 본문을 담지 않고 사유와 경로만 남긴다. */
export type SchemaRegistryErrorCode =
  'registry_malformed' | 'registry_entry_malformed' | 'schema_path_rejected' | 'schema_id_mismatch';

export class SchemaRegistryError extends Error {
  readonly code: SchemaRegistryErrorCode;

  constructor(code: SchemaRegistryErrorCode, message: string) {
    super(message);
    this.name = 'SchemaRegistryError';
    this.code = code;
  }
}

const SCHEMAS_DIR_URL = new URL('../schemas/', import.meta.url);
const REGISTRY_PATH = 'index.json';
const SCHEMA_KINDS: readonly SchemaKind[] = ['common', 'declaration'];

/**
 * 허용 경로 형식. `..` 과 절대 경로를 형식으로 배제한다 — 경로는 레지스트리가 주지만
 * 호출자가 임의 문자열을 넣을 수 있는 표면이므로 여기서 한 번 닫는다.
 */
const SCHEMA_PATH_PATTERN = /^[a-z0-9-]+(?:\/[a-z0-9-]+)*\.schema\.json$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const parseEntry = (value: unknown, index: number): SchemaRegistryEntry => {
  if (!isRecord(value)) {
    throw new SchemaRegistryError(
      'registry_entry_malformed',
      `레지스트리 ${index}번 항목이 객체가 아니다`,
    );
  }
  const { $id, path, typeName, kind } = value;
  if (!isNonEmptyString($id) || !isNonEmptyString(path) || !isNonEmptyString(typeName)) {
    throw new SchemaRegistryError(
      'registry_entry_malformed',
      `레지스트리 ${index}번 항목에 $id, path, typeName 중 빠진 값이 있다`,
    );
  }
  if (!SCHEMA_KINDS.includes(kind as SchemaKind)) {
    throw new SchemaRegistryError(
      'registry_entry_malformed',
      `레지스트리 ${index}번 항목의 kind 가 ${SCHEMA_KINDS.join(', ')} 중 하나가 아니다`,
    );
  }
  return { $id, path, typeName, kind: kind as SchemaKind };
};

/** 레지스트리 JSON 본문을 항목 배열로 파싱한다(순수 함수 — 경계 입력 검증 포함). */
export const parseSchemaRegistry = (text: string): readonly SchemaRegistryEntry[] => {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.schemas) || parsed.schemas.length === 0) {
    throw new SchemaRegistryError('registry_malformed', 'schemas 배열이 없거나 비어 있다');
  }
  return parsed.schemas.map(parseEntry);
};

/** `schemas/` 디렉토리의 절대 경로. */
export const schemasDirectory = (): string => fileURLToPath(SCHEMAS_DIR_URL);

/** `schemas/` 기준 상대 경로로 스키마 1건을 읽는다. */
export const loadSchemaFile = (relativePath: string): JsonSchemaDocument => {
  if (!SCHEMA_PATH_PATTERN.test(relativePath)) {
    throw new SchemaRegistryError(
      'schema_path_rejected',
      `허용되지 않는 스키마 경로 형식: ${relativePath}`,
    );
  }
  const parsed: unknown = JSON.parse(readFileSync(new URL(relativePath, SCHEMAS_DIR_URL), 'utf8'));
  if (!isRecord(parsed) || !isNonEmptyString(parsed.$id)) {
    throw new SchemaRegistryError(
      'registry_entry_malformed',
      `$id 가 없는 스키마: ${relativePath}`,
    );
  }
  return parsed as JsonSchemaDocument;
};

/** 레지스트리 순서 그대로의 스키마 항목 목록. */
export const SCHEMA_REGISTRY: readonly SchemaRegistryEntry[] = parseSchemaRegistry(
  readFileSync(new URL(REGISTRY_PATH, SCHEMAS_DIR_URL), 'utf8'),
);

/** 등록된 스키마 `$id` 목록(레지스트리 순서). */
export const STANDARD_SCHEMA_IDS: readonly string[] = SCHEMA_REGISTRY.map((entry) => entry.$id);

/** 레지스트리 항목을 `$id` 로 찾는다. 없으면 `undefined`. */
export const findSchemaEntry = ($id: string): SchemaRegistryEntry | undefined =>
  SCHEMA_REGISTRY.find((entry) => entry.$id === $id);

/** 레지스트리가 선언한 `$id` 와 파일이 담은 `$id` 가 어긋난 항목을 모은다(순수 함수). */
export const collectSchemaIdMismatches = (
  entries: readonly SchemaRegistryEntry[],
  documents: readonly JsonSchemaDocument[],
): readonly string[] =>
  entries.flatMap((entry, index) => {
    const actual = documents[index]?.$id;
    return actual === entry.$id
      ? []
      : [`${entry.path}: 레지스트리 ${entry.$id} vs 파일 ${actual ?? '없음'}`];
  });

/** 전 스키마를 레지스트리 순서로 읽는다. 레지스트리와 파일의 `$id` 가 어긋나면 예외. */
export const loadAllSchemas = (): readonly JsonSchemaDocument[] => {
  const documents = SCHEMA_REGISTRY.map((entry) => loadSchemaFile(entry.path));
  const mismatches = collectSchemaIdMismatches(SCHEMA_REGISTRY, documents);
  if (mismatches.length > 0) {
    throw new SchemaRegistryError('schema_id_mismatch', `$id 불일치: ${mismatches.join(' / ')}`);
  }
  return documents;
};

/** `$id` → 스키마 문서 맵. */
export const loadSchemaMap = (): ReadonlyMap<string, JsonSchemaDocument> =>
  new Map(loadAllSchemas().map((document) => [document.$id, document]));
