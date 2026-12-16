// SPDX-License-Identifier: Apache-2.0
/**
 * 정본(`standard/<버전>/`) 읽기. 생성기 CLI 와 drift, 동결 테스트가 같은 함수로 읽는다.
 * yaml 파서는 이 스크립트와 테스트만 쓴다 — 런타임 번들은 생성물이라 파서가 필요 없다.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import type { StandardBundle, StandardBundleSource } from '../src/standard-bundle.js';
import { loadSchemaFile } from '../src/schemas.js';
import { parseStandardBundle } from '../src/standard-bundle.js';
import type { StandardDocs } from '../src/standard-docs.js';
import { parseStandardDocs } from '../src/standard-docs.js';
import { withStandardChapters } from '../src/standard-chapters.js';
import type { FrozenSnapshot } from '../src/standard-frozen.js';
import { publishedRecordViolations } from '../src/standard-frozen.js';
import { renderGeneratedFiles } from '../src/standard-gen.js';
import { publishedVersionsOf } from '../src/standard-publish.js';

export const STANDARD_ROOT = new URL('../standard/', import.meta.url);

const yamlFiles = (dir: URL): readonly string[] =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.yaml'))
    .sort();

const readYaml = (url: URL): unknown => parse(readFileSync(url, 'utf8'), { uniqueKeys: true });

/** 버전 디렉토리 이름(정렬). */
export const standardVersionDirs = (root: URL = STANDARD_ROOT): readonly string[] =>
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

export const standardDirUrl = (versionDir: string, root: URL = STANDARD_ROOT): URL =>
  new URL(`${versionDir}/`, root);

/** 버전 디렉토리 하나의 정본을 파싱만 한다(검증 전). */
export const readStandardSource = (
  versionDir: string,
  root: URL = STANDARD_ROOT,
): StandardBundleSource => {
  const dir = standardDirUrl(versionDir, root);
  const listOf = (sub: string): readonly unknown[] => {
    const subDir = new URL(`${sub}/`, dir);
    return yamlFiles(subDir).map((name) => readYaml(new URL(name, subDir)));
  };
  return {
    standard: readYaml(new URL('standard.yaml', dir)),
    codelists: listOf('codelists'),
    profiles: listOf('profiles'),
  };
};

/** 버전 디렉토리와 그 번들. */
export type StandardEntry = { readonly dir: string; readonly bundle: StandardBundle };

export const readStandardEntries = (root: URL = STANDARD_ROOT): readonly StandardEntry[] =>
  standardVersionDirs(root).map((dir) => ({
    dir,
    bundle: parseStandardBundle(readStandardSource(dir, root)),
  }));

/** 모든 버전 디렉토리를 검증, 정규화한 번들. */
export const readStandardBundles = (): readonly StandardBundle[] =>
  readStandardEntries().map((entry) => entry.bundle);

const filesIn = (dir: URL, suffix: string): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(suffix))
        .sort()
    : [];

const subdirsOf = (dir: URL): readonly string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort()
    : [];

const pagesIn = (dir: URL) =>
  filesIn(dir, '.md').map((file) => ({ file, text: readFileSync(new URL(file, dir), 'utf8') }));

/** 예제 선언: `examples/<kind>/<이름>/manifest.yaml`. 선언 파일이 없는 디렉토리는 예제가 아니다. */
const examplesIn = (dir: URL) =>
  subdirsOf(dir).flatMap((kind) =>
    subdirsOf(new URL(`${kind}/`, dir))
      .map((name) => ({ kind, name, url: new URL(`${kind}/${name}/manifest.yaml`, dir) }))
      .filter((entry) => existsSync(entry.url))
      .map(({ kind: k, name, url }) => ({ kind: k, name, source: readFileSync(url, 'utf8') })),
  );

/** 버전 디렉토리 하나의 문서 원료(명세 장, 가이드, 예제). 없는 하위 디렉토리는 빈 목록이다. */
export const readDocsSource = (base: URL) => ({
  spec: pagesIn(new URL('spec/', base)),
  guides: pagesIn(new URL('guide/', base)),
  examples: examplesIn(new URL('examples/', base)),
});

/** 변경 이력(`standard/CHANGELOG.md`) 원문. 없으면 빈 문자열 — 부속서 B 가 제목만 남는다. */
export const readChangelog = (root: URL = STANDARD_ROOT): string => {
  const url = new URL('CHANGELOG.md', root);
  return existsSync(url) ? readFileSync(url, 'utf8') : '';
};

/**
 * 모든 버전 디렉토리의 문서(명세 장, 가이드, 예제)를 검증, 정규화하고 장 목차(0~8장, 부속서 A, B)를
 * 붙인다. 4장의 생성 표는 문법 스키마, 예 칸은 예제 선언을 파싱한 값에서 온다.
 */
export const readStandardDocs = (): readonly StandardDocs[] => {
  const grammar = loadSchemaFile('manifest-v1.schema.json');
  const changelog = readChangelog();
  return readStandardEntries().map(({ dir, bundle }) => {
    const docs = parseStandardDocs({
      version: bundle.version,
      ...readDocsSource(standardDirUrl(dir)),
    });
    const exampleDocuments = docs.examples.map((example) => ({
      kind: example.kind,
      name: example.name,
      document: parse(example.source) as unknown,
    }));
    return withStandardChapters({ docs, bundle, grammar, exampleDocuments, changelog });
  });
};

/** 동결 스냅샷(`frozen.json`). 없으면 `undefined` — 발행 전(draft)에는 없다. */
export const readFrozenSnapshot = (
  versionDir: string,
  root: URL = STANDARD_ROOT,
): FrozenSnapshot | undefined => {
  const url = new URL('frozen.json', standardDirUrl(versionDir, root));
  return existsSync(url) ? (JSON.parse(readFileSync(url, 'utf8')) as FrozenSnapshot) : undefined;
};

/** 발행 기록(`CHANGELOG.md`)의 버전들. 파일이 없으면 발행된 버전이 없다. */
export const readPublishedVersions = (root: URL = STANDARD_ROOT): readonly string[] => {
  const url = new URL('CHANGELOG.md', root);
  return existsSync(url) ? publishedVersionsOf(readFileSync(url, 'utf8')) : [];
};

/** 정본 루트 전체의 발행 값 보호 위반(발행 기록, status, frozen.json, 스냅샷 대조). 비면 통과. */
export const publishedRecordProblems = (root: URL = STANDARD_ROOT): readonly string[] =>
  publishedRecordViolations(
    readPublishedVersions(root),
    readStandardEntries(root).map((entry) => ({
      ...entry,
      frozen: readFrozenSnapshot(entry.dir, root),
    })),
  );

export const GENERATED_ROOT = new URL('../generated/', import.meta.url);

/** `generated/` 아래 모든 파일의 상대 경로(정렬). */
export const listGeneratedFiles = (root: URL = GENERATED_ROOT): readonly string[] =>
  existsSync(root)
    ? readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(fileURLToPath(root), join(entry.parentPath, entry.name)))
        .sort()
    : [];

/** 커밋해야 할 생성물 전부(`generated/` 상대 경로 → 본문). */
export const expectedGeneratedFiles = (): ReadonlyMap<string, string> => {
  const grammar = loadSchemaFile('manifest-v1.schema.json');
  return new Map(
    readStandardBundles().flatMap((bundle) => [...renderGeneratedFiles(grammar, bundle)]),
  );
};
