// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검사 대상 문서 분류와 JSON 탐색 도구.
 *
 * 규칙 검사기 12개가 공유하는 최소 기반이다. 여기서 하는 일은 셋뿐이다.
 * 1. 파일 이름이 아니라 **구조**로 문서 종류를 가린다(정본 선언 이름을 쓰지 않고 올려도 잡는다).
 * 2. 문서 종류 → 표준 스키마 `$id` 대응(레지스트리에서 끌어온다 — 문자열을 두 곳에 적지 않는다).
 * 3. JSON Pointer 조립과 io-schema 필드 순회.
 *
 * 파일을 직접 읽지 않는다. `FileSource` 를 받아서 쓴다.
 */
import type { DeclaredManifestVersion } from '@alppuri/standards';
import { declaredManifestVersion, isManifestV0File, SCHEMA_REGISTRY } from '@alppuri/standards';

import type { FileSource, ScanSkip } from './ports.js';
import { attemptFileAccess } from './ports.js';
import { parseDeclarationText } from './manifest-yaml.js';

/** 검사 대상 문서 종류. 구조로 판정하고, 어느 것도 아니면 `unknown` 이다. */
export type DocumentKind =
  | 'manifest-v0'
  | 'manifest-v1'
  | 'manifest-unknown'
  | 'model-manifest'
  | 'module-manifest'
  | 'envelope'
  | 'function-declaration'
  | 'evaluation-report'
  | 'data-profile'
  | 'unknown';

export type TargetDocument = {
  readonly path: string;
  readonly kind: DocumentKind;
  readonly value: unknown;
  /** 대응 표준 스키마 `$id`. 표준 스키마가 없는 종류는 `null`. */
  readonly schemaId: string | null;
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const schemaIdFor = (typeName: string): string => {
  const entry = SCHEMA_REGISTRY.find((candidate) => candidate.typeName === typeName);
  if (entry === undefined) {
    throw new Error(`레지스트리에 없는 스키마 타입 이름: ${typeName}`);
  }
  return entry.$id;
};

/** 문서 종류 → 표준 스키마 `$id`. */
export const DOCUMENT_SCHEMA_IDS: Readonly<Record<DocumentKind, string | null>> = {
  'manifest-v0': schemaIdFor('ManifestV0'),
  'manifest-v1': schemaIdFor('ManifestV1'),
  'manifest-unknown': null,
  'model-manifest': schemaIdFor('ModelManifest'),
  'module-manifest': schemaIdFor('ModuleManifest'),
  envelope: schemaIdFor('Envelope'),
  'function-declaration': schemaIdFor('FunctionDeclaration'),
  'evaluation-report': null,
  'data-profile': null,
  unknown: null,
};

/**
 * 구조로 문서 종류를 가린다. 판정 순서가 계약이다 — 위쪽이 더 구체적이다.
 * 평가 리포트(`task` + `metrics`)는 아직 표준 스키마가 없어 구조로만 잡는다(W16 입력).
 */
export const classifyDocument = (value: unknown): DocumentKind => {
  if (!isRecord(value)) {
    return 'unknown';
  }
  if (Array.isArray(value.models)) {
    return 'module-manifest';
  }
  // `meta` 가 객체가 아니어도 봉투로 본다 — 형식이 깨진 봉투를 `unknown` 으로 흘려보내면
  // 그것이 곧 검사 우회다. 깨진 형식은 R01 이, 결합 불변식은 R02 가 판정한다.
  if (value.meta !== undefined && value.payload !== undefined) {
    return 'envelope';
  }
  if (typeof value.function_id === 'string') {
    return 'function-declaration';
  }
  if (typeof value.task === 'string' && Array.isArray(value.metrics)) {
    return 'evaluation-report';
  }
  if (typeof value.profile_id === 'string') {
    return 'data-profile';
  }
  return typeof value.model_id === 'string' ? 'model-manifest' : 'unknown';
};

const JSON_EXTENSION = '.json';

/** 선언의 YAML 형태. 루트의 이 이름만 YAML 로 읽는다(다른 `.yaml` 은 선언이 아니다). */
const MANIFEST_YAML_FILE = 'manifest.yaml';

/** 선언 문법 버전값 → 문서 종류. 모르는 버전은 대조할 스키마가 없는 종류로 따로 둔다(M01 이 거부한다). */
const MANIFEST_KIND_BY_VERSION: Readonly<Record<DeclaredManifestVersion, DocumentKind>> = {
  '0': 'manifest-v0',
  '1': 'manifest-v1',
  unknown: 'manifest-unknown',
};

/** 루트 선언(문법 버전 무관) 문서 종류. M01 이 받고 표준 규격(R01) 쪽으로는 가지 않는다. */
export const MANIFEST_DOCUMENT_KINDS: readonly DocumentKind[] =
  Object.values(MANIFEST_KIND_BY_VERSION);

/** 루트 선언 문서인가(v0, v1, 모르는 버전). */
export const isManifestDocument = (document: TargetDocument): boolean =>
  MANIFEST_DOCUMENT_KINDS.includes(document.kind);

/**
 * 경로와 본문으로 종류를 정한다. 루트 선언 파일은 구조보다 먼저 본다 — `manifest_version` 값이
 * 문법 버전을 정하고(`"0"`, `"1"`, 그 밖은 모르는 버전), 필드가 없는 `manifest.yaml` 은 선언 전용
 * 이름이라 v0 선언이며(필드가 빠졌다고 M01 이 말한다), 필드가 없는 루트 `manifest.json` 은
 * v0.1-draft 경로다.
 */
const kindOf = (path: string, value: unknown): DocumentKind => {
  if (!isManifestV0File(path)) {
    return classifyDocument(value);
  }
  const version = declaredManifestVersion(value);
  if (version !== undefined) {
    return MANIFEST_KIND_BY_VERSION[version];
  }
  return path === MANIFEST_YAML_FILE ? 'manifest-v0' : classifyDocument(value);
};

/** 검사기가 읽는 선언 경로인가 — 모든 `.json` 과 루트 `manifest.yaml`. */
const isDeclarationPath = (path: string): boolean =>
  path.endsWith(JSON_EXTENSION) || path === MANIFEST_YAML_FILE;

export type ParsedTarget = {
  readonly documents: readonly TargetDocument[];
  /** 파싱되지 않은 선언 파일(`.json`, 루트 `manifest.yaml`) 경로. 본문은 담지 않는다. */
  readonly malformed: readonly string[];
  /**
   * 읽지 못한 `.json` 파일과 그 사유. **파싱 실패(`malformed`)와 다른 갈래다** — 읽지 못한 것은
   * JSON 문법 위반이 아니므로 R01 실패로 보고하지 않고, 사각지대로 로그에 남긴다.
   */
  readonly unreadable: readonly ScanSkip[];
};

/** 읽기 실패를 값으로 받는다 — 파일 1건의 실패로 대상 전체 파싱을 중단하지 않는다. */
type JsonRead =
  | { readonly kind: 'parsed'; readonly path: string; readonly value: unknown }
  | { readonly kind: 'malformed'; readonly path: string }
  | { readonly kind: 'unreadable'; readonly path: string; readonly skip: ScanSkip };

const readJson = (files: FileSource, path: string): JsonRead => {
  const text = attemptFileAccess(() => files.read(path));
  if (!text.ok) {
    return { kind: 'unreadable', path, skip: { path, reason: text.reason } };
  }
  const parsed = parseDeclarationText(path, text.value);
  return parsed.ok ? { kind: 'parsed', path, value: parsed.value } : { kind: 'malformed', path };
};

/**
 * 대상의 `.json` 파일을 분류한다. 경로 순으로 정렬해 결정성을 보장한다.
 *
 * ⚠ **범위를 좁히지 않는다.** 서버 게이트에서 "이번 커밋이 건드린 문서" 만 보게 하면, 선언이
 * 없어 게이트가 꺼진 커밋에 위반 문서를 올린 뒤 다음 커밋에서 선언만 더하는 것으로 그 문서가
 * 영원히 판정 범위 밖이 된다(커밋 2번짜리 하드 게이트 우회). 판정 범위는 언제나 **대상 트리
 * 전체**이고, 읽지 못한 파일이 커밋을 영구히 막지 않게 하는 것은 `unreadable` 갈래의 몫이다.
 */
export const parseTargetDocuments = (files: FileSource): ParsedTarget => {
  const jsonPaths = [...files.list()].filter(isDeclarationPath).sort();
  const reads = jsonPaths.map((path) => readJson(files, path));
  return {
    documents: reads.flatMap((read) => {
      if (read.kind !== 'parsed') {
        return [];
      }
      const kind = kindOf(read.path, read.value);
      return [{ path: read.path, kind, value: read.value, schemaId: DOCUMENT_SCHEMA_IDS[kind] }];
    }),
    malformed: reads.flatMap((read) => (read.kind === 'malformed' ? [read.path] : [])),
    unreadable: reads.flatMap((read) => (read.kind === 'unreadable' ? [read.skip] : [])),
  };
};

/** RFC 6901 세그먼트 escape. */
export const escapePointerSegment = (segment: string): string =>
  segment.split('~').join('~0').split('/').join('~1');

/** RFC 6901 세그먼트 unescape. 순서가 계약이다(`~1` 먼저, 그다음 `~0`). */
export const unescapePointerSegment = (segment: string): string =>
  segment.split('~1').join('/').split('~0').join('~');

/** JSON Pointer 조립. 빈 base 는 문서 뿌리다. */
export const joinPointer = (base: string, ...segments: readonly (string | number)[]): string =>
  segments.reduce<string>(
    (accumulator, segment) =>
      `${accumulator}/${typeof segment === 'number' ? String(segment) : escapePointerSegment(segment)}`,
    base,
  );

/** JSON Pointer 로 값을 꺼낸다. 경로가 없으면 `undefined`. */
export const pointerValue = (data: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(unescapePointerSegment)
    .reduce<unknown>((accumulator, segment) => {
      if (isRecord(accumulator)) {
        return accumulator[segment];
      }
      return Array.isArray(accumulator) ? accumulator[Number(segment)] : undefined;
    }, data);

export type ModelBody = {
  /** 문서 안에서 이 모델 본문이 놓인 위치. 모델 매니페스트는 뿌리(빈 문자열)다. */
  readonly pointer: string;
  readonly body: Record<string, unknown>;
};

/**
 * 문서에서 모델 선언 본문을 꺼낸다.
 * 모델 매니페스트는 1건(뿌리), 모듈 매니페스트는 `models[]` 각 항목이다.
 */
export const modelBodies = (document: TargetDocument): readonly ModelBody[] => {
  if (document.kind === 'model-manifest' && isRecord(document.value)) {
    return [{ pointer: '', body: document.value }];
  }
  if (document.kind !== 'module-manifest' || !isRecord(document.value)) {
    return [];
  }
  const models = document.value.models;
  return Array.isArray(models)
    ? models.flatMap((model, index) =>
        isRecord(model) ? [{ pointer: joinPointer('', 'models', index), body: model }] : [],
      )
    : [];
};

export type EnvelopeView = {
  readonly path: string;
  readonly meta: Record<string, unknown>;
};

/** 봉투 문서에서 meta 블록을 꺼낸다. meta 가 객체가 아닌 봉투는 여기서 빠진다(R01, R02 소관). */
export const envelopeViews = (documents: readonly TargetDocument[]): readonly EnvelopeView[] =>
  documents.flatMap((document) => {
    if (document.kind !== 'envelope' || !isRecord(document.value)) {
      return [];
    }
    const meta = document.value.meta;
    return isRecord(meta) ? [{ path: document.path, meta }] : [];
  });

/** `{model_id, version}` 형태 항목만 걸러 낸다(lineage, processing 공용). */
export type IdVersionEntry = {
  readonly index: number;
  readonly id: string;
  readonly version: string;
};

/** meta 배열 필드에서 `<idKey>` 와 `version` 을 갖춘 항목을 뽑는다. 인덱스를 보존한다. */
export const idVersionEntries = (value: unknown, idKey: string): readonly IdVersionEntry[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry, index) => {
    if (!isRecord(entry)) {
      return [];
    }
    const id = entry[idKey];
    const version = entry.version;
    return typeof id === 'string' && typeof version === 'string' ? [{ index, id, version }] : [];
  });
};

export type IoLeafField = {
  readonly pointer: string;
  readonly name: string;
  readonly config: Record<string, unknown>;
};

/** io-schema 의 값 필드(config 보유)를 중첩까지 훑는다. 그룹 필드는 내려간다. */
export const ioLeafFields = (io: unknown, basePointer: string): readonly IoLeafField[] => {
  if (!isRecord(io) || !Array.isArray(io.fields)) {
    return [];
  }
  const fieldsPointer = joinPointer(basePointer, 'fields');
  return io.fields.flatMap((field, index) => {
    if (!isRecord(field)) {
      return [];
    }
    const pointer = joinPointer(fieldsPointer, index);
    if (isRecord(field.config)) {
      return typeof field.name === 'string'
        ? [{ pointer, name: field.name, config: field.config }]
        : [];
    }
    return ioLeafFields(field, pointer);
  });
};

/** io-schema 의 필드 이름 전부(중첩 그룹 이름 포함). */
export const ioFieldNames = (io: unknown): readonly string[] => {
  if (!isRecord(io) || !Array.isArray(io.fields)) {
    return [];
  }
  return io.fields.flatMap((field) =>
    isRecord(field)
      ? [...(typeof field.name === 'string' ? [field.name] : []), ...ioFieldNames(field)]
      : [],
  );
};
