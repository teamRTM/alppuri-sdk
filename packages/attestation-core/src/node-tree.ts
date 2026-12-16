// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 디스크의 폴더 → tree 해시. 규칙은 `tree-hash.ts` 한 벌이고 여기는 파일을 모아 오는 일만 한다.
 *
 * - **정규 파일만** 담는다. 심볼릭 링크와 특수 파일은 따라가지도 건너뛰지도 않고 사유 코드로
 *   거부한다(`tree-unsupported-entry`) — 링크를 따라가면 폴더 밖 파일이 해시에 섞이고, 조용히
 *   건너뛰면 검사기가 본 것과 해시가 덮는 것이 갈라진다.
 * - VCS 메타 디렉토리(`.git` 등) **안으로만 들어가지 않는다**(그 아래 링크도 보지 않는다). 검사기가
 *   보지 않는 node_modules, dist 에는 들어가고, 그 안의 링크도 똑같이 거부한다.
 * - 큰 파일(가중치)은 한 번에 올리지 않고 조각으로 읽어 해시한다.
 * - 엔진 예외는 올리지 않는다. Node fs 오류 메시지에는 절대 경로가 들어 있어서, 실패를 값으로
 *   받아 사유 코드와 폴더 기준 상대 경로만 남긴다(chain 을 잇지 않는다).
 */
import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { TreeDigest, TreeFile } from './tree-hash.js';
import {
  fileDigest,
  LFS_POINTER_MAX_BYTES,
  TREE_EXCLUDED_DIRECTORIES,
  TreeError,
  treeFromFiles,
} from './tree-hash.js';

export type NodeTreeOptions = {
  /** 조각 읽기 크기(바이트). 경계 검증을 위해 주입 가능하다. */
  readonly chunkBytes?: number;
};

const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;

const attempt = <T>(action: () => T, code: 'tree-unreadable', path?: string): T => {
  try {
    return action();
  } catch {
    throw new TreeError(code, path);
  }
};

const hashFile = (absolute: string, size: number, chunkBytes: number): string => {
  const descriptor = openSync(absolute, 'r');
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.alloc(Math.min(chunkBytes, Math.max(size, 1)));
    let read = readSync(descriptor, buffer, 0, buffer.length, null);
    while (read > 0) {
      hash.update(buffer.subarray(0, read));
      read = readSync(descriptor, buffer, 0, buffer.length, null);
    }
    return hash.digest('hex');
  } finally {
    closeSync(descriptor);
  }
};

const readSmall = (absolute: string, size: number): Uint8Array => {
  const descriptor = openSync(absolute, 'r');
  try {
    const buffer = Buffer.alloc(size);
    const read = readSync(descriptor, buffer, 0, size, 0);
    return buffer.subarray(0, read);
  } finally {
    closeSync(descriptor);
  }
};

const digestOf = (absolute: string, relative: string, size: number, chunkBytes: number): TreeFile =>
  attempt(
    () => {
      if (size <= LFS_POINTER_MAX_BYTES) {
        return { path: relative, ...fileDigest(readSmall(absolute, size)) };
      }
      return { path: relative, sha256: hashFile(absolute, size, chunkBytes), lfs: false };
    },
    'tree-unreadable',
    relative,
  );

const walk = (root: string, prefix: string, chunkBytes: number): readonly TreeFile[] => {
  const absoluteDir = prefix.length === 0 ? root : join(root, prefix);
  const names = attempt(() => readdirSync(absoluteDir), 'tree-unreadable', prefix || undefined);
  return [...names].sort().flatMap((name) => {
    const relative = prefix.length === 0 ? name : `${prefix}/${name}`;
    const absolute = join(root, relative);
    const stat = attempt(() => lstatSync(absolute), 'tree-unreadable', relative);
    if (stat.isDirectory()) {
      return TREE_EXCLUDED_DIRECTORIES.includes(name) ? [] : walk(root, relative, chunkBytes);
    }
    if (!stat.isFile()) {
      throw new TreeError('tree-unsupported-entry', relative);
    }
    return [digestOf(absolute, relative, stat.size, chunkBytes)];
  });
};

/**
 * 폴더 → tree. 루트가 디렉토리가 아니거나 읽을 수 없으면 `tree-unreadable`.
 * 루트 자신은 링크여도 따라간다(호출자가 고른 경로다) — 거부는 그 **안**의 링크에만 건다.
 */
export const nodeTree = (root: string, options: NodeTreeOptions = {}): TreeDigest => {
  const stat = attempt(() => statSync(root), 'tree-unreadable');
  if (!stat.isDirectory()) {
    throw new TreeError('tree-unreadable');
  }
  return treeFromFiles(walk(root, '', options.chunkBytes ?? DEFAULT_CHUNK_BYTES));
};
