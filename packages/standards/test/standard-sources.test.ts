// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  listGeneratedFiles,
  readDocsSource,
  readFrozenSnapshot,
} from '../scripts/standard-sources.js';

const dirs: string[] = [];

const tempRoot = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'standard-sources-'));
  dirs.push(dir);
  return dir;
};

const dirUrl = (path: string): URL => pathToFileURL(`${path}/`);

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('정본 읽기의 경로 갈래', () => {
  it('발행된 버전 디렉토리의 frozen.json 을 읽는다', () => {
    const root = tempRoot();
    mkdirSync(join(root, '1.0'));
    const snapshot = { version: '1.0.0', codelists: {} };
    writeFileSync(join(root, '1.0', 'frozen.json'), JSON.stringify(snapshot));

    expect(readFrozenSnapshot('1.0', dirUrl(root))).toEqual(snapshot);
  });

  it('생성물 디렉토리가 없으면 빈 목록이다', () => {
    const root = tempRoot();

    expect(listGeneratedFiles(dirUrl(join(root, 'missing')))).toEqual([]);
  });

  it('생성물 디렉토리 아래 파일을 상대 경로로 정렬해 나열한다', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'b'));
    writeFileSync(join(root, 'b', 'x.md'), '');
    writeFileSync(join(root, 'a.json'), '');

    expect(listGeneratedFiles(dirUrl(root))).toEqual(['a.json', 'b/x.md']);
  });

  it('문서 하위 디렉토리가 없으면 명세, 가이드, 예제가 모두 빈 목록이다', () => {
    const root = tempRoot();

    expect(readDocsSource(dirUrl(root))).toEqual({ spec: [], guides: [], examples: [] });
  });

  it('md 가 아닌 파일과 선언 파일이 없는 예제 디렉토리는 문서 원료가 아니다', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'spec'));
    writeFileSync(join(root, 'spec', '01-a.md'), '# A');
    writeFileSync(join(root, 'spec', 'notes.txt'), 'x');
    mkdirSync(join(root, 'examples', 'model', 'ok'), { recursive: true });
    mkdirSync(join(root, 'examples', 'model', 'empty'), { recursive: true });
    writeFileSync(join(root, 'examples', 'model', 'ok', 'manifest.yaml'), 'kind: model\n');

    expect(readDocsSource(dirUrl(root))).toEqual({
      spec: [{ file: '01-a.md', text: '# A' }],
      guides: [],
      examples: [{ kind: 'model', name: 'ok', source: 'kind: model\n' }],
    });
  });
});
