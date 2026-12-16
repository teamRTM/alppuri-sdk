// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { nodeTree } from '../src/node-tree.js';
import {
  computeTree,
  fileDigest,
  isExcludedPath,
  LFS_POINTER_MAX_BYTES,
  LFS_POINTER_PATTERN,
  TREE_EXCLUDED_DIRECTORIES,
  TreeError,
} from '../src/tree-hash.js';
import { VECTORS } from './vectors.js';

const bytesOf = (base64: string): Uint8Array => Buffer.from(base64, 'base64');
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const REAL_OID = 'a'.repeat(64);
const pointer = (oid: string, size = '42'): string =>
  `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${size}\n`;

const thrownCode = (action: () => unknown): string => {
  try {
    action();
    return 'no-throw';
  } catch (error) {
    return error instanceof TreeError ? error.code : 'other';
  }
};

describe('tree 해시 — 벡터', () => {
  it('제외 디렉토리와 LFS 포인터 패턴이 벡터와 같다', () => {
    expect(TREE_EXCLUDED_DIRECTORIES).toEqual(VECTORS.excludedDirectories);
    expect(LFS_POINTER_PATTERN.source).toBe(VECTORS.lfsPointerPattern);
  });

  it.each(VECTORS.treeHash.map((vector) => [vector.name, vector] as const))(
    '%s',
    (_name, vector) => {
      const entries = vector.files.map((file) => ({
        path: file.path,
        bytes: bytesOf(file.contentBase64),
      }));

      expect(computeTree(entries)).toEqual(vector.expected);
    },
  );
});

describe('tree 해시 — 규칙 경계', () => {
  it('정확한 LFS 포인터는 실물 oid 를 쓰고 lfs 로 표시한다', () => {
    const bytes = Buffer.from(pointer(REAL_OID), 'utf8');

    expect(fileDigest(bytes)).toEqual({ sha256: REAL_OID, lfs: true });
  });

  it.each([
    ['대문자 oid', pointer(REAL_OID.toUpperCase())],
    ['끝 개행 없음', pointer(REAL_OID).slice(0, -1)],
    ['size 앞 0', pointer(REAL_OID, '042')],
    ['oid 65자', pointer(`${REAL_OID}b`)],
  ])('%s 는 평범한 파일이다', (_name, text) => {
    const bytes = Buffer.from(text, 'utf8');

    expect(fileDigest(bytes)).toEqual({ sha256: sha256(bytes), lfs: false });
  });

  it('상한을 넘는 파일은 포인터 모양이어도 내용 해시다', () => {
    const text = pointer(REAL_OID, '1'.padEnd(LFS_POINTER_MAX_BYTES, '0'));
    const bytes = Buffer.from(text, 'utf8');

    expect(bytes.length).toBeGreaterThan(LFS_POINTER_MAX_BYTES);
    expect(fileDigest(bytes).lfs).toBe(false);
  });

  it('제외는 VCS 메타 디렉토리 이름 단위다 (빌드 산출물과 의존성은 봉인된다)', () => {
    expect(isExcludedPath('a/.git/config')).toBe(true);
    expect(isExcludedPath('a/.svn/entries')).toBe(true);
    expect(isExcludedPath('.git')).toBe(false);
    expect(isExcludedPath('dist.txt')).toBe(false);
    expect(isExcludedPath('dist/out.js')).toBe(false);
    expect(isExcludedPath('sub/node_modules/pkg/index.js')).toBe(false);
  });

  it('같은 경로가 두 번 오면 거부한다 (한 tree 에 두 내용이 있을 수 없다)', () => {
    const entry = { path: 'a.txt', bytes: new Uint8Array() };

    expect(thrownCode(() => computeTree([entry, entry]))).toBe('tree-duplicate-path');
  });

  it.each(['', '/abs', 'a//b', 'a/./b', '../x', 'a/', 'a\u0000b'])(
    '정규형이 아닌 경로 %j 는 거부한다',
    (path) => {
      expect(thrownCode(() => computeTree([{ path, bytes: new Uint8Array() }]))).toBe(
        'tree-invalid-path',
      );
    },
  );
});

describe('nodeTree — 파일시스템 워커', () => {
  const roots: string[] = [];
  const makeRoot = (entries: Readonly<Record<string, string | Uint8Array>>): string => {
    const root = mkdtempSync(join(tmpdir(), 'alppuri-tree-'));
    roots.push(root);
    for (const [path, contents] of Object.entries(entries)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
    return root;
  };

  afterAll(() => {
    roots.forEach((root) => rmSync(root, { recursive: true, force: true }));
  });

  it.each(VECTORS.treeHash.map((vector) => [vector.name, vector] as const))(
    '벡터 %s 를 디스크에 풀면 같은 값이 나온다',
    (_name, vector) => {
      const root = makeRoot(
        Object.fromEntries(vector.files.map((file) => [file.path, bytesOf(file.contentBase64)])),
      );

      expect(nodeTree(root)).toEqual(vector.expected);
    },
  );

  it('포인터 상한보다 큰 파일도 조각 읽기로 내용 해시를 낸다', () => {
    const big = new Uint8Array(3 * 1024 * 1024 + 17).map((_, index) => index % 251);
    const root = makeRoot({ 'weights.bin': big, 'small.txt': 'x' });

    expect(nodeTree(root, { chunkBytes: 1024 * 1024 }).files).toEqual([
      { path: 'small.txt', sha256: sha256(Buffer.from('x')), lfs: false },
      { path: 'weights.bin', sha256: sha256(big), lfs: false },
    ]);
  });

  it('LFS 포인터 파일은 실물 oid 로 잡힌다', () => {
    const root = makeRoot({ 'model.safetensors': pointer(REAL_OID) });

    expect(nodeTree(root).files).toEqual([
      { path: 'model.safetensors', sha256: REAL_OID, lfs: true },
    ]);
  });

  it('심볼릭 링크는 경로를 싣고 사유 코드로 거부한다 (따라가지 않는다)', () => {
    const root = makeRoot({ 'a.txt': 'a' });
    symlinkSync('/etc/hostname', join(root, 'link'));

    const thrown = ((): unknown => {
      try {
        return nodeTree(root);
      } catch (error) {
        return error;
      }
    })();

    expect(thrown).toBeInstanceOf(TreeError);
    expect((thrown as TreeError).code).toBe('tree-unsupported-entry');
    expect((thrown as TreeError).path).toBe('link');
    expect((thrown as Error).message).not.toContain(root);
    expect((thrown as Error).cause).toBeUndefined();
  });

  it('VCS 메타 안의 링크는 보지 않는다 (들어가지 않는다)', () => {
    const root = makeRoot({ 'main.py': 'x', '.git/.keep': '' });
    symlinkSync('/etc/hostname', join(root, '.git', 'link'));

    expect(nodeTree(root).files.map((file) => file.path)).toEqual(['main.py']);
  });

  it('검사 제외 디렉토리(node_modules)에도 들어가 그 안의 링크를 거부한다', () => {
    const root = makeRoot({ 'main.py': 'x', 'node_modules/.keep': '' });
    symlinkSync('/etc/hostname', join(root, 'node_modules', 'link'));

    const thrown = ((): unknown => {
      try {
        return nodeTree(root);
      } catch (error) {
        return error;
      }
    })();

    expect((thrown as TreeError).code).toBe('tree-unsupported-entry');
    expect((thrown as TreeError).path).toBe('node_modules/link');
  });

  it('없는 루트는 절대 경로 없이 사유 코드로 거부한다', () => {
    const missing = join(tmpdir(), 'alppuri-tree-missing-FAKE-0001');
    const thrown = ((): unknown => {
      try {
        return nodeTree(missing);
      } catch (error) {
        return error;
      }
    })();

    expect((thrown as TreeError).code).toBe('tree-unreadable');
    expect((thrown as Error).message).not.toContain(missing);
    expect((thrown as Error).cause).toBeUndefined();
  });

  it('루트가 파일이면 거부한다', () => {
    const root = makeRoot({ 'a.txt': 'a' });

    expect(thrownCode(() => nodeTree(join(root, 'a.txt')))).toBe('tree-unreadable');
  });
});
