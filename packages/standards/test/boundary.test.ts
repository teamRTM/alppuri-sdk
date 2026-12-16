// SPDX-License-Identifier: Apache-2.0
/**
 * 공개 경계 자기 준수 — 이 패키지는 자기가 정의한 R12(라이선스 선언과 헤더 일치)와
 * R07(의존성 방향)을 스스로 지켜야 한다. D3 단방향 의존을 매니페스트, import, 헤더 세 축에서 본다.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const PACKAGE_ROOT = new URL('../', import.meta.url);
const LICENSE_HEADER = '// SPDX-License-Identifier: Apache-2.0';
const SKIPPED_DIRS = ['node_modules', 'dist', 'coverage'];

const read = (relativePath: string): string =>
  readFileSync(new URL(relativePath, PACKAGE_ROOT), 'utf8');

const manifest = JSON.parse(read('package.json')) as {
  readonly license?: string;
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly exports?: Record<string, unknown>;
  readonly files?: readonly string[];
};

/** 패키지 안의 모든 TypeScript 소스(테스트, 생성기, fixture 카탈로그 포함). */
const sourceFiles = (): readonly string[] =>
  readdirSync(PACKAGE_ROOT, { recursive: true, encoding: 'utf8' })
    .map((entry) => entry.split('\\').join('/'))
    .filter((entry) => entry.endsWith('.ts'))
    .filter((entry) => !SKIPPED_DIRS.some((dir) => entry.startsWith(`${dir}/`)))
    .sort();

const importSpecifiers = (text: string): readonly string[] =>
  [...text.matchAll(/from\s+'([^']+)'/g)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );

describe('의존 경계 (D3 단방향, R07 자기 준수)', () => {
  it('dependencies 가 빈 객체다 — 순수 데이터와 순수 함수만 담는다', () => {
    expect(manifest.dependencies).toEqual({});
  });

  it('검증기(ajv)는 devDependencies 에만 있다', () => {
    expect(Object.keys(manifest.devDependencies ?? {})).toContain('ajv');
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain('ajv');
  });

  it('어떤 소스도 워크스페이스 패키지나 허브 코드를 import 하지 않는다', () => {
    const violations = sourceFiles().flatMap((file) =>
      importSpecifiers(read(file))
        .filter(
          (specifier) =>
            specifier.startsWith('@alppuri/') ||
            specifier.includes('apps/') ||
            specifier.includes('packages/db'),
        )
        .map((specifier) => `${file}: ${specifier}`),
    );

    expect(violations).toEqual([]);
  });

  it('탐색이 실제로 소스를 찾아낸다 (빈 목록으로 통과하지 않는다)', () => {
    const files = sourceFiles();

    expect(files).toContain('src/index.ts');
    expect(files).toContain('fixtures/index.ts');
    expect(files).toContain('scripts/gen-types.ts');
    expect(files.length).toBeGreaterThan(10);
  });
});

describe('라이선스 (R12 자기 준수)', () => {
  it('LICENSE 가 Apache-2.0 전문이고 매니페스트 선언과 일치한다', () => {
    expect(manifest.license).toBe('Apache-2.0');
    expect(read('LICENSE')).toContain('Apache License');
    expect(read('LICENSE')).toContain('Version 2.0, January 2004');
  });

  it('모든 소스 파일 첫 줄이 같은 라이선스 헤더다', () => {
    const missing = sourceFiles().filter((file) => !read(file).startsWith(LICENSE_HEADER));

    expect(missing).toEqual([]);
  });
});

describe('배포 표면', () => {
  it('exports 가 스키마 JSON 과 빌드 산출물 양쪽을 노출한다', () => {
    expect(manifest.exports?.['./schemas/*.json']).toBe('./schemas/*.json');
    expect(manifest.exports?.['.']).toEqual({
      types: './dist/index.d.ts',
      default: './dist/index.js',
    });
  });

  it('files 에 schemas 가 있다 — 스키마 JSON 이 정본이라 빠지면 패키지가 무의미하다', () => {
    expect(manifest.files).toContain('schemas');
    expect(manifest.files).toContain('dist');
  });
});
