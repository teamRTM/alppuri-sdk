// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 공개 경계 자기 적용 — 이 패키지가 자기가 정의한 R07(의존성 방향)과 R12(라이선스 헤더)를
 * 스스로 지키는지 본다.
 *
 * 매니페스트 레벨의 라이선스, 의존 경계는 `scripts/workspace-manifests.test.ts` 가 이미 본다.
 * 여기서 보는 것은 **실제 import 문**과 **소스 헤더**, 그리고 **버전 정합**이다 — 매니페스트가
 * 깨끗해도 소스가 몰래 다른 방향으로 import 할 수 있기 때문이다.
 *
 * 모든 탐색에 "빈 목록으로 통과하지 않는다"는 단언을 짝지어 둔다. 0건 위반이 "아무것도 검사하지
 * 않았다"는 뜻이 되면 이 파일 자체가 무의미해진다.
 */
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { PackageGraph } from '../src/checks/dependency-direction.js';
import { checkDependencyDirection } from '../src/checks/dependency-direction.js';
import { VALIDATOR_VERSION } from '../src/version.js';

const PACKAGE_ROOT = new URL('../', import.meta.url);
const REPO_ROOT = new URL('../../../', import.meta.url);
const LICENSE_HEADER = '// SPDX-License-Identifier: AGPL-3.0-only';
const SKIPPED_DIRS = ['node_modules', 'dist', 'coverage'];

const read = (relativePath: string): string =>
  readFileSync(new URL(relativePath, PACKAGE_ROOT), 'utf8');

/** 이 패키지 안의 모든 TypeScript 소스(테스트와 fake 포함). */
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

/** 워크스페이스 패키지의 공개, 비공개 구분. 공개물은 비공개물을 import 할 수 없다(D3). */
const WORKSPACE_VISIBILITY = {
  '@alppuri/standards': 'public',
  '@alppuri/validator': 'public',
  '@alppuri/attestation-core': 'public',
  '@alppuri/shared': 'private',
  '@alppuri/db': 'private',
} as const;

/** 실제 import 문에서 이 패키지의 노드를 만든다. */
const workspaceImports = (): readonly string[] =>
  [
    ...new Set(
      sourceFiles()
        .flatMap((file) => importSpecifiers(read(file)))
        .filter((specifier) => specifier.startsWith('@alppuri/')),
    ),
  ].sort();

const selfGraph = (extraImports: readonly string[] = []): PackageGraph => [
  ...(Object.entries(WORKSPACE_VISIBILITY) as readonly [string, 'public' | 'private'][]).map(
    ([name, visibility]) => ({ name, visibility, imports: [] }),
  ),
  {
    name: '@alppuri/validator',
    visibility: 'public' as const,
    imports: [...workspaceImports(), ...extraImports],
  },
];

describe('R07 의존성 방향 (순수 함수)', () => {
  it('공개가 비공개를 import 하면 finding 을 낸다', () => {
    const findings = checkDependencyDirection([
      { name: 'public-sdk', visibility: 'public', imports: ['hub-billing', 'onnxruntime'] },
      { name: 'hub-billing', visibility: 'private', imports: [] },
    ]);

    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('R07');
    expect(findings[0]?.level).toBe('info');
    expect(findings[0]?.detail).toEqual({
      kind: 'dependency-direction',
      from: 'public-sdk',
      to: 'hub-billing',
    });
  });

  it('정상 방향(비공개가 공개를 소비)에는 아무것도 내지 않는다', () => {
    const findings = checkDependencyDirection([
      { name: 'public-sdk', visibility: 'public', imports: [] },
      { name: 'hub-billing', visibility: 'private', imports: ['public-sdk'] },
    ]);

    expect(findings).toEqual([]);
  });

  it('그래프 밖 이름(외부 의존)은 판정하지 않는다', () => {
    const findings = checkDependencyDirection([
      { name: 'public-sdk', visibility: 'public', imports: ['ajv', 'numpy'] },
    ]);

    expect(findings).toEqual([]);
  });

  it('입력 순서가 달라도 결과 순서가 같다 (결정성)', () => {
    const nodes: PackageGraph = [
      { name: 'a-public', visibility: 'public', imports: ['z-private', 'm-private'] },
      { name: 'z-private', visibility: 'private', imports: [] },
      { name: 'm-private', visibility: 'private', imports: [] },
    ];

    const forward = checkDependencyDirection(nodes);
    const reversed = checkDependencyDirection([...nodes].reverse());

    expect(forward).toEqual(reversed);
    expect(forward).toHaveLength(2);
  });
});

describe('R07 자기 적용', () => {
  it('이 패키지는 공개 패키지(standards, attestation-core) 외 워크스페이스 패키지를 import 하지 않는다', () => {
    expect(checkDependencyDirection(selfGraph())).toEqual([]);
  });

  it('import 탐색이 실제로 동작한다 (빈 목록으로 통과하지 않는다)', () => {
    const files = sourceFiles();

    expect(files).toContain('src/index.ts');
    expect(files).toContain('src/checks/dependency-direction.ts');
    expect(files.length).toBeGreaterThan(15);
    expect(workspaceImports()).toEqual(['@alppuri/attestation-core', '@alppuri/standards']);
  });

  it('허브 패키지를 import 하면 자기 적용이 RED 가 된다 (보호가 실효인지 확인)', () => {
    const findings = checkDependencyDirection(selfGraph(['@alppuri/db']));

    expect(findings.map((finding) => finding.detail)).toEqual([
      { kind: 'dependency-direction', from: '@alppuri/validator', to: '@alppuri/db' },
    ]);
  });
});

describe('파일시스템 격리', () => {
  it('src 안에서 node:fs 를 만지는 파일이 검사 대상 읽기 어댑터 하나뿐이다', () => {
    const touching = sourceFiles()
      .filter((file) => file.startsWith('src/'))
      .filter((file) => importSpecifiers(read(file)).some((name) => name.startsWith('node:fs')));

    expect(touching).toEqual(['src/adapters/node-file-source.ts']);
  });

  it('검사기와 실행부는 어떤 node: 내장 모듈도 import 하지 않는다', () => {
    const touching = sourceFiles()
      .filter((file) => file.startsWith('src/') && !file.startsWith('src/adapters/'))
      .flatMap((file) =>
        importSpecifiers(read(file))
          .filter((name) => name.startsWith('node:'))
          .map((name) => `${file}: ${name}`),
      );

    expect(touching).toEqual([]);
  });

  it('bin 진입 파일은 배선만 하고 판정 로직을 담지 않는다', () => {
    const entry = read('bin/alppuri-validate.js');

    expect(entry.startsWith('#!/usr/bin/env node')).toBe(true);
    expect(entry).toContain('runCli');
    expect(entry).toContain('process.exit');
    expect(entry).not.toContain('messageKo');
    expect(entry.split('\n').length).toBeLessThan(30);
  });
});

/** 로케일 비교 호출 형태. 주석에서 이름을 언급하는 것은 위반이 아니다(호출만 본다). */
const LOCALE_COMPARE_CALL = '.localeCompare(';

describe('결정성 — 정렬 축이 하나다', () => {
  it('src 안에서 로케일 비교를 호출하는 파일이 없다', () => {
    // 로케일 비교는 실행 환경(ICU 데이터, 기본 로케일)에 따라 순서가 달라지고, NFC/NFD 로 달리 적은
    // 같은 글자에 0 을 돌려줘 전순서를 깬다. 그러면 그래프 순회 시작점이 흔들려 같은 대상이 다른
    // 로그를 낸다 — 결정성 계약 위반이다. 비교는 `compareStrings` 하나로만 한다.
    const offenders = sourceFiles()
      .filter((file) => file.startsWith('src/'))
      .filter((file) => read(file).includes(LOCALE_COMPARE_CALL));

    expect(offenders).toEqual([]);
    expect(read('src/findings.ts')).toContain('export const compareStrings');
  });

  it('탐지기가 호출을 실제로 잡아낸다 (빈 목록으로 통과하지 않는다)', () => {
    expect(`left${LOCALE_COMPARE_CALL}right)`).toContain(LOCALE_COMPARE_CALL);
    expect(sourceFiles().filter((file) => file.startsWith('src/')).length).toBeGreaterThan(15);
  });
});

describe('R12 자기 적용 (AGPL 헤더)', () => {
  it('LICENSE 가 AGPL v3 전문이고 매니페스트 선언과 일치한다', () => {
    const manifest = JSON.parse(read('package.json')) as { readonly license?: string };

    expect(manifest.license).toBe('AGPL-3.0-only');
    expect(read('LICENSE')).toContain('GNU AFFERO GENERAL PUBLIC LICENSE');
    expect(read('LICENSE')).toContain('Version 3, 19 November 2007');
  });

  it('모든 소스 파일 첫 줄이 AGPL 헤더다', () => {
    const files = sourceFiles();
    const missing = files.filter((file) => !read(file).startsWith(LICENSE_HEADER));

    expect(missing).toEqual([]);
    expect(files.length).toBeGreaterThan(15);
  });
});

/**
 * 소스에 리터럴로 박힌 제어 문자의 코드 목록. 탭, 개행, 캐리지리턴은 정상 문자다.
 * 문자 클래스에 제어 문자를 직접 쓰지 않으려고 코드 값으로 훑는다 — 그렇게 쓰면 이 탐지기
 * 자신이 검사 대상 위반이 된다.
 */
const literalControlCodes = (text: string): readonly number[] => {
  const codes: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      codes.push(code);
    }
  }
  return codes;
};

describe('소스가 텍스트로 남는다', () => {
  it('어떤 소스에도 제어 문자가 리터럴로 박혀 있지 않다', () => {
    // NUL 을 구분자나 판정 값으로 쓰는 코드가 있다(dedupe 키, 바이너리 판정). 그것을 소스에
    // 리터럴 바이트로 넣으면 git 과 도구가 그 파일을 바이너리로 취급해 diff 와 리뷰가 깨진다.
    // 유니코드 escape 표기로 쓰면 런타임 동작은 같고 파일은 텍스트로 남는다.
    const offenders = sourceFiles()
      .map((file) => ({ file, codes: literalControlCodes(read(file)) }))
      .filter(({ codes }) => codes.length > 0)
      .map(({ file, codes }) => `${file}: ${codes.join(',')}`);

    expect(offenders).toEqual([]);
  });

  it('탐지기가 리터럴 제어 문자를 실제로 잡아낸다 (빈 목록으로 통과하지 않는다)', () => {
    expect(literalControlCodes(`a${String.fromCharCode(0)}b`)).toEqual([0]);
    expect(literalControlCodes(String.fromCharCode(27))).toEqual([27]);
    expect(literalControlCodes('a\\u0000b\n\t\r')).toEqual([]);
  });
});
describe('버전 정합', () => {
  it('VALIDATOR_VERSION 이 매니페스트와 루트 VERSION 과 같다', () => {
    const manifest = JSON.parse(read('package.json')) as { readonly version?: string };
    const rootVersion = readFileSync(new URL('VERSION', REPO_ROOT), 'utf8').trim();

    expect(VALIDATOR_VERSION).toBe(manifest.version);
    expect(VALIDATOR_VERSION).toBe(rootVersion);
  });
});
