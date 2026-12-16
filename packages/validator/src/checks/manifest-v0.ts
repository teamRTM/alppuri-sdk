// SPDX-License-Identifier: AGPL-3.0-only
/**
 * M01 — 선언 문법(v0, v1), M04 — 표준 미선언.
 *
 * M01 은 다섯 갈래를 받는다. 어느 것이든 "repo 루트 선언이 선언 문법을 지키지 않았다"이고,
 * **문법 버전과 무관한 한 경로다** — 버전별로 다른 것은 대조할 스키마 id 뿐이다.
 * 1. 루트에 `manifest.yaml` 과 `manifest.json` 이 **함께** 있다(어느 쪽이 정본인지 정할 수 없다).
 * 2. 루트 선언이 파싱되지 않았다(깨진 YAML, 깨진 JSON). **"선언 없음"으로 접지 않는다** — 접으면
 *    깨진 선언 하나로 선언 필수 정책과 문법 검사를 동시에 빠져나간다.
 * 3. `manifest_version` 이 검증기가 아는 값(`"0"`, `"1"`)이 아니다(`unknown-manifest-version`).
 *    대조할 스키마가 없으니 이 한 건만 싣는다(repo 대조도 하지 않는다 — 한 원인을 두 번 말하지 않는다).
 * 4. 문법(JSON Schema) 위반. 첫 오류 1건만 싣고 `pointer` 는 그 위치다(필수 필드 누락과 닫힌
 *    최상위의 오타는 그 필드 이름까지 붙인다).
 * 5. 문법 v1 을 지켰지만 표준 참조가 틀렸다 — `standard` 가 검증기에 없는 표준 버전이거나
 *    (`unknown-standard-version`), 입출력 `cat` 의 `codelist` 가 그 버전에 없는 코드 목록이다
 *    (`unknown-codelist`). 문법 위반이 있으면 보지 않는다(한 원인을 두 번 말하지 않는다).
 * 6. 문법은 지켰지만 repo 와 맞지 않는다 — `kind` 가 repo 종류와 다르거나, 적힌 `owner` 가 repo
 *    namespace 와 다르다. repo 종류와 namespace 는 호출자가 줄 때만 본다(로컬 SDK 는 모른다).
 *
 * 7. 선언 필수 org 의 선언 문법 v0 — v0 을 은퇴시키는 표준 번들(`retires_manifest_v0`)이 published 가 되면
 *    그 org 의 v0 선언은 `/manifest_version` 으로 거부된다(`manifest-v0-retired`, 결정 5). 선언 필수 여부는
 *    호출자(허브)가 org 설정에서 읽어 줄 때만 본다 — 로컬 SDK 와 일반 사용자의 v0 은 참고(M04) 그대로다.
 *
 * M04 는 참고(info)다. v0 선언은 따르는 표준 버전을 밝히지 않는다는 한 줄이고 verdict 는 바꾸지 않는다.
 */
import type { RepoKind, StandardBundle } from '@alppuri/standards';
import {
  artifactRepoKind,
  declaredManifestVersion,
  findCodeList,
  isManifestV0File,
  MANIFEST_FILES,
  MANIFEST_VERSION_FIELD,
  manifestV0RetiredBy,
  resolveStandardBundle,
  STANDARD_BUNDLES,
} from '@alppuri/standards';

import type { TargetDocument } from '../documents.js';
import { isManifestDocument, isRecord } from '../documents.js';
import type { Finding } from '../findings.js';
import { makeFinding } from '../findings.js';
import type { SchemaValidator } from './schema-check.js';
import { standardSchemaValidator } from './schema-check.js';

export type ManifestV0Input = {
  readonly paths: readonly string[];
  readonly documents: readonly TargetDocument[];
  readonly malformed: readonly string[];
  /** 대상 repo 의 종류. 미주입이면 kind 대조를 하지 않는다. */
  readonly repoKind?: RepoKind;
  /** 대상 repo 의 namespace. 미주입이면 owner 대조를 하지 않는다. */
  readonly namespace?: string;
  /**
   * 소유 org 가 "선언 필수" 인가(설정, 허브만 안다). `true` 일 때만 v0 은퇴를 판정한다 —
   * 값은 repo 행의 소유 org 설정에서 와야 한다(선언에서 읽으면 항등이다).
   */
  readonly declarationRequired?: boolean;
};

/** 루트 선언 문서들(문법 버전 무관, 보통 0 또는 1건). */
export const manifestDocuments = (
  documents: readonly TargetDocument[],
): readonly TargetDocument[] => documents.filter(isManifestDocument);

/** 이름이 v0 일 때 만든 별칭 — 문법 버전과 무관하게 루트 선언 전부다. */
export const manifestV0Documents = manifestDocuments;

/** 두 이름이 함께 있으면 어느 쪽이 정본인지 정할 수 없다(문법 버전과 무관하다). */
const duplicateDeclaration = (input: ManifestV0Input): readonly Finding[] =>
  MANIFEST_FILES.every((name) => input.paths.includes(name))
    ? [makeFinding('M01', 'fail', { path: '', detail: { kind: 'manifest-duplicate' } })]
    : [];

const parseFailures = (input: ManifestV0Input): readonly Finding[] =>
  input.malformed
    .filter(isManifestV0File)
    .map((path) => makeFinding('M01', 'fail', { path, detail: { kind: 'manifest-parse-error' } }));

/** 검증기가 모르는 문법 버전. 값은 싣지 않고 위치만 남긴다. */
const unknownVersion = (document: TargetDocument): Finding =>
  makeFinding('M01', 'fail', {
    path: document.path,
    pointer: `/${MANIFEST_VERSION_FIELD}`,
    detail: { kind: 'unknown-manifest-version' },
  });

/** 첫 문법 오류 1건. 필수 누락과 닫힌 최상위의 여분 필드는 그 필드 이름까지 pointer 에 붙인다. */
const grammarFailure = (
  document: TargetDocument,
  validator: SchemaValidator,
): readonly Finding[] => {
  if (document.schemaId === null) {
    return [];
  }
  const first = validator.firstViolation(document.schemaId, document.value);
  if (first === undefined) {
    return [];
  }
  const pointer =
    first.property === undefined ? first.pointer : `${first.pointer}/${first.property}`;
  return [
    makeFinding('M01', 'fail', {
      path: document.path,
      pointer,
      detail: { kind: 'schema-error', keyword: first.keyword, schemaPath: first.schemaPath },
    }),
  ];
};

type CodelistRef = { readonly pointer: string; readonly codelist: string };

/**
 * 입출력 필드(그룹은 재귀)에서 `cat` 의 `codelist` 참조를 모은다. 문법을 통과한 문서만 받으므로
 * 필드는 객체이고 그룹은 `fields`, 값 필드는 `config` 를 갖는다.
 */
const codelistRefsIn = (fields: unknown, pointer: string): readonly CodelistRef[] =>
  (Array.isArray(fields) ? (fields as readonly Readonly<Record<string, unknown>>[]) : []).flatMap(
    (field, index): readonly CodelistRef[] => {
      const at = `${pointer}/${index}`;
      const config = field.config;
      if (isRecord(config) && typeof config.codelist === 'string') {
        return [{ pointer: `${at}/config/codelist`, codelist: config.codelist }];
      }
      return codelistRefsIn(field.fields, `${at}/fields`);
    },
  );

const codelistRefs = (value: Readonly<Record<string, unknown>>): readonly CodelistRef[] => {
  const iface = value.interface as Readonly<Record<string, unknown>>;
  return (['input', 'output'] as const).flatMap((side) => {
    const schema = iface[side];
    return isRecord(schema) ? codelistRefsIn(schema.fields, `/interface/${side}/fields`) : [];
  });
};

const unknownCodelists = (
  document: TargetDocument,
  value: Readonly<Record<string, unknown>>,
  bundle: StandardBundle,
): readonly Finding[] =>
  codelistRefs(value)
    .filter((ref) => findCodeList(bundle, ref.codelist) === undefined)
    .map((ref) =>
      makeFinding('M01', 'fail', {
        path: document.path,
        pointer: ref.pointer,
        detail: { kind: 'unknown-codelist', codelist: ref.codelist },
      }),
    );

/**
 * 문법 v1 선언의 표준 참조 실패(설계 4.4절). 검증기에 없는 표준 버전이면 그 한 건만 싣는다 —
 * 코드 목록은 버전이 정해져야 대조할 수 있다. 문법을 통과한 문서만 부른다.
 */
const standardReferenceFailures = (document: TargetDocument): readonly Finding[] => {
  const value = document.value;
  if (declaredManifestVersion(value) !== '1' || !isRecord(value)) {
    return [];
  }
  const bundle = resolveStandardBundle(String(value.standard));
  return bundle === undefined
    ? [
        makeFinding('M01', 'fail', {
          path: document.path,
          pointer: '/standard',
          detail: { kind: 'unknown-standard-version' },
        }),
      ]
    : unknownCodelists(document, value, bundle);
};

const kindMismatch = (
  document: TargetDocument,
  value: Record<string, unknown>,
  repoKind: RepoKind | undefined,
): readonly Finding[] => {
  const declared = typeof value.kind === 'string' ? artifactRepoKind(value.kind) : undefined;
  return repoKind === undefined || declared === undefined || declared === repoKind
    ? []
    : [
        makeFinding('M01', 'fail', {
          path: document.path,
          pointer: '/kind',
          detail: { kind: 'manifest-kind-mismatch', repoKind },
        }),
      ];
};

const ownerMismatch = (
  document: TargetDocument,
  value: Record<string, unknown>,
  namespace: string | undefined,
): readonly Finding[] =>
  namespace === undefined || typeof value.owner !== 'string' || value.owner === namespace
    ? []
    : [
        makeFinding('M01', 'fail', {
          path: document.path,
          pointer: '/owner',
          detail: { kind: 'manifest-owner-mismatch' },
        }),
      ];

const repoMismatch = (document: TargetDocument, input: ManifestV0Input): readonly Finding[] => {
  const value = isRecord(document.value) ? document.value : {};
  return [
    ...kindMismatch(document, value, input.repoKind),
    ...ownerMismatch(document, value, input.namespace),
  ];
};

/** 문법 위반 1건, 없으면 표준 참조 실패. 문법이 틀린 문서의 표준 참조는 보지 않는다. */
const declarationFailures = (
  document: TargetDocument,
  validator: SchemaValidator,
): readonly Finding[] => {
  const grammar = grammarFailure(document, validator);
  return grammar.length > 0 ? grammar : standardReferenceFailures(document);
};

/** 선언 필수 org 에서 은퇴한 v0 선언인가(v0 을 은퇴시키는 published 번들이 있을 때만). */
const isRetiredV0 = (
  document: TargetDocument,
  input: ManifestV0Input,
  bundles: readonly StandardBundle[],
): boolean =>
  input.declarationRequired === true &&
  document.kind === 'manifest-v0' &&
  declaredManifestVersion(document.value) === '0' &&
  manifestV0RetiredBy(bundles) !== undefined;

/** 은퇴한 v0 은 문법 버전 자체가 받아들여지지 않으므로 이 한 건만 싣는다(한 원인을 두 번 말하지 않는다). */
const retiredV0 = (document: TargetDocument): Finding =>
  makeFinding('M01', 'fail', {
    path: document.path,
    pointer: `/${MANIFEST_VERSION_FIELD}`,
    detail: { kind: 'manifest-v0-retired' },
  });

const documentFailures = (
  document: TargetDocument,
  input: ManifestV0Input,
  validator: SchemaValidator,
  bundles: readonly StandardBundle[],
): readonly Finding[] => {
  if (document.kind === 'manifest-unknown') {
    return [unknownVersion(document)];
  }
  return isRetiredV0(document, input, bundles)
    ? [retiredV0(document)]
    : [...declarationFailures(document, validator), ...repoMismatch(document, input)];
};

/** M01 판정. 선언이 없고 루트 선언이 깨지지도 않았으면 빈 배열이다(pass 는 실행기가 붙인다). */
export const checkManifestV0 = (
  input: ManifestV0Input,
  validator: SchemaValidator = standardSchemaValidator(),
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): readonly Finding[] => [
  ...duplicateDeclaration(input),
  ...parseFailures(input),
  ...manifestDocuments(input.documents).flatMap((document) =>
    documentFailures(document, input, validator, bundles),
  ),
];

/**
 * M04 판정 — 표준 버전을 밝히지 않은 v0 선언(`manifest_version: "0"`)마다 참고 한 줄. 버전 필드가
 * 없거나 틀린 선언은 M01 이 이미 말하므로 여기서 다시 말하지 않는다.
 */
export const checkStandardDeclared = (documents: readonly TargetDocument[]): readonly Finding[] =>
  documents
    .filter(
      (document) =>
        document.kind === 'manifest-v0' && declaredManifestVersion(document.value) === '0',
    )
    .map((document) =>
      makeFinding('M04', 'fail', { path: document.path, pointer: `/${MANIFEST_VERSION_FIELD}` }),
    );

/**
 * M01 을 통과한(문법 오류도 표준 참조 실패도 없는) 선언(v0, v1). M02, M03 과 카드, 동작 검사가 이것만
 * 읽는다.
 */
export const validManifestV0 = (
  documents: readonly TargetDocument[],
  validator: SchemaValidator = standardSchemaValidator(),
): TargetDocument | undefined => {
  const candidates = manifestDocuments(documents);
  const [only] = candidates;
  return candidates.length === 1 &&
    only !== undefined &&
    only.schemaId !== null &&
    declarationFailures(only, validator).length === 0
    ? only
    : undefined;
};
