// SPDX-License-Identifier: AGPL-3.0-only
/**
 * chaining 5규칙 — 각각 양성과 음성을 쌍으로 둔다.
 * 순환, 미선언 경로, product 강등, processing 대조, lineage 승계.
 */
import { describe, expect, it } from 'vitest';

import type { ChainingGraph } from '../src/checks/chaining/index.js';
import type { FindingDetail } from '../src/findings.js';
import {
  buildChainingGraph,
  checkChaining,
  checkCycles,
  checkDeclaredPaths,
  checkLineageInheritance,
  checkProcessingMatch,
  checkProductDowngrade,
  findCycles,
  INHERITED_META_FIELDS,
  isStricterThan,
  lineagePairs,
  REPO_NODE_PREFIX,
  upstreamsOf,
} from '../src/checks/chaining/index.js';
import { asDocument } from './fakes/target-document.js';
import { loadFixture } from './fixture-corpus.js';

type ModelSpec = {
  readonly id: string;
  readonly level?: 'L1' | 'L2' | 'L3';
  readonly from?: { readonly kind: 'model' | 'repo' | 'target'; readonly ref: string };
};

const model = (spec: ModelSpec): Record<string, unknown> => ({
  model_id: spec.id,
  ...(spec.level === undefined ? {} : { product_level: spec.level }),
  ...(spec.from === undefined
    ? {}
    : {
        input_from:
          spec.from.kind === 'model'
            ? { kind: 'model', model_id: spec.from.ref }
            : spec.from.kind === 'repo'
              ? { kind: 'repo', repo: spec.from.ref }
              : { kind: 'target', target: spec.from.ref },
      }),
});

const moduleManifest = (specs: readonly ModelSpec[], path = 'module.json') =>
  asDocument({ standard_version: 'v0.1-draft', models: specs.map(model) }, path);

type EnvelopeSpec = {
  readonly unitId: string;
  readonly product?: Record<string, unknown>;
  readonly recipe?: string;
  readonly stage?: string;
  readonly sources?: readonly string[];
  readonly lineage?: readonly (readonly [string, string])[];
  readonly processing?: readonly (readonly [string, string])[];
};

const envelope = (spec: EnvelopeSpec, path = `${spec.unitId}.json`) =>
  asDocument(
    {
      meta: {
        unit_id: spec.unitId,
        product: spec.product ?? { level: 'L2', lot: 'LOT-1' },
        recipe: spec.recipe ?? 'RCP-1',
        stage: spec.stage ?? 'press',
        sources: spec.sources ?? [],
        lineage: (spec.lineage ?? []).map(([id, version]) => ({ model_id: id, version })),
        processing: (spec.processing ?? []).map(([id, version]) => ({
          function_id: id,
          version,
        })),
      },
      payload: { kind: 'inline', data: {} },
    },
    path,
  );

const functionDeclaration = (id: string, version: string) =>
  asDocument({ function_id: id, version }, `${id}.json`);

const details = (
  findings: readonly { readonly detail: FindingDetail }[],
): readonly FindingDetail[] => findings.map((finding) => finding.detail);

describe('그래프 구성', () => {
  it('input_from 방향은 상류 → 하류다', () => {
    const graph = buildChainingGraph([
      moduleManifest([
        { id: 'cleaner' },
        { id: 'detector', from: { kind: 'model', ref: 'cleaner' } },
      ]),
    ]);

    expect(graph.edges.map((edge) => `${edge.from}>${edge.to}`)).toEqual(['cleaner>detector']);
    expect(upstreamsOf(graph, 'detector')).toEqual(['cleaner']);
    expect(upstreamsOf(graph, 'cleaner')).toEqual([]);
  });

  it('다른 repo 참조는 접두사가 붙은 노드가 되고, target 입력은 간선을 만들지 않는다', () => {
    const graph = buildChainingGraph([
      moduleManifest([
        { id: 'normalizer', from: { kind: 'repo', ref: 'altim/press-crack-detector' } },
        { id: 'raw', from: { kind: 'target', ref: 'press-line-2/load-cell' } },
      ]),
    ]);

    expect(graph.nodes.map((node) => node.id)).toEqual([
      'normalizer',
      'raw',
      `${REPO_NODE_PREFIX}altim/press-crack-detector`,
    ]);
    expect(graph.edges).toHaveLength(1);
  });

  it('같은 모델을 여러 문서가 선언하면 선언 자리가 모두 남는다', () => {
    const graph = buildChainingGraph([
      moduleManifest([{ id: 'detector', level: 'L2' }], 'b-module.json'),
      asDocument({ model_id: 'detector', product_level: 'L2' }, 'a-manifest.json'),
    ]);

    expect(graph.nodes[0]?.declaredAt).toEqual([
      { path: 'a-manifest.json', pointer: '' },
      { path: 'b-module.json', pointer: '/models/0' },
    ]);
  });

  it('매니페스트가 없으면 선언이 없다고 표시한다', () => {
    expect(buildChainingGraph([envelope({ unitId: 'u1' })]).hasDeclarations).toBe(false);
    expect(buildChainingGraph([moduleManifest([{ id: 'a' }])]).hasDeclarations).toBe(true);
  });

  it('같은 입력이면 그래프가 완전히 같다 (Map 순회 누출 없음)', () => {
    const documents = [
      moduleManifest([
        { id: 'zeta', level: 'L1', from: { kind: 'model', ref: 'alpha' } },
        { id: 'alpha', level: 'L1' },
        { id: 'mid', level: 'L2', from: { kind: 'model', ref: 'zeta' } },
      ]),
    ];

    expect(JSON.stringify(buildChainingGraph(documents))).toBe(
      JSON.stringify(buildChainingGraph(documents)),
    );
  });

  it('model_id 가 없는 항목은 노드가 되지 않는다', () => {
    expect(buildChainingGraph([asDocument({ models: [{ purpose: '이름 없음' }] })]).nodes).toEqual(
      [],
    );
  });
});

describe('순환 참조', () => {
  it('R05 fixture 의 2-사이클을 검출하고 노드 배열을 담는다', () => {
    const graph = buildChainingGraph([
      asDocument(loadFixture('invalid/R05/module-manifest.cycle.json'), 'module.json'),
    ]);
    const findings = checkCycles(graph);

    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]?.ruleId).toBe('R05');
    expect(details(findings)).toContainEqual({
      kind: 'chaining-cycle',
      cycle: ['press-crack-detector', 'press-quality-aggregator'],
    });
  });

  it('자기 참조(길이 1 사이클)도 검출한다', () => {
    const graph = buildChainingGraph([
      moduleManifest([{ id: 'loop', from: { kind: 'model', ref: 'loop' } }]),
    ]);

    expect(findCycles(graph)).toEqual([['loop']]);
    expect(details(checkCycles(graph))).toEqual([{ kind: 'chaining-cycle', cycle: ['loop'] }]);
  });

  it('3-사이클도 가장 작은 id 가 앞에 오도록 정규화한다', () => {
    const graph = buildChainingGraph([
      moduleManifest([
        { id: 'c', from: { kind: 'model', ref: 'b' } },
        { id: 'a', from: { kind: 'model', ref: 'c' } },
        { id: 'b', from: { kind: 'model', ref: 'a' } },
      ]),
    ]);

    expect(findCycles(graph)).toEqual([['a', 'b', 'c']]);
  });

  it('직렬 chaining 에는 사이클이 없다', () => {
    const graph = buildChainingGraph([
      asDocument(loadFixture('valid/module-manifest.three-models.json'), 'module.json'),
    ]);

    expect(findCycles(graph)).toEqual([]);
    expect(checkCycles(graph)).toEqual([]);
  });

  it('한 그래프에 사이클이 둘이면 둘 다 낸다', () => {
    const graph = buildChainingGraph([
      moduleManifest([
        { id: 'a', from: { kind: 'model', ref: 'b' } },
        { id: 'b', from: { kind: 'model', ref: 'a' } },
        { id: 'y', from: { kind: 'model', ref: 'z' } },
        { id: 'z', from: { kind: 'model', ref: 'y' } },
      ]),
    ]);

    expect(findCycles(graph)).toEqual([
      ['a', 'b'],
      ['y', 'z'],
    ]);
  });
});

describe('미선언 경로', () => {
  const manifest = moduleManifest([
    { id: 'detector' },
    { id: 'scorer', from: { kind: 'model', ref: 'detector' } },
  ]);

  it('선언되지 않은 (from, to) 쌍을 담아 잡는다', () => {
    const result = envelope({
      unitId: 'u1',
      lineage: [
        ['detector', '1.0.0'],
        ['stranger', '1.0.0'],
      ],
    });
    const graph = buildChainingGraph([manifest]);
    const findings = checkDeclaredPaths(graph, [manifest, result]);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'R05',
      path: 'u1.json',
      pointer: '/meta/lineage/1',
      detail: { kind: 'chaining-undeclared-path', from: 'detector', to: 'stranger' },
    });
  });

  it('선언된 경로는 통과한다', () => {
    const result = envelope({
      unitId: 'u1',
      lineage: [
        ['detector', '1.0.0'],
        ['scorer', '1.0.0'],
      ],
    });

    expect(checkDeclaredPaths(buildChainingGraph([manifest]), [manifest, result])).toEqual([]);
  });

  it('lineage 가 1건이면 쌍이 없어 판정할 것이 없다', () => {
    expect(lineagePairs([{ model_id: 'a', version: '1.0.0' }])).toEqual([]);
    expect(lineagePairs('배열이 아니다')).toEqual([]);
  });

  it('매니페스트가 없는 대상에서는 판정하지 않는다 (선언되지 않았다고 말할 근거가 없다)', () => {
    const result = envelope({
      unitId: 'u1',
      lineage: [
        ['a', '1.0.0'],
        ['b', '1.0.0'],
      ],
    });

    expect(checkDeclaredPaths(buildChainingGraph([result]), [result])).toEqual([]);
  });
});

describe('product 강등 규칙', () => {
  it('격자 순서로 강함을 판정한다', () => {
    expect(isStricterThan('L1', 'L3')).toBe(true);
    expect(isStricterThan('L3', 'L1')).toBe(false);
    expect(isStricterThan('L2', 'L2')).toBe(false);
  });

  it('매니페스트: 상류가 L3 인데 L1 을 선언하면 선언 수준과 계산 수준을 함께 담아 잡는다', () => {
    const manifest = moduleManifest([
      { id: 'window-aggregator', level: 'L3' },
      { id: 'piece-scorer', level: 'L1', from: { kind: 'model', ref: 'window-aggregator' } },
    ]);
    const findings = checkProductDowngrade(buildChainingGraph([manifest]), [manifest]);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'R05',
      path: 'module.json',
      pointer: '/models/1/product_level',
      detail: {
        kind: 'chaining-product-downgrade',
        declaredLevel: 'L1',
        computedLevel: 'L3',
        sources: ['window-aggregator'],
      },
    });
  });

  it('매니페스트: 느슨해지는 방향(L1 → L2)은 통과한다', () => {
    const manifest = moduleManifest([
      { id: 'piece', level: 'L1' },
      { id: 'lot', level: 'L2', from: { kind: 'model', ref: 'piece' } },
    ]);

    expect(checkProductDowngrade(buildChainingGraph([manifest]), [manifest])).toEqual([]);
  });

  it('매니페스트: 상류 수준을 모르면 판정하지 않는다', () => {
    const manifest = moduleManifest([
      { id: 'normalizer', level: 'L1', from: { kind: 'repo', ref: 'altim/other' } },
    ]);

    expect(checkProductDowngrade(buildChainingGraph([manifest]), [manifest])).toEqual([]);
  });

  it('봉투: 서로 다른 lot 의 L1 원천을 집계하면서 L1 을 선언하면 계산 수준 L3 과 함께 잡는다', () => {
    const first = envelope({
      unitId: 'U1',
      product: { level: 'L1', serial: 'SER-1', lot: 'LOT-1' },
    });
    const second = envelope({
      unitId: 'U2',
      product: { level: 'L1', serial: 'SER-2', lot: 'LOT-2' },
    });
    const aggregate = envelope({
      unitId: 'AGG',
      product: { level: 'L1', serial: 'SER-AGG', lot: 'LOT-1' },
      sources: ['U1', 'U2'],
    });
    const documents = [first, second, aggregate];
    const findings = checkProductDowngrade(buildChainingGraph(documents), documents);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      path: 'AGG.json',
      pointer: '/meta/product/level',
      detail: {
        kind: 'chaining-product-downgrade',
        declaredLevel: 'L1',
        computedLevel: 'L3',
        sources: ['U1', 'U2'],
      },
    });
  });

  it('봉투: 같은 lot 원천을 집계하며 L2 를 선언하면 통과한다', () => {
    const first = envelope({ unitId: 'U1', product: { level: 'L1', serial: 'S1', lot: 'LOT-1' } });
    const second = envelope({ unitId: 'U2', product: { level: 'L1', serial: 'S2', lot: 'LOT-1' } });
    const aggregate = envelope({
      unitId: 'AGG',
      product: { level: 'L2', lot: 'LOT-1' },
      sources: ['U1', 'U2'],
    });
    const documents = [first, second, aggregate];

    expect(checkProductDowngrade(buildChainingGraph(documents), documents)).toEqual([]);
  });

  it('봉투: 원천이 1건이면 집계가 아니고, 원천이 대상에 없으면 대조하지 않는다', () => {
    const single = envelope({
      unitId: 'AGG',
      product: { level: 'L1', serial: 'S' },
      sources: ['U1'],
    });
    const absent = envelope({
      unitId: 'AGG2',
      product: { level: 'L1', serial: 'S' },
      sources: ['미상1', '미상2'],
    });

    expect(checkProductDowngrade(buildChainingGraph([single]), [single])).toEqual([]);
    expect(checkProductDowngrade(buildChainingGraph([absent]), [absent])).toEqual([]);
  });

  it('봉투: product 형식이 깨졌으면 판정하지 않는다 (스키마 소관)', () => {
    const broken = envelope({ unitId: 'AGG', product: { level: 'L9' }, sources: ['U1', 'U2'] });

    expect(checkProductDowngrade(buildChainingGraph([broken]), [broken])).toEqual([]);
  });
});

describe('processing 대조', () => {
  const declaration = functionDeclaration('load-window-extractor', '0.4.1');

  it('식별자는 같고 버전만 다르면 잡는다', () => {
    const result = envelope({ unitId: 'u1', processing: [['load-window-extractor', '0.4.2']] });
    const findings = checkProcessingMatch([declaration, result]);

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: 'R05',
      pointer: '/meta/processing/0',
      detail: {
        kind: 'chaining-processing-mismatch',
        functionId: 'load-window-extractor',
        version: '0.4.2',
        reason: 'version_mismatch',
        declaredVersions: ['0.4.1'],
      },
    });
  });

  it('선언에 없는 식별자는 unknown_function 이다', () => {
    const result = envelope({ unitId: 'u1', processing: [['ghost', '1.0.0']] });

    expect(details(checkProcessingMatch([declaration, result]))).toEqual([
      {
        kind: 'chaining-processing-mismatch',
        functionId: 'ghost',
        version: '1.0.0',
        reason: 'unknown_function',
        declaredVersions: [],
      },
    ]);
  });

  it('식별자와 버전이 맞으면 통과한다 (여러 버전 선언도 받는다)', () => {
    const result = envelope({ unitId: 'u1', processing: [['load-window-extractor', '0.5.0']] });
    const second = asDocument(
      { function_id: 'load-window-extractor', version: '0.5.0' },
      'other.json',
    );

    expect(checkProcessingMatch([declaration, second, result])).toEqual([]);
  });

  it('function 선언이 없으면 대조 상대가 없어 판정하지 않는다', () => {
    const result = envelope({ unitId: 'u1', processing: [['ghost', '1.0.0']] });

    expect(checkProcessingMatch([result])).toEqual([]);
  });

  it('버전이 없는 function 선언은 카탈로그에 들어가지 않는다', () => {
    const result = envelope({ unitId: 'u1', processing: [['load-window-extractor', '0.4.1']] });
    const broken = asDocument({ function_id: 'load-window-extractor' }, 'broken.json');

    expect(checkProcessingMatch([broken, declaration, result])).toEqual([]);
  });
});

describe('lineage 승계', () => {
  const source = envelope({
    unitId: 'U-SRC',
    recipe: 'RCP-1',
    stage: 'press',
    lineage: [['detector', '1.2.0']],
  });

  it('원천 meta 를 승계하고 lineage 를 덧붙이면 통과한다', () => {
    const result = envelope({
      unitId: 'U-RESULT',
      recipe: 'RCP-1',
      stage: 'press',
      sources: ['U-SRC'],
      lineage: [
        ['detector', '1.2.0'],
        ['scorer', '0.1.0'],
      ],
    });

    expect(checkLineageInheritance([source, result])).toEqual([]);
  });

  it('승계해야 하는 meta 필드가 달라지면 누락 목록에 담는다', () => {
    const result = envelope({
      unitId: 'U-RESULT',
      recipe: 'RCP-CHANGED',
      stage: 'press',
      sources: ['U-SRC'],
      lineage: [
        ['detector', '1.2.0'],
        ['scorer', '0.1.0'],
      ],
    });

    expect(details(checkLineageInheritance([source, result]))).toEqual([
      {
        kind: 'chaining-lineage',
        sourceUnitId: 'U-SRC',
        missingMetaFields: ['recipe'],
        droppedLineage: [],
      },
    ]);
  });

  it('lineage 를 덮어쓰면 잘린 항목을 담는다', () => {
    const result = envelope({
      unitId: 'U-RESULT',
      recipe: 'RCP-1',
      stage: 'press',
      sources: ['U-SRC'],
      lineage: [['scorer', '0.1.0']],
    });

    expect(details(checkLineageInheritance([source, result]))).toEqual([
      {
        kind: 'chaining-lineage',
        sourceUnitId: 'U-SRC',
        missingMetaFields: [],
        droppedLineage: ['detector@1.2.0'],
      },
    ]);
  });

  it('버전만 바꿔치기해도 잘린 항목으로 잡는다', () => {
    const result = envelope({
      unitId: 'U-RESULT',
      sources: ['U-SRC'],
      lineage: [['detector', '9.9.9']],
    });

    expect(
      details(checkLineageInheritance([source, result])).map((detail) =>
        detail.kind === 'chaining-lineage' ? detail.droppedLineage : [],
      ),
    ).toEqual([['detector@1.2.0']]);
  });

  it('승계 대상 필드는 recipe 와 stage 다', () => {
    expect([...INHERITED_META_FIELDS]).toEqual(['recipe', 'stage']);
  });

  it('대상에 없는 원천은 대조하지 않는다', () => {
    const result = envelope({ unitId: 'U-RESULT', sources: ['없는-원천'] });

    expect(checkLineageInheritance([result])).toEqual([]);
  });
});

describe('checkChaining — 5검사 조합', () => {
  it('정상 fixture 묶음에서 위반이 없다', () => {
    const documents = [
      asDocument(loadFixture('valid/module-manifest.three-models.json'), 'module.json'),
      asDocument(loadFixture('valid/function-declaration.preprocessing.json'), 'function.json'),
      asDocument(loadFixture('valid/envelope.inline.json'), 'envelope-inline.json'),
      asDocument(loadFixture('valid/envelope.objectstore.json'), 'envelope-objectstore.json'),
    ];

    expect(checkChaining(documents)).toEqual([]);
  });

  it('순환 fixture 에서 R05 가 나온다', () => {
    const findings = checkChaining([
      asDocument(loadFixture('invalid/R05/module-manifest.cycle.json'), 'module.json'),
    ]);

    expect(findings.map((finding) => finding.ruleId)).toEqual(['R05', 'R05']);
  });

  it('같은 입력을 두 번 검사하면 결과가 완전히 같다', () => {
    const documents = [
      moduleManifest([
        { id: 'b', level: 'L1', from: { kind: 'model', ref: 'a' } },
        { id: 'a', level: 'L3' },
      ]),
      envelope({
        unitId: 'u1',
        lineage: [
          ['a', '1.0.0'],
          ['ghost', '1.0.0'],
        ],
      }),
    ];

    expect(JSON.stringify(checkChaining(documents))).toBe(JSON.stringify(checkChaining(documents)));
  });
});

describe('경계 입력', () => {
  it('사이클 진입 노드가 가장 작은 id 가 아니어도 정규화한다', () => {
    const graph = buildChainingGraph([
      moduleManifest([
        { id: 'a', from: { kind: 'target', ref: 'line-1' } },
        { id: 'c', from: { kind: 'model', ref: 'a' } },
        { id: 'b', from: { kind: 'model', ref: 'c' } },
      ]),
      // 같은 모델을 다른 선언이 다른 상류로 선언하면 사이클이 생긴다(선언 불일치).
      asDocument({ model_id: 'c', input_from: { kind: 'model', model_id: 'b' } }, 'model.json'),
    ]);

    expect(findCycles(graph)).toEqual([['b', 'c']]);
  });

  it('그래프에 없는 노드를 가리키는 간선이 있어도 죽지 않는다', () => {
    const site = { path: 'module.json', pointer: '/models/0' };
    const graph: ChainingGraph = {
      hasDeclarations: true,
      nodes: [{ id: 'a', declaredLevel: null, declaredAt: [site] }],
      edges: [{ from: 'a', to: 'ghost', site }],
    };

    expect(findCycles(graph)).toEqual([]);
  });

  it('lineage 승계는 판정 대상이 아닌 봉투를 건너뛴다', () => {
    const documents = [
      // unit_id 가 문자열이 아니면 원천 색인에 들어가지 않는다.
      asDocument({ meta: { unit_id: 7, sources: ['u1'] }, payload: {} }, 'a.json'),
      // sources 가 배열이 아니면 대조할 원천이 없다.
      asDocument({ meta: { unit_id: 'u1', sources: 'u2' }, payload: {} }, 'b.json'),
      // 문자열이 아닌 원천 항목과 자기 참조는 걸러진다.
      asDocument({ meta: { unit_id: 'u2', sources: [3, 'u2', 'ghost'] }, payload: {} }, 'c.json'),
    ];

    expect(checkLineageInheritance(documents)).toEqual([]);
  });

  it('lineage 항목이 1개면 대조할 쌍이 없다', () => {
    expect(lineagePairs([{ model_id: 'only', version: '1.0.0' }])).toEqual([]);
    expect(lineagePairs('not-an-array')).toEqual([]);
  });
});
