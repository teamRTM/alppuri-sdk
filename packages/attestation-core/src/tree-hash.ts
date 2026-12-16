// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 산출물 폴더의 tree 해시 — 보고서 subject 의 정본(설계 4.1).
 *
 * 규칙(테스트 벡터 `test/vectors/attestation-vectors.json` 이 고정한다):
 * - 경로는 폴더 기준 상대, `/` 구분, 정규화 없이 UTF-8.
 * - 어느 깊이든 디렉토리 이름이 VCS 메타(`.git`, `.hg`, `.svn`)면 그 아래를 뺀다. 봉인 범위는 검사기
 *   시야와 **다르다** — 검사기가 보지 않는 node_modules, dist, .venv 아래도 전부 봉인한다. 봉인을 검사
 *   시야에 맞추면 서명 뒤 그 아래 파일을 바꿔치기해도 verify 가 content=checked 로 통과한다.
 * - 파일 해시는 내용의 sha256. 단 내용이 1024 바이트 이하이고 LFS 포인터 패턴과 **정확히** 맞으면
 *   포인터가 가리키는 실물의 oid 다(허브와 기관이 같은 값을 얻게).
 * - 경로를 UTF-8 바이트 순으로 정렬해 `경로\0sha256hex\n` 을 이어 붙인 바이트의 sha256 이 tree 해시.
 *
 * 이 파일은 순수 함수다. 파일시스템 워커는 `node-tree.ts` 에 있다.
 */
import { createHash } from 'node:crypto';

/**
 * tree 해시(봉인)에서 빼는 디렉토리 이름 — VCS 메타만. 검사기(`@alppuri/validator`)의 검사 제외 목록은
 * 이것의 상위 집합이고 findings 쪽에서만 쓴다(봉인 제외 ⊂ 검사 제외).
 */
export const TREE_EXCLUDED_DIRECTORIES: readonly string[] = ['.git', '.hg', '.svn'];

export const LFS_POINTER_PATTERN =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\noid sha256:([0-9a-f]{64})\nsize (0|[1-9][0-9]*)\n$/;

/** 이 크기를 넘는 파일은 포인터로 보지 않는다. */
export const LFS_POINTER_MAX_BYTES = 1024;

export type TreeFile = {
  readonly path: string;
  readonly sha256: string;
  readonly lfs: boolean;
};

export type TreeDigest = {
  readonly tree: string;
  readonly files: readonly TreeFile[];
};

export type TreeEntry = {
  readonly path: string;
  readonly bytes: Uint8Array;
};

export type TreeErrorCode =
  'tree-invalid-path' | 'tree-duplicate-path' | 'tree-unsupported-entry' | 'tree-unreadable';

/** tree 계산 실패. 메시지에는 사유 코드만 싣고, 폴더 기준 상대 경로는 필드로 따로 둔다. */
export class TreeError extends Error {
  readonly code: TreeErrorCode;
  readonly path: string | undefined;

  constructor(code: TreeErrorCode, path?: string) {
    super(code);
    this.name = 'TreeError';
    this.code = code;
    this.path = path;
  }
}

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** 파일 하나의 subject 해시. */
export const fileDigest = (
  bytes: Uint8Array,
): { readonly sha256: string; readonly lfs: boolean } => {
  if (bytes.length <= LFS_POINTER_MAX_BYTES) {
    const match = LFS_POINTER_PATTERN.exec(Buffer.from(bytes).toString('utf8'));
    if (match?.[1] !== undefined) {
      return { sha256: match[1], lfs: true };
    }
  }
  return { sha256: sha256Hex(bytes), lfs: false };
};

/** 디렉토리 성분 중 하나라도 제외 목록에 있으면 true(마지막 성분 = 파일 이름은 보지 않는다). */
export const isExcludedPath = (path: string): boolean =>
  path
    .split('/')
    .slice(0, -1)
    .some((segment) => TREE_EXCLUDED_DIRECTORIES.includes(segment));

/** 상대 경로의 정규형: 비지 않고, 빈 성분과 `.`, `..` 성분이 없고, NUL 이 없다. */
export const isCanonicalPath = (path: string): boolean =>
  path.length > 0 &&
  !path.includes('\u0000') &&
  path.split('/').every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');

const byUtf8 = (left: TreeFile, right: TreeFile): number =>
  Buffer.compare(Buffer.from(left.path, 'utf8'), Buffer.from(right.path, 'utf8'));

/** 이미 계산한 파일 해시 목록 → tree. 정렬과 중복 검사는 여기 한 곳에서 한다. */
export const treeFromFiles = (files: readonly TreeFile[]): TreeDigest => {
  const invalid = files.find((file) => !isCanonicalPath(file.path));
  if (invalid !== undefined) {
    throw new TreeError('tree-invalid-path');
  }
  const kept = files.filter((file) => !isExcludedPath(file.path));
  const sorted = [...kept].sort(byUtf8);
  const duplicate = sorted.find(
    (file, index) => index > 0 && sorted[index - 1]?.path === file.path,
  );
  if (duplicate !== undefined) {
    throw new TreeError('tree-duplicate-path', duplicate.path);
  }
  const body = sorted.map((file) => `${file.path}\u0000${file.sha256}\n`).join('');
  return { tree: sha256Hex(Buffer.from(body, 'utf8')), files: sorted };
};

/** 메모리의 (경로, 바이트) 목록 → tree. */
export const computeTree = (entries: readonly TreeEntry[]): TreeDigest =>
  treeFromFiles(entries.map((entry) => ({ path: entry.path, ...fileDigest(entry.bytes) })));
