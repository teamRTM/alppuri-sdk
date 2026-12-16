// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import {
  expectedGeneratedFiles,
  listGeneratedFiles,
  readStandardBundles,
  readStandardDocs,
} from '../scripts/standard-sources.js';
import type { StandardBundle } from '../src/standard-bundle.js';
import { STANDARD_BUNDLES } from '../src/standard-bundle.js';
import {
  generatedDirName,
  renderBundlesModule,
  renderCodeListReference,
  renderDocsModule,
  renderGeneratedFiles,
} from '../src/standard-gen.js';

const committed = (relative: string): string =>
  readFileSync(new URL(relative, import.meta.url), 'utf8');

describe('표준 생성물 drift — 정본을 고치고 생성을 안 하면 실패한다', () => {
  it('런타임 번들 모듈이 정본에서 다시 만든 것과 바이트 동일하다', () => {
    expect(renderBundlesModule(readStandardBundles())).toBe(
      committed('../src/standard-bundles.generated.ts'),
    );
  });

  it('문서 모듈(명세, 가이드, 예제)이 정본에서 다시 만든 것과 바이트 동일하다', () => {
    expect(renderDocsModule(readStandardDocs())).toBe(
      committed('../src/standard-docs.generated.ts'),
    );
  });

  it('실린 번들이 정본 디렉토리의 번들과 같다', () => {
    expect(STANDARD_BUNDLES).toEqual(readStandardBundles());
  });

  it.each(['standard-bundles.generated.ts', 'standard-docs.generated.ts'])(
    '생성 모듈 %s 가 손으로 고치지 말라는 배너와 라이선스 헤더를 담는다',
    (file) => {
      const generated = committed(`../src/${file}`);

      expect(generated.startsWith('// SPDX-License-Identifier: Apache-2.0')).toBe(true);
      expect(generated).toContain('이 파일은 생성물이다');
    },
  );
});

describe('정본 설명 전수 — 코드 목록 값과 프로필 필드마다 설명 칸', () => {
  const bundles = readStandardBundles();
  const valueRows = bundles.flatMap((bundle) =>
    bundle.codelists.flatMap((list) =>
      list.values.map((value) => [`${bundle.version} ${list.id}/${value.id}`, value] as const),
    ),
  );
  const fieldRows = bundles.flatMap((bundle) =>
    bundle.profiles.flatMap((profile) =>
      profile.fields.map(
        (field) => [`${bundle.version} ${profile.kind} ${field.path}`, field] as const,
      ),
    ),
  );

  it('0.1 의 코드 목록 값은 29개이고 전부 설명이 있다', () => {
    const own = valueRows.filter(([where]) => where.startsWith('0.1.0 '));

    expect(own).toHaveLength(29);
    expect(own.filter(([, value]) => value.description.trim().length === 0)).toEqual([]);
  });

  it.each(fieldRows)('%s 는 뜻, 왜, 예를 모두 적는다', (_where, field) => {
    expect(
      [field.description, field.why, field.example].map((text) => text.trim().length > 0),
    ).toEqual([true, true, true]);
  });
});

describe('표준 생성물 drift — generated/ 스키마와 레퍼런스', () => {
  const expected = expectedGeneratedFiles();

  it('generated/ 의 파일 목록이 정본이 만드는 목록과 정확히 같다(고아 0, 누락 0)', () => {
    expect(listGeneratedFiles()).toEqual([...expected.keys()].sort());
  });

  it('generated/ 의 모든 파일이 정본에서 다시 만든 것과 바이트 동일하다', () => {
    const drifted = [...expected].filter(
      ([path, content]) => committed(`../generated/${path}`) !== content,
    );

    expect(drifted.map(([path]) => path)).toEqual([]);
  });
});

describe('합성 스키마 — 문법 v1 + 프로필 + 코드 목록', () => {
  const schemaFor = (kind: string) => {
    const ajv = new Ajv2020({ strict: true, allErrors: true });
    return ajv.compile(
      JSON.parse(committed(`../generated/standard-0.1/${kind}.schema.json`)) as object,
    );
  };
  const corpus = JSON.parse(committed('../examples/manifest-v1/sample/expectations.json')) as {
    readonly valid: readonly { readonly name: string }[];
  };
  const sample = (name: string): Record<string, unknown> =>
    parse(committed(`../examples/manifest-v1/sample/${name}/manifest.yaml`)) as Record<
      string,
      unknown
    >;

  it.each(corpus.valid.map((entry) => entry.name))(
    '004 v1 통과 표본 %s 가 자기 kind 의 합성 스키마를 통과한다',
    (name) => {
      const manifest = sample(name);
      const validate = schemaFor(String(manifest.kind));

      expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
    },
  );

  it('목록 밖 값, 개수 초과, 필수 누락, 정수 범위를 합성 스키마가 잡는다', () => {
    const validate = schemaFor('model');
    const base = sample('prop-predictor');
    const withDomain = (domain: Record<string, unknown>) => ({ ...base, domain });

    expect(validate(withDomain({ product_level: 'L1', process: ['eddy_current'] }))).toBe(false);
    expect(
      validate(
        withDomain({
          product_level: 'L1',
          process: ['rolling', 'casting', 'machining', 'press-forming'],
        }),
      ),
    ).toBe(false);
    expect(validate(withDomain({ process: ['rolling'] }))).toBe(false);
    expect(
      validate(
        withDomain({ product_level: 'L1', process: ['rolling'], sensors: { channels: 65 } }),
      ),
    ).toBe(false);
    expect(validate(withDomain({ product_level: 'L1', process: ['rolling'], 'x-site': 1 }))).toBe(
      true,
    );
    expect(
      validate({ ...withDomain({ product_level: 'L1', process: ['rolling'] }), standard: '1.0' }),
    ).toBe(false);
  });
});

describe('생성 렌더러 — 갈래', () => {
  const bundle: StandardBundle = {
    version: '0.1.3',
    series: '0.1',
    status: 'published',
    title: '표본',
    codelists: [
      {
        id: 'process-type',
        title: '공정 | 유형',
        values: [
          { id: 'rolling', name: '압연', description: '강재를 롤로 누른다', since: '0.1' },
          {
            id: 'spot-welding',
            name: '점 용접',
            description: '두 판을 | 점으로 붙인다',
            since: '0.1',
            deprecated: { since: '0.1.3', replacedBy: 'rolling', note: '명칭 통일' },
          },
          { id: 'old', name: '옛 값', description: '옛', since: '0.1', deprecated: {} },
        ],
      },
    ],
    profiles: [
      {
        kind: 'function',
        fields: [
          {
            path: 'domain.process',
            type: 'codelist',
            required: false,
            codelist: 'process-type',
            description: '다루는 공정',
            why: '공통 수준 | 경계',
            example: '[rolling]',
          },
        ],
        catCodelist: false,
      },
    ],
  };

  it('patch 가 0 이 아니면 생성 디렉토리가 전체 버전이고, 필수가 없으면 domain 도 필수가 아니다', () => {
    const files = renderGeneratedFiles({ $id: 'urn:g', properties: {}, required: ['id'] }, bundle);
    const schema = JSON.parse(files.get('standard-0.1.3/function.schema.json') ?? '{}') as {
      readonly required: readonly string[];
      readonly properties: { readonly domain: { readonly required?: unknown } };
    };

    expect(generatedDirName(bundle)).toBe('standard-0.1.3');
    expect(schema.required).toEqual(['id']);
    expect(schema.properties.domain.required).toBeUndefined();
    expect(files.get('standard-0.1.3/reference/function.md')).toContain('참조: 불가');
  });

  it('필드 레퍼런스가 뜻, 왜, 예 칸을 싣고 합성 스키마의 domain 필드에 설명을 단다', () => {
    const files = renderGeneratedFiles({ $id: 'urn:g', properties: {}, required: ['id'] }, bundle);
    const schema = JSON.parse(files.get('standard-0.1.3/function.schema.json') ?? '{}') as {
      readonly properties: {
        readonly domain: { readonly properties: Record<string, { readonly description?: string }> };
      };
    };

    expect(files.get('standard-0.1.3/reference/function.md')).toContain(
      '| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |',
    );
    expect(files.get('standard-0.1.3/reference/function.md')).toContain(
      '| 다루는 공정 | 공통 수준 \\| 경계 | `[rolling]` |',
    );
    expect(schema.properties.domain.properties.process?.description).toBe(
      '다루는 공정 (예: [rolling])',
    );
  });

  it('코드 목록 레퍼런스가 폐기 표시, 대체 값, 표 구분자 escape 를 담는다', () => {
    const [list] = bundle.codelists;
    const markdown = list === undefined ? '' : renderCodeListReference(bundle, list);

    expect(markdown).toContain('공정 \\| 유형');
    expect(markdown).toContain('폐기(0.1.3), 대체 `rolling`, 명칭 통일');
    expect(markdown).toContain('| `old` | 옛 값 | 옛 | 0.1 | 폐기() |');
    expect(markdown).toContain('두 판을 \\| 점으로 붙인다');
    expect(markdown).not.toContain('undefined');
  });
});
