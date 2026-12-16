// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R12 라이선스(선언 유무와 헤더 일치)와 warn 6건(W13~W18).
 *
 * 두 축을 본다.
 * 1. R12 의 두 갈래가 **서로 다른 detail** 로 나온다 — 미선언은 `license-undeclared`,
 *    헤더 불일치는 `license-header-mismatch` 다. 하나로 뭉개면 사용자가 무엇을 고칠지 모른다.
 * 2. warn 은 `level: warn` 으로만 나오고 verdict 를 reject 로 만들지 않는다.
 */
import { RULES } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { checkLicense, SOURCE_EXTENSIONS, spdxIdentifier } from '../src/checks/license.js';
import {
  checkWarnings,
  DQCV_DIMENSIONS,
  FORBIDDEN_DOC_TERMS,
  ISA95_VOCABULARY,
  REQUIRED_FRONTMATTER_KEYS,
} from '../src/checks/warnings.js';
import { parseTargetDocuments } from '../src/documents.js';
import type { Finding } from '../src/findings.js';
import { computeVerdict } from '../src/findings.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import { loadFixture, readFixtureText } from './fixture-corpus.js';

const run = (
  entries: Readonly<Record<string, string>>,
): { readonly license: readonly Finding[]; readonly warnings: readonly Finding[] } => {
  const files = memoryFileSource(entries);
  const { documents } = parseTargetDocuments(files);
  return { license: checkLicense(files, documents), warnings: checkWarnings(files, documents) };
};

const detailKinds = (findings: readonly Finding[]): readonly string[] =>
  [...new Set(findings.map((finding) => finding.detail.kind))].sort();

const forRule = (findings: readonly Finding[], ruleId: string): readonly Finding[] =>
  findings.filter((finding) => finding.ruleId === ruleId);

const APACHE_MANIFEST = readFixtureText('valid/model-manifest.full.json');
const NO_LICENSE_MANIFEST = readFixtureText('invalid/R12/model-manifest.no-license.json');

describe('R12 — 라이선스 선언과 헤더', () => {
  it('선언이 있고 헤더가 일치하면 아무것도 내지 않는다', () => {
    const { license } = run({
      'manifest.json': APACHE_MANIFEST,
      'src/serve.py': '# SPDX-License-Identifier: Apache-2.0\nprint(1)\n',
    });

    expect(license).toEqual([]);
  });

  it('선언 없음은 license-undeclared 다', () => {
    const { license } = run({ 'manifest.json': NO_LICENSE_MANIFEST });

    expect(license.map((finding) => finding.detail.kind)).toEqual(['license-undeclared']);
    expect(license[0]?.ruleId).toBe('R12');
    expect(license[0]?.pointer).toBe('/license');
    expect(license[0]?.path).toBe('manifest.json');
  });

  it('헤더 불일치는 license-header-mismatch 로 별개 detail 이다', () => {
    const { license } = run({
      'manifest.json': APACHE_MANIFEST,
      'src/serve.py': '# SPDX-License-Identifier: GPL-3.0-only\nprint(1)\n',
    });

    expect(license).toHaveLength(1);
    expect(license[0]?.detail).toEqual({
      kind: 'license-header-mismatch',
      declared: 'Apache-2.0',
      found: 'GPL-3.0-only',
    });
    expect(license[0]?.path).toBe('src/serve.py');
  });

  it('헤더가 아예 없으면 found 가 null 이다', () => {
    const { license } = run({ 'manifest.json': APACHE_MANIFEST, 'src/serve.py': 'print(1)\n' });

    expect(license[0]?.detail).toEqual({
      kind: 'license-header-mismatch',
      declared: 'Apache-2.0',
      found: null,
    });
  });

  it('두 갈래가 한 업로드에서 각각 다른 detail 로 함께 나온다', () => {
    const { license } = run({
      'manifest.json': NO_LICENSE_MANIFEST,
      'function.json': JSON.stringify({
        ...(loadFixture('valid/function-declaration.retrain.json') as object),
      }),
      'src/serve.py': '# SPDX-License-Identifier: MIT\nprint(1)\n',
    });

    expect(detailKinds(license)).toEqual(['license-header-mismatch', 'license-undeclared']);
  });

  it('한 업로드에 서로 다른 라이선스 선언이 섞이면 불일치다 (한 라이선스 영역)', () => {
    const mixed = JSON.stringify({
      ...(loadFixture('valid/model-manifest.minimal.json') as object),
      license: 'MIT',
    });
    const { license } = run({ 'manifest.json': APACHE_MANIFEST, 'other.json': mixed });

    expect(license.map((finding) => finding.detail)).toEqual([
      { kind: 'license-header-mismatch', declared: 'Apache-2.0', found: 'MIT' },
    ]);
  });

  it('선언이 하나도 없으면 헤더를 대조하지 않는다 (미선언만 말한다)', () => {
    const { license } = run({
      'notes.txt': 'no declaration here',
      'src/serve.py': '# SPDX-License-Identifier: MIT\nprint(1)\n',
    });

    expect(license).toEqual([]);
  });

  it('소스 확장자 목록과 SPDX 추출이 데이터로 분리돼 있다', () => {
    expect(SOURCE_EXTENSIONS).toContain('.py');
    expect(SOURCE_EXTENSIONS).toContain('.ts');
    expect(SOURCE_EXTENSIONS.length).toBeGreaterThan(5);
    expect(spdxIdentifier('// SPDX-License-Identifier: AGPL-3.0-only\n')).toBe('AGPL-3.0-only');
    expect(spdxIdentifier('아무 헤더도 없다')).toBeNull();
  });

  it('모든 R12 finding 문구가 카탈로그에서 온다', () => {
    const rule = RULES.find((candidate) => candidate.id === 'R12');
    const { license } = run({ 'manifest.json': NO_LICENSE_MANIFEST });

    expect(license[0]?.messageKo).toBe(rule?.messageKo);
    expect(license[0]?.tc).toBe(rule?.tc);
  });
});

const MINIMAL_MANIFEST = loadFixture('valid/model-manifest.minimal.json') as Record<
  string,
  unknown
>;

describe('W13~W18 — 표준 권고 6건 (참고 등급)', () => {
  it('W13 semanticId 키가 없으면 warn, 빈 문자열이면 침묵한다', () => {
    const absent = run({ 'manifest.json': JSON.stringify(MINIMAL_MANIFEST) }).warnings;
    const empty = run({
      'manifest.json': JSON.stringify({ ...MINIMAL_MANIFEST, semanticId: '' }),
    }).warnings;

    expect(forRule(absent, 'W13')).toHaveLength(1);
    expect(forRule(absent, 'W13')[0]?.detail).toEqual({
      kind: 'missing-record',
      missing: ['semanticId'],
    });
    expect(forRule(empty, 'W13')).toEqual([]);
  });

  it('W14 ISA-95 비권장 어휘를 권장 어휘와 함께 낸다', () => {
    const { warnings } = run({
      'envelope.json': JSON.stringify({
        meta: { batch: 'LOT-1', machine: 'PRESS-2', lot: 'LOT-1' },
        payload: { kind: 'inline', data: {} },
      }),
    });
    const found = forRule(warnings, 'W14');

    expect(found.map((finding) => finding.detail)).toEqual([
      { kind: 'vocabulary', found: 'batch', preferred: 'lot' },
      { kind: 'vocabulary', found: 'machine', preferred: 'equipment' },
    ]);
    expect(Object.keys(ISA95_VOCABULARY).length).toBeGreaterThan(4);
  });

  it('W14 는 권장 어휘와 프로토타입 멤버 이름에 침묵한다', () => {
    const { warnings } = run({ 'envelope.json': readFixtureText('valid/envelope.inline.json') });
    // 표 조회가 자기 속성만 보지 않으면 이 키들이 프로토타입 멤버(함수, 객체)를 끌어와
    // `preferred` 가 문자열이 아닌 W14 가 나온다 — 그 값은 JSON 직렬화에서 사라진다.
    const prototypeKeys = run({
      'envelope.json': JSON.stringify({
        // 객체 리터럴의 `__proto__:` 는 자기 속성이 아니라 프로토타입 지정이라 이 자리에서는
        // 통로가 열리지 않는다 — 실제 입력과 같은 경로(자기 속성)로 만든다.
        meta: Object.fromEntries(
          ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'].map((key) => [
            key,
            'x',
          ]),
        ),
        payload: { kind: 'inline', data: {} },
      }),
    }).warnings;

    expect(forRule(warnings, 'W14')).toEqual([]);
    expect(forRule(prototypeKeys, 'W14')).toEqual([]);
  });

  it('W15 DQC-V 6차원 판정 기록 누락을 낸다', () => {
    const missing = run({
      'envelope.json': readFixtureText('valid/envelope.inline.json'),
    }).warnings;
    const complete = run({
      'envelope.json': JSON.stringify({
        meta: {
          quality: Object.fromEntries(DQCV_DIMENSIONS.map((dimension) => [dimension, 'pass'])),
        },
        payload: { kind: 'inline', data: {} },
      }),
    }).warnings;

    expect(forRule(missing, 'W15')[0]?.detail).toEqual({
      kind: 'missing-record',
      missing: [...DQCV_DIMENSIONS],
    });
    expect(forRule(complete, 'W15')).toEqual([]);
    expect(DQCV_DIMENSIONS).toHaveLength(6);
  });

  it('W16 태스크 유형과 어긋난 지표를 낸다 (표준 패키지의 허용 집합을 쓴다)', () => {
    const { warnings } = run({
      'report.json': JSON.stringify({
        task: 'regression',
        metrics: [{ name: 'rmse', value: 0.2 }, { name: 'f1', value: 0.9 }, 'roc_auc'],
      }),
    });

    expect(forRule(warnings, 'W16')[0]?.detail).toEqual({
      kind: 'metrics-misaligned',
      task: 'regression',
      misaligned: ['f1', 'roc_auc'],
    });
  });

  it('W16 은 정렬된 지표와 알 수 없는 태스크 유형에 침묵한다', () => {
    const aligned = run({
      'report.json': JSON.stringify({ task: 'regression', metrics: ['rmse', 'mae'] }),
    }).warnings;
    const unknown = run({
      'report.json': JSON.stringify({ task: 'segmentation', metrics: ['iou'] }),
    }).warnings;

    expect(forRule(aligned, 'W16')).toEqual([]);
    expect(forRule(unknown, 'W16')).toEqual([]);
  });

  it('W17 문서 양식 이탈을 issues 배열로 모은다', () => {
    const { warnings } = run({
      'docs/guide.md': ['# 제목', '', '### 건너뛴 위계', '', 'TBD', ''].join('\n'),
    });
    const issues = forRule(warnings, 'W17')[0]?.detail;

    expect(issues?.kind).toBe('doc-format');
    expect(issues && issues.kind === 'doc-format' ? issues.issues : []).toEqual([
      'forbidden_term:TBD',
      'frontmatter_missing',
      'heading_hierarchy',
    ]);
    expect(REQUIRED_FRONTMATTER_KEYS).toContain('doc');
    expect(FORBIDDEN_DOC_TERMS.length).toBeGreaterThan(1);
  });

  it('W17 은 양식을 지킨 문서에 침묵하고 누락된 frontmatter 키를 짚는다', () => {
    const good = run({
      'docs/guide.md': [
        '---',
        'doc: guide',
        'version: 1',
        'updated: 2026-08-19',
        '---',
        '',
        '# 제목',
        '',
        '## 절',
        '',
      ].join('\n'),
    }).warnings;
    const partial = run({
      'docs/guide.md': ['---', 'doc: guide', '---', '', '# 제목', ''].join('\n'),
    }).warnings;
    const partialDetail = forRule(partial, 'W17')[0]?.detail;

    expect(forRule(good, 'W17')).toEqual([]);
    expect(
      partialDetail && partialDetail.kind === 'doc-format' ? partialDetail.issues : [],
    ).toEqual(['frontmatter_key_missing:updated', 'frontmatter_key_missing:version']);
  });

  it('W18 공통 수준 경계 미선언과 부분 선언을 낸다', () => {
    const absent = run({ 'manifest.json': JSON.stringify(MINIMAL_MANIFEST) }).warnings;
    const partial = run({
      'manifest.json': JSON.stringify({
        ...MINIMAL_MANIFEST,
        coverage_boundary: { process_types: ['프레스'] },
      }),
    }).warnings;
    const complete = run({ 'manifest.json': APACHE_MANIFEST }).warnings;

    expect(forRule(absent, 'W18')[0]?.detail).toEqual({
      kind: 'missing-record',
      missing: ['coverage_boundary'],
    });
    expect(forRule(partial, 'W18')[0]?.detail).toEqual({
      kind: 'missing-record',
      missing: ['material_conditions', 'sensor_config'],
    });
    expect(forRule(complete, 'W18')).toEqual([]);
  });

  it('W 규칙은 전부 참고(info)로 강등돼 verdict 에 반영되지 않는다', () => {
    const { warnings } = run({
      'manifest.json': JSON.stringify(MINIMAL_MANIFEST),
      'envelope.json': readFixtureText('valid/envelope.inline.json'),
      'docs/guide.md': '### 건너뛴 위계\n',
    });

    expect(warnings.length).toBeGreaterThan(3);
    expect([...new Set(warnings.map((finding) => finding.level))]).toEqual(['info']);
    expect([...new Set(warnings.map((finding) => finding.status))]).toEqual(['fail']);
    expect(computeVerdict(warnings)).toBe('pass');
  });

  it('W 규칙 6건이 모두 실제로 발화 가능하다 (카탈로그와 대조)', () => {
    const { warnings } = run({
      'manifest.json': JSON.stringify(MINIMAL_MANIFEST),
      'envelope.json': JSON.stringify({
        meta: { batch: 'LOT-1' },
        payload: { kind: 'inline', data: {} },
      }),
      'report.json': JSON.stringify({ task: 'regression', metrics: ['f1'] }),
      'docs/guide.md': '### 건너뛴 위계\n',
    });
    const warnIds = RULES.filter((rule) => rule.id.startsWith('W')).map((rule) => rule.id);

    expect([...new Set(warnings.map((finding) => finding.ruleId))].sort()).toEqual(
      [...warnIds].sort(),
    );
  });
});
