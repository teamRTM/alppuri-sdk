// SPDX-License-Identifier: Apache-2.0
/**
 * 정본 선언 파일 경로 상수.
 *
 * **별도 파일이 정본이다.** ONNX metadata_props 는 보조 미러이고 정본이 아니다 — 가중치 형식이
 * safetensors, GGUF 로도 오기 때문에 파일 형식에 의존할 수 없다. repo 루트에 이 이름으로 둔다.
 */

/** repo 종류. space 는 표준 게이트 대상이 아니라 여기에 없다. */
export type RepoKind = 'model' | 'dataset' | 'function';

/** 모델 repo 의 정본 선언(모델 매니페스트). */
export const MODEL_MANIFEST_FILE = 'manifest.json';

/** function repo 의 정본 선언(processing 선언). */
export const FUNCTION_DECLARATION_FILE = 'function.json';

/** dataset repo 의 정본 선언(데이터 프로파일). */
export const DATA_PROFILE_FILE = 'profile.json';

export const CANONICAL_DECLARATION_FILES: Readonly<Record<RepoKind, string>> = {
  model: MODEL_MANIFEST_FILE,
  dataset: DATA_PROFILE_FILE,
  function: FUNCTION_DECLARATION_FILE,
};

/** repo 종류의 정본 선언 파일 이름. */
export const canonicalDeclarationFile = (kind: RepoKind): string =>
  CANONICAL_DECLARATION_FILES[kind];

/** 파일 이름이 어느 repo 종류의 정본 선언인지. 정본 선언이 아니면 `undefined`. */
export const declarationRepoKind = (fileName: string): RepoKind | undefined =>
  (Object.keys(CANONICAL_DECLARATION_FILES) as readonly RepoKind[]).find(
    (kind) => CANONICAL_DECLARATION_FILES[kind] === fileName,
  );

/**
 * 선언 문법(v0, v1)의 선언 파일. repo 루트의 이 두 이름 중 하나이고, 파일 이름이 아니라 본문의
 * `manifest_version` 필드로 선언을 가린다(없으면 v0.1-draft 선언 경로를 그대로 탄다). 문법 버전은
 * 같은 필드의 **값**이 정한다(`declaredManifestVersion`). 루트 밖의 같은 이름은 선언이 아니다(D6 규약).
 */
export const MANIFEST_FILES: readonly string[] = ['manifest.yaml', 'manifest.json'];

/** 선언 식별 필드이자 문법 버전 필드. */
export const MANIFEST_VERSION_FIELD = 'manifest_version';

/** 이름이 v0 일 때 만든 별칭. 파일 이름은 문법 버전과 무관하다(v1 도 같은 이름이다). */
export const MANIFEST_V0_FILES: readonly string[] = MANIFEST_FILES;

/** 이름이 v0 일 때 만든 별칭. */
export const MANIFEST_V0_VERSION_FIELD = MANIFEST_VERSION_FIELD;

/** 검증기가 아는 선언 문법 버전. */
export const MANIFEST_GRAMMAR_VERSIONS = ['0', '1'] as const;

export type ManifestGrammarVersion = (typeof MANIFEST_GRAMMAR_VERSIONS)[number];

/** 선언이 밝힌 문법 버전. 필드는 있으나 아는 값이 아니면 `unknown` 이다(M01 이 거부한다). */
export type DeclaredManifestVersion = ManifestGrammarVersion | 'unknown';

/** 루트 경로가 선언 파일 이름인지(하위 디렉토리 경로는 아니다). */
export const isManifestV0File = (path: string): boolean => MANIFEST_FILES.includes(path);

/**
 * 파싱된 본문의 선언 문법 버전. 객체가 아니거나 `manifest_version` 필드가 없으면 선언이 아니라
 * `undefined` 이고, 필드가 있으면 값이 `"0"`, `"1"` 이면 그 버전, 그 밖(숫자 포함)은 `unknown` 이다.
 */
export const declaredManifestVersion = (value: unknown): DeclaredManifestVersion | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  if (!Object.hasOwn(value, MANIFEST_VERSION_FIELD)) {
    return undefined;
  }
  const declared: unknown = (value as Readonly<Record<string, unknown>>)[MANIFEST_VERSION_FIELD];
  return MANIFEST_GRAMMAR_VERSIONS.find((version) => version === declared) ?? 'unknown';
};

/** 파싱된 본문이 선언인지 — 객체이고 `manifest_version` 필드가 있다(버전 값은 따지지 않는다). */
export const isManifestV0Document = (value: unknown): boolean =>
  declaredManifestVersion(value) !== undefined;

/** v0 산출물 종류. */
export type ArtifactKind = 'dataset' | 'function' | 'model' | 'generator' | 'composite';

/** 산출물 kind → repo 종류. generator 는 function repo, composite 는 model repo 에 산다. */
const ARTIFACT_REPO_KINDS: Readonly<Record<ArtifactKind, RepoKind>> = {
  dataset: 'dataset',
  function: 'function',
  model: 'model',
  generator: 'function',
  composite: 'model',
};

export const ARTIFACT_KINDS: readonly ArtifactKind[] = [
  'dataset',
  'function',
  'model',
  'generator',
  'composite',
];

/** 산출물 kind 가 사는 repo 종류. 모르는 kind 면 `undefined`. */
export const artifactRepoKind = (kind: string): RepoKind | undefined =>
  Object.hasOwn(ARTIFACT_REPO_KINDS, kind) ? ARTIFACT_REPO_KINDS[kind as ArtifactKind] : undefined;
