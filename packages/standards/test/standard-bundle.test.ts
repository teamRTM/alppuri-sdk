// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import type { StandardBundle, StandardBundleSource } from '../src/standard-bundle.js';
import {
  codeListValueIds,
  findCodeList,
  listedStandardBundles,
  manifestV0RetiredBy,
  parseStandardBundle,
  profileOf,
  resolveStandardBundle,
  STANDARD_BUNDLES,
  StandardBundleError,
  standardBundleOfVersion,
} from '../src/standard-bundle.js';
import { ARTIFACT_KINDS } from '../src/paths.js';

/** 프로필 필드의 설명 칸 셋. */
const doc = { description: '뜻', why: '왜', example: '예' } as const;

const source = (overrides: Partial<StandardBundleSource> = {}): StandardBundleSource => ({
  standard: { version: '0.1.0', status: 'draft', title: '표본' },
  codelists: [
    {
      id: 'process-type',
      title: '공정 유형',
      values: [
        { id: 'eddy-current-inspection', name: '와전류 검사', description: '설명', since: '0.1' },
        {
          id: 'spot-welding',
          name: '점 용접',
          description: '설명',
          since: '0.1',
          deprecated: { since: '0.1', replaced_by: 'eddy-current-inspection', note: '표본' },
        },
      ],
    },
  ],
  profiles: [
    {
      kind: 'model',
      fields: {
        'domain.process': { required: true, codelist: 'process-type', min: 1, max: 3, ...doc },
        'domain.sensors.channels': { type: 'integer', min: 1, max: 64, ...doc },
        'domain.labels': { type: 'string-set', min: 2, max: 64, ...doc },
        'domain.semantic_id': { reserved: true, ...doc },
      },
      interface: { 'cat.codelist': 'allowed' },
    },
  ],
  ...overrides,
});

const bundleAt = (version: string, status: 'draft' | 'published' = 'draft'): StandardBundle => ({
  ...parseStandardBundle(source()),
  version,
  series: version.split('.').slice(0, 2).join('.'),
  status,
});

describe('표준 번들 — 실린 번들', () => {
  it('0.1.0 이 draft 로 실리고 코드 목록 일곱과 kind 다섯의 프로필을 갖는다', () => {
    const bundle = resolveStandardBundle('0.1');

    expect(bundle?.version).toBe('0.1.0');
    expect(bundle?.series).toBe('0.1');
    expect(bundle?.status).toBe('draft');
    expect(bundle?.codelists.map((list) => list.id).sort()).toEqual([
      'function-role',
      'judgement-2class',
      'material-class',
      'process-type',
      'product-level',
      'retrain-mode',
      'sensor-type',
    ]);
    expect(bundle?.profiles.map((profile) => profile.kind).sort()).toEqual(
      [...ARTIFACT_KINDS].sort(),
    );
  });

  it('모든 프로필의 codelist 참조가 같은 번들의 코드 목록을 가리킨다', () => {
    const dangling = STANDARD_BUNDLES.flatMap((bundle) =>
      bundle.profiles.flatMap((profile) =>
        profile.fields
          .filter((field) => field.codelist !== undefined)
          .filter((field) => findCodeList(bundle, field.codelist ?? '') === undefined)
          .map((field) => `${bundle.version}/${profile.kind}/${field.path}`),
      ),
    );

    expect(dangling).toEqual([]);
  });

  it('표본이 쓰는 값이 초안 목록에 있다', () => {
    const bundle = resolveStandardBundle('0.1');
    const ids = (id: string): readonly string[] =>
      bundle === undefined ? [] : codeListValueIds(findCodeList(bundle, id));

    expect(ids('process-type')).toContain('eddy-current-inspection');
    expect(ids('sensor-type')).toContain('eddy-current-probe');
    expect(ids('material-class')).toContain('SPCC');
    expect(ids('retrain-mode')).toEqual(['full', 'adapt']);
    expect(ids('judgement-2class')).toEqual(['OK', 'NG']);
    expect(ids('function-role')).toEqual([
      'validation',
      'preprocessing',
      'feature-extraction',
      'synthesis',
    ]);
    expect(ids('product-level')).toEqual(['L1', 'L2', 'L3']);
  });
});

describe('표준 번들 — 선언 버전 해석', () => {
  const bundles = [bundleAt('0.1.0'), bundleAt('0.1.2'), bundleAt('0.1.10'), bundleAt('1.0.0')];

  it('major.minor 선언은 그 계열의 최신 patch 로 해석한다(수치 비교)', () => {
    expect(resolveStandardBundle('0.1', bundles)?.version).toBe('0.1.10');
    expect(resolveStandardBundle('1.0', bundles)?.version).toBe('1.0.0');
  });

  it('계열에 published patch 가 있으면 그 위의 draft patch 는 무시한다(발행 뒤 차단 우회 방지)', () => {
    const mixed = [
      bundleAt('0.1.0', 'published'),
      bundleAt('0.1.2', 'published'),
      bundleAt('0.1.10'),
      bundleAt('1.0.0'),
      bundleAt('1.0.1'),
    ];

    expect(resolveStandardBundle('0.1', mixed)).toMatchObject({
      version: '0.1.2',
      status: 'published',
    });
    expect(
      resolveStandardBundle('0.1', [bundleAt('0.1.0', 'published'), bundleAt('0.1.1')]),
    ).toMatchObject({
      version: '0.1.0',
      status: 'published',
    });
    expect(resolveStandardBundle('1.0', mixed)?.version).toBe('1.0.1');
  });

  it.each(['0.8', '0.1.0', '9', '', 'v0.1', '0.1 '])(
    '검증기에 없는 버전이거나 major.minor 가 아니면 undefined 다: %j',
    (declared) => {
      expect(resolveStandardBundle(declared, bundles)).toBeUndefined();
    },
  );

  it('kind 로 프로필을, id 로 코드 목록을 찾고 없으면 undefined 다', () => {
    const bundle = bundleAt('0.1.0');

    expect(profileOf(bundle, 'model')?.catCodelist).toBe(true);
    expect(profileOf(bundle, 'dataset')).toBeUndefined();
    expect(findCodeList(bundle, 'process-type')?.title).toBe('공정 유형');
    expect(findCodeList(bundle, 'toString')).toBeUndefined();
    expect(codeListValueIds(undefined)).toEqual([]);
    expect(standardBundleOfVersion('0.1.0')?.status).toBe('draft');
    expect(standardBundleOfVersion('none')).toBeUndefined();
  });
});

describe('표준 번들 — 정본 파싱', () => {
  it('snake_case 정본을 정규화하고 필드 종류를 가른다', () => {
    const bundle = parseStandardBundle(source());
    const fields = profileOf(bundle, 'model')?.fields ?? [];

    expect(bundle.series).toBe('0.1');
    expect(bundle.codelists[0]?.values[1]?.deprecated).toEqual({
      since: '0.1',
      replacedBy: 'eddy-current-inspection',
      note: '표본',
    });
    expect(fields.map((field) => [field.path, field.type, field.required])).toEqual([
      ['domain.process', 'codelist', true],
      ['domain.sensors.channels', 'integer', false],
      ['domain.labels', 'string-set', false],
      ['domain.semantic_id', 'reserved', false],
    ]);
    expect(fields.map((field) => [field.description, field.why, field.example])).toEqual(
      fields.map(() => ['뜻', '왜', '예']),
    );
    expect(bundle.codelists[0]?.values.map((value) => value.description)).toEqual(['설명', '설명']);
  });

  it('published 번들은 offset 이 있는 발행 시각을 받는다', () => {
    const bundle = parseStandardBundle(
      source({
        standard: {
          version: '0.1.1',
          status: 'published',
          title: '표본',
          published_at: '2027-01-04T10:00:00+09:00',
        },
      }),
    );

    expect(bundle.status).toBe('published');
    expect(bundle.publishedAt).toBe('2027-01-04T10:00:00+09:00');
  });

  const broken = (overrides: Partial<StandardBundleSource>): (() => unknown) => {
    return () => parseStandardBundle(source(overrides));
  };
  const model = (fields: Record<string, unknown>): StandardBundleSource['profiles'] => [
    { kind: 'model', fields },
  ];

  it.each([
    ['status 어휘 밖', { standard: { version: '0.1.0', status: 'final', title: 't' } }, 'status'],
    ['version 형식', { standard: { version: '0.1', status: 'draft', title: 't' } }, 'version'],
    [
      'offset 없는 발행 시각',
      {
        standard: {
          version: '0.1.0',
          status: 'draft',
          title: 't',
          // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력이다.
          published_at: '2027-01-04 10:00',
        },
      },
      'published_at',
    ],
    ['codelist 가 객체가 아님', { codelists: ['x'] }, 'codelists[0]'],
    [
      '값 id 중복',
      {
        codelists: [
          {
            id: 'a',
            title: 't',
            values: [
              { id: 'x', name: 'n', description: 'd', since: '0.1' },
              { id: 'x', name: 'n', description: 'd', since: '0.1' },
            ],
          },
        ],
        profiles: [],
      },
      'a/x',
    ],
    [
      '폐기 대체 값이 목록에 없음',
      {
        codelists: [
          {
            id: 'a',
            title: 't',
            values: [
              {
                id: 'x',
                name: 'n',
                description: 'd',
                since: '0.1',
                deprecated: { replaced_by: 'y' },
              },
            ],
          },
        ],
        profiles: [],
      },
      'a/x',
    ],
    [
      '코드 목록 id 중복',
      { codelists: [...source().codelists, ...source().codelists] },
      'process-type',
    ],
    ['모르는 kind', { profiles: [{ kind: 'space', fields: {} }] }, 'profiles[0]'],
    ['kind 중복', { profiles: [...source().profiles, ...source().profiles] }, 'model'],
    [
      '경로가 domain 밖',
      { profiles: model({ 'run.port': { reserved: true, ...doc } }) },
      'run.port',
    ],
    [
      '없는 코드 목록 참조',
      { profiles: model({ 'domain.process': { codelist: 'nope', min: 1, max: 1, ...doc } }) },
      'domain.process',
    ],
    [
      'min 이 max 보다 큼',
      {
        profiles: model({ 'domain.process': { codelist: 'process-type', min: 3, max: 1, ...doc } }),
      },
      'domain.process',
    ],
    [
      '모르는 필드 type',
      { profiles: model({ 'domain.x': { type: 'float', ...doc } }) },
      'domain.x',
    ],
    ['제약이 객체가 아님', { profiles: model({ 'domain.x': 3 }) }, 'domain.x'],
    [
      '코드 목록 값 설명 누락',
      {
        codelists: [{ id: 'a', title: 't', values: [{ id: 'x', name: 'n', since: '0.1' }] }],
        profiles: [],
      },
      'a/x.description',
    ],
    [
      '코드 목록 값 설명이 빈 문자열',
      {
        codelists: [
          { id: 'a', title: 't', values: [{ id: 'x', name: 'n', description: '', since: '0.1' }] },
        ],
        profiles: [],
      },
      'a/x.description',
    ],
    ...(['description', 'why', 'example'] as const).map(
      (key) =>
        [
          `프로필 필드 ${key} 누락`,
          {
            profiles: model({
              'domain.labels': {
                type: 'string-set',
                ...Object.fromEntries(Object.entries(doc).filter(([name]) => name !== key)),
              },
            }),
          },
          `domain.labels.${key}`,
        ] as const,
    ),
  ] as const)('%s 는 위치를 담아 거부한다', (_name, overrides, where) => {
    expect(broken(overrides as Partial<StandardBundleSource>)).toThrow(StandardBundleError);
    expect(broken(overrides as Partial<StandardBundleSource>)).toThrow(where);
  });
});

describe('표준 번들 — 발행 메타', () => {
  const meta = (standard: Record<string, unknown>): StandardBundle =>
    parseStandardBundle(source({ standard: { version: '0.1.0', title: '표본', ...standard } }));

  it('draft 는 발행 예정일을, published 는 발행일을 싣고 시험 전용과 v0 은퇴 표시를 정규화한다', () => {
    const draft = meta({
      status: 'draft',
      planned_publish_at: '2027-01-04T10:00:00+09:00',
      retires_manifest_v0: true,
    });
    const fixture = meta({
      status: 'published',
      published_at: '2026-09-30T00:00:00Z',
      test_only: true,
    });

    expect(draft.plannedPublishAt).toBe('2027-01-04T10:00:00+09:00');
    expect(draft.retiresManifestV0).toBe(true);
    expect(draft.testOnly).toBeUndefined();
    expect(fixture.testOnly).toBe(true);
    expect(fixture.retiresManifestV0).toBeUndefined();
    expect(meta({ status: 'draft' })).not.toHaveProperty('plannedPublishAt');
  });

  it.each([
    ['published 인데 발행일이 없음', { status: 'published' }, 'published_at'],
    [
      'draft 인데 발행일이 있음',
      { status: 'draft', published_at: '2027-01-04T10:00:00+09:00' },
      'published_at',
    ],
    [
      'published 인데 발행 예정일이 남음',
      {
        status: 'published',
        published_at: '2027-01-04T10:00:00+09:00',
        planned_publish_at: '2027-01-04T10:00:00+09:00',
      },
      'planned_publish_at',
    ],
    ['offset 없는 발행 예정일', { status: 'draft', planned_publish_at: '2027-01-04' }, 'planned'],
    ['boolean 이 아닌 표시', { status: 'draft', test_only: 'yes' }, 'test_only'],
    ['boolean 이 아닌 v0 은퇴', { status: 'draft', retires_manifest_v0: 1 }, 'retires_manifest_v0'],
  ] as const)('%s 는 위치를 담아 거부한다', (_name, standard, where) => {
    expect(() => meta(standard)).toThrow(StandardBundleError);
    expect(() => meta(standard)).toThrow(where);
  });

  it('v0 은퇴는 v0 을 은퇴시키는 published 번들이 있을 때만이다', () => {
    const retiring = { ...bundleAt('0.1.0'), retiresManifestV0: true } as StandardBundle;

    expect(manifestV0RetiredBy([retiring])).toBeUndefined();
    expect(manifestV0RetiredBy([bundleAt('0.1.0', 'published')])).toBeUndefined();
    expect(manifestV0RetiredBy([{ ...retiring, status: 'published' }])?.version).toBe('0.1.0');
  });

  it('실린 번들 중 v0 을 은퇴시키는 published 번들은 아직 없다(0.1 은 draft, 시험 번들은 은퇴 표시가 없다)', () => {
    expect(manifestV0RetiredBy()).toBeUndefined();
  });

  it('사용자 목록은 시험 전용 번들을 뺀다', () => {
    const fixture = { ...bundleAt('0.0.0', 'published'), testOnly: true } as StandardBundle;

    expect(listedStandardBundles([bundleAt('0.1.0'), fixture]).map((b) => b.version)).toEqual([
      '0.1.0',
    ]);
    expect(listedStandardBundles().every((bundle) => bundle.testOnly !== true)).toBe(true);
  });
});
