// SPDX-License-Identifier: Apache-2.0
/**
 * 데이터 카탈로그 3종(동작 검사 TC, 평가 지표 집합, 정본 선언 경로)과 규격 버전 상수.
 * 파일마다 테스트를 쪼개면 같은 성질을 여러 번 쓰게 되므로 한 파일에서 묶어 본다.
 */
import { describe, expect, it } from 'vitest';

import {
  ACTION_TEST_IDS,
  ACTION_TESTS,
  COMPOSITE_TEST_IDS,
  COMPOSITE_TESTS,
  DATASET_TEST_IDS,
  DATASET_TESTS,
  findActionTestById,
  findBehaviorTestById,
  findCompositeTestById,
} from '../src/action-tests.js';
import {
  allowedMetricsFor,
  ALLOWED_METRICS,
  collectMisalignedMetrics,
  isAllowedMetric,
  TASK_KINDS,
} from '../src/metrics.js';
import {
  ARTIFACT_KINDS,
  artifactRepoKind,
  CANONICAL_DECLARATION_FILES,
  canonicalDeclarationFile,
  declarationRepoKind,
  declaredManifestVersion,
  isManifestV0Document,
  isManifestV0File,
  MANIFEST_FILES,
  MANIFEST_V0_FILES,
  MANIFEST_VERSION_FIELD,
  MANIFEST_V0_VERSION_FIELD,
} from '../src/paths.js';
import { STANDARD_VERSION, STANDARD_VERSION_PATTERN } from '../src/version.js';

describe('동작 검사 TC 카탈로그', () => {
  it('모든 TC 에 id, descriptionKo, target, failureCode 가 있고 중복이 0건이다', () => {
    expect(ACTION_TESTS.length).toBeGreaterThanOrEqual(6);
    expect(
      ACTION_TESTS.filter(
        (test) =>
          test.id.length === 0 ||
          test.descriptionKo.trim().length === 0 ||
          test.target.length === 0 ||
          test.failureCode.trim().length === 0,
      ),
    ).toEqual([]);
    expect(new Set(ACTION_TEST_IDS).size).toBe(ACTION_TESTS.length);
    expect(new Set(ACTION_TESTS.map((test) => test.failureCode)).size).toBe(ACTION_TESTS.length);
  });

  it('TC 카탈로그 v0 는 이미지 빌드부터 expect 대조까지 6개 축을 순서대로 덮는다', () => {
    expect(ACTION_TESTS.map((test) => [test.id, test.target])).toEqual([
      ['ACT-00', 'image'],
      ['ACT-01', 'container'],
      ['ACT-02', 'example'],
      ['ACT-03', 'inference'],
      ['ACT-04', 'output'],
      ['ACT-05', 'expect'],
    ]);
  });

  it('스펙 항목(허용 레이블, lineage 승계)은 카탈로그에서 빠졌다', () => {
    expect(ACTION_TESTS.map((test) => test.failureCode)).not.toContain('ACT_LABEL_OUT_OF_RANGE');
    expect(ACTION_TESTS.map((test) => test.failureCode)).not.toContain('ACT_LINEAGE_NOT_APPENDED');
  });

  it('id 로 TC 를 찾고, 없는 id 는 undefined 다', () => {
    expect(findActionTestById('ACT-00')?.failureCode).toBe('ACT_IMAGE_BUILD_FAILED');
    expect(findActionTestById('ACT-04')?.failureCode).toBe('ACT_OUTPUT_SCHEMA_VIOLATION');
    expect(findActionTestById('ACT-99')).toBeUndefined();
  });
});

describe('dataset 동작 검사 TC 카탈로그', () => {
  it('파일 매칭, 형식 읽기, 레코드 선언 대조 3축이고 id 와 실패 코드가 겹치지 않는다', () => {
    expect(DATASET_TEST_IDS).toEqual(['DS-01', 'DS-02', 'DS-03']);
    expect(DATASET_TESTS.map((test) => test.target)).toEqual(['files', 'format', 'records']);
    expect(DATASET_TESTS.every((test) => test.descriptionKo.trim().length > 0)).toBe(true);

    const codes = [...ACTION_TESTS, ...DATASET_TESTS].map((test) => test.failureCode);

    expect(new Set(codes).size).toBe(codes.length);
  });

  it('컨테이너 카탈로그와 섞이지 않고, 두 카탈로그를 함께 찾는 조회가 따로 있다', () => {
    expect(ACTION_TEST_IDS).not.toContain('DS-01');
    expect(findActionTestById('DS-01')).toBeUndefined();
    expect(findBehaviorTestById('DS-03')?.failureCode).toBe('DS_RECORD_OUT_OF_DECLARATION');
    expect(findBehaviorTestById('ACT-01')?.target).toBe('container');
    expect(findBehaviorTestById('CP-05')?.target).toBe('end-to-end');
    expect(findBehaviorTestById('toString')).toBeUndefined();
  });
});

describe('묶음 검사 TC 카탈로그 (CP-01~05)', () => {
  it('정적 4개(참조 해석, 참조 필드, 선언 포함, 출력 배선)와 동적 1개(종단 실행) 순서다', () => {
    expect(COMPOSITE_TEST_IDS).toEqual(['CP-01', 'CP-02', 'CP-03', 'CP-04', 'CP-05']);
    expect(COMPOSITE_TESTS.map((test) => [test.target, test.phase])).toEqual([
      ['resolve', 'static'],
      ['reference', 'static'],
      ['containment', 'static'],
      ['output', 'static'],
      ['end-to-end', 'dynamic'],
    ]);
  });

  it('설명과 실패 코드가 비어 있지 않고, 실패 코드가 동작 검사 TC 와도 겹치지 않는다', () => {
    const codes = [...ACTION_TESTS, ...DATASET_TESTS, ...COMPOSITE_TESTS].map(
      (test) => test.failureCode,
    );

    expect(COMPOSITE_TESTS.filter((test) => test.descriptionKo.trim().length === 0)).toEqual([]);
    expect(codes.filter((code) => code.trim().length === 0)).toEqual([]);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('id 로 TC 를 찾고, 동작 검사 id 나 없는 id 는 undefined 다', () => {
    expect(findCompositeTestById('CP-03')?.failureCode).toBe('CP_DECLARATION_NOT_CONTAINED');
    expect(findCompositeTestById('ACT-01')).toBeUndefined();
    expect(findCompositeTestById('CP-99')).toBeUndefined();
  });
});

describe('평가 지표 집합', () => {
  it('분류, 회귀, 이상감지 3종이 있고 각 집합이 비어 있지 않으며 집합 안 중복이 0건이다', () => {
    expect(TASK_KINDS).toEqual(['classification', 'regression', 'anomaly_detection']);
    expect(Object.keys(ALLOWED_METRICS).sort()).toEqual([...TASK_KINDS].sort());

    for (const task of TASK_KINDS) {
      const metrics = allowedMetricsFor(task);

      expect(metrics.length).toBeGreaterThan(0);
      expect(new Set(metrics).size).toBe(metrics.length);
      expect(metrics.filter((metric) => metric.trim().length === 0)).toEqual([]);
    }
  });

  it('태스크 유형과 정렬되지 않은 지표를 지목한다 (W16 판정 입력)', () => {
    expect(isAllowedMetric('regression', 'rmse')).toBe(true);
    expect(isAllowedMetric('regression', 'accuracy')).toBe(false);
    expect(collectMisalignedMetrics('classification', ['f1', 'rmse', 'roc_auc'])).toEqual(['rmse']);
    expect(collectMisalignedMetrics('anomaly_detection', ['roc_auc'])).toEqual([]);
  });
});

describe('정본 선언 파일 경로', () => {
  it('repo 종류별 정본 선언 파일이 고정돼 있다', () => {
    expect(CANONICAL_DECLARATION_FILES).toEqual({
      model: 'manifest.json',
      dataset: 'profile.json',
      function: 'function.json',
    });
    expect(canonicalDeclarationFile('model')).toBe('manifest.json');
    expect(canonicalDeclarationFile('function')).toBe('function.json');
    expect(canonicalDeclarationFile('dataset')).toBe('profile.json');
  });

  it('파일 이름에서 repo 종류를 되찾고, 정본 선언이 아니면 undefined 다', () => {
    expect(declarationRepoKind('manifest.json')).toBe('model');
    expect(declarationRepoKind('profile.json')).toBe('dataset');
    expect(declarationRepoKind('model.onnx')).toBeUndefined();
  });

  it('선언 파일은 문법 버전과 무관하게 루트 manifest.yaml 과 manifest.json 이다', () => {
    expect(MANIFEST_FILES).toEqual(['manifest.yaml', 'manifest.json']);
    expect(MANIFEST_V0_FILES).toBe(MANIFEST_FILES);
    expect(MANIFEST_V0_VERSION_FIELD).toBe(MANIFEST_VERSION_FIELD);
    expect(isManifestV0File('manifest.yaml')).toBe(true);
    expect(isManifestV0File('manifest.json')).toBe(true);
    expect(isManifestV0File('manifest.yml')).toBe(false);
    expect(isManifestV0File('sub/manifest.yaml')).toBe(false);
  });

  it('v0 선언은 manifest_version 필드로 가린다 (값이 아니라 필드의 존재)', () => {
    expect(isManifestV0Document({ manifest_version: '0' })).toBe(true);
    expect(isManifestV0Document({ manifest_version: 7 })).toBe(true);
    expect(isManifestV0Document({ standard_version: 'v0.1-draft' })).toBe(false);
    expect(isManifestV0Document(['manifest_version'])).toBe(false);
    expect(isManifestV0Document(null)).toBe(false);
    expect(isManifestV0Document('manifest_version')).toBe(false);
  });

  it.each([
    [{ manifest_version: '0' }, '0'],
    [{ manifest_version: '1' }, '1'],
    [{ manifest_version: '2' }, 'unknown'],
    [{ manifest_version: 1 }, 'unknown'],
    [{ manifest_version: null }, 'unknown'],
    [{ standard_version: 'v0.1-draft' }, undefined],
    [['manifest_version'], undefined],
    [null, undefined],
  ] as const)('선언 문법 버전 %j → %s (필드가 없으면 선언이 아니다)', (value, expected) => {
    expect(declaredManifestVersion(value)).toBe(expected);
    expect(isManifestV0Document(value)).toBe(expected !== undefined);
  });

  it('산출물 kind 는 repo 종류 하나에 대응한다', () => {
    expect(ARTIFACT_KINDS.map((kind) => [kind, artifactRepoKind(kind)])).toEqual([
      ['dataset', 'dataset'],
      ['function', 'function'],
      ['model', 'model'],
      ['generator', 'function'],
      ['composite', 'model'],
    ]);
    expect(artifactRepoKind('space')).toBeUndefined();
    expect(artifactRepoKind('toString')).toBeUndefined();
  });
});

describe('규격 버전', () => {
  it('규격 버전은 제품 버전과 다른 축이고 형식이 고정돼 있다', () => {
    expect(STANDARD_VERSION).toBe('v0.1-draft');
    expect(STANDARD_VERSION).toMatch(STANDARD_VERSION_PATTERN);
    expect(STANDARD_VERSION_PATTERN.test('0.1.0')).toBe(false);
  });
});
