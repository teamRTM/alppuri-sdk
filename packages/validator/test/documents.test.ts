// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 문서 분류와 JSON 탐색 — 검사기 12개가 공유하는 기반.
 * 분류는 **파일 이름이 아니라 구조**로 한다. 정본 이름을 쓰지 않고 올려도 잡혀야 한다.
 */
import { describe, expect, it } from 'vitest';

import type { DocumentKind } from '../src/documents.js';
import {
  classifyDocument,
  DOCUMENT_SCHEMA_IDS,
  escapePointerSegment,
  ioFieldNames,
  ioLeafFields,
  isManifestDocument,
  isRecord,
  joinPointer,
  modelBodies,
  parseTargetDocuments,
  pointerValue,
} from '../src/documents.js';
import { memoryFileSource, memoryJsonSource } from './fakes/memory-file-source.js';

const document = (kind: DocumentKind, value: unknown) => ({
  path: 'x.json',
  kind,
  value,
  schemaId: DOCUMENT_SCHEMA_IDS[kind],
});

describe('classifyDocument — 구조로 종류를 가린다', () => {
  it.each<[unknown, DocumentKind]>([
    [{ standard_version: 'v0.1-draft', models: [] }, 'module-manifest'],
    [{ meta: { unit_id: 'u' }, payload: { kind: 'inline', data: {} } }, 'envelope'],
    [{ meta: '깨진 형식', payload: {} }, 'envelope'],
    [{ function_id: 'retrain', version: '0.1.0' }, 'function-declaration'],
    [{ task: 'classification', metrics: ['accuracy'] }, 'evaluation-report'],
    [{ profile_id: 'press-load-timeseries-v1' }, 'data-profile'],
    [{ model_id: 'press-crack-detector' }, 'model-manifest'],
    [{ unrelated: true }, 'unknown'],
    [[1, 2, 3], 'unknown'],
    ['문자열', 'unknown'],
    [null, 'unknown'],
  ])('%o → %s', (value, expected) => {
    expect(classifyDocument(value)).toBe(expected);
  });

  it('모듈 매니페스트가 model_id 를 함께 가져도 더 구체적인 종류로 간다', () => {
    expect(classifyDocument({ model_id: 'a', models: [] })).toBe('module-manifest');
  });

  it('표준 스키마가 없는 종류는 schemaId 가 null 이다', () => {
    expect(DOCUMENT_SCHEMA_IDS['evaluation-report']).toBeNull();
    expect(DOCUMENT_SCHEMA_IDS['data-profile']).toBeNull();
    expect(DOCUMENT_SCHEMA_IDS.unknown).toBeNull();
    expect(DOCUMENT_SCHEMA_IDS.envelope).toContain('envelope.schema.json');
  });
});

describe('parseTargetDocuments — 경로 순으로 훑고 깨진 JSON 은 경로만 남긴다', () => {
  it('.json 만 보고 경로 순으로 정렬한다', () => {
    const parsed = parseTargetDocuments(
      memoryFileSource({
        'z.json': '{"model_id":"z"}',
        'a.json': '{"function_id":"infer"}',
        'README.md': '# 문서',
      }),
    );

    expect(parsed.documents.map((entry) => entry.path)).toEqual(['a.json', 'z.json']);
    expect(parsed.malformed).toEqual([]);
  });

  /**
   * **범위를 좁히지 않는다.** 하위 경로의 문서를 판정에서 빼면, 선언이 없어 게이트가 꺼진 커밋에
   * 위반 문서를 올린 뒤 다음 커밋에서 선언만 더하는 것으로 그 문서가 영원히 판정 밖이 된다.
   */
  it('하위 경로의 .json 도 문서로 본다 (판정 범위는 트리 전체다)', () => {
    const parsed = parseTargetDocuments(
      memoryFileSource({
        'manifest.json': '{"model_id":"m"}',
        'shards/rec-0.json': '{"model_id":"s"}',
      }),
    );

    expect(parsed.documents.map((entry) => entry.path)).toEqual([
      'manifest.json',
      'shards/rec-0.json',
    ]);
    expect(parsed.unreadable).toEqual([]);
  });

  it('깨진 JSON 은 documents 에서 빠지고 malformed 에 경로만 남는다 (본문 누출 금지)', () => {
    const SENTINEL = 'FAKE-DO-NOT-USE-0000';
    const parsed = parseTargetDocuments(
      memoryFileSource({ 'broken.json': `{"secret":"${SENTINEL}"` }),
    );

    expect(parsed.documents).toEqual([]);
    expect(parsed.malformed).toEqual(['broken.json']);
    expect(JSON.stringify(parsed)).not.toContain(SENTINEL);
  });

  it('JSON 값 맵 fake 로도 같은 결과를 낸다', () => {
    const parsed = parseTargetDocuments(memoryJsonSource({ 'manifest.json': { model_id: 'm' } }));

    expect(parsed.documents[0]?.kind).toBe('model-manifest');
  });
});

describe('parseTargetDocuments — 선언 문법 v0 (루트 manifest.yaml, manifest.json)', () => {
  it('루트 manifest.yaml 을 YAML 로 읽어 v0 선언으로 분류한다', () => {
    const parsed = parseTargetDocuments(
      memoryFileSource({ 'manifest.yaml': 'manifest_version: "0"\nid: a\n' }),
    );

    expect(parsed.documents).toEqual([
      {
        path: 'manifest.yaml',
        kind: 'manifest-v0',
        value: { manifest_version: '0', id: 'a' },
        schemaId: DOCUMENT_SCHEMA_IDS['manifest-v0'],
      },
    ]);
  });

  it('루트 manifest.json 은 manifest_version 이 있을 때만 선언이다', () => {
    const v0 = parseTargetDocuments(
      memoryJsonSource({ 'manifest.json': { manifest_version: '0' } }),
    );
    const legacy = parseTargetDocuments(memoryJsonSource({ 'manifest.json': { model_id: 'm' } }));

    expect(v0.documents[0]?.kind).toBe('manifest-v0');
    expect(legacy.documents[0]?.kind).toBe('model-manifest');
  });

  it.each([
    ['manifest.json', '{"manifest_version":"1"}', 'manifest-v1'],
    ['manifest.yaml', 'manifest_version: "1"\n', 'manifest-v1'],
    ['manifest.yaml', 'manifest_version: "2"\n', 'manifest-unknown'],
    ['manifest.json', '{"manifest_version":1,"model_id":"m"}', 'manifest-unknown'],
    ['manifest.yaml', 'id: a\n', 'manifest-v0'],
  ] as const)('%s 의 %s 는 %s 문서다 (문법 버전값이 종류를 정한다)', (path, text, kind) => {
    const [parsed] = parseTargetDocuments(memoryFileSource({ [path]: text })).documents;

    expect(parsed?.kind).toBe(kind);
    expect(parsed?.schemaId).toBe(DOCUMENT_SCHEMA_IDS[kind]);
    expect(isManifestDocument(parsed ?? document('unknown', null))).toBe(true);
  });

  it('문법 버전을 모르는 선언은 대조할 스키마가 없다', () => {
    expect(DOCUMENT_SCHEMA_IDS['manifest-unknown']).toBeNull();
    expect(DOCUMENT_SCHEMA_IDS['manifest-v1']).toMatch(/manifest-v1\.schema\.json$/);
    expect(isManifestDocument(document('model-manifest', {}))).toBe(false);
  });

  it('루트 밖의 같은 이름은 v0 선언이 아니고 하위 manifest.yaml 은 읽지 않는다', () => {
    const parsed = parseTargetDocuments(
      memoryFileSource({
        'sub/manifest.json': '{"manifest_version":"0"}',
        'sub/manifest.yaml': 'manifest_version: "0"',
      }),
    );

    expect(parsed.documents.map((entry) => [entry.path, entry.kind])).toEqual([
      ['sub/manifest.json', 'unknown'],
    ]);
  });

  it.each([
    ['깨진 YAML', 'a: [1, 2'],
    ['중복 키', 'a: 1\na: 2'],
    ['alias (확장 폭탄 방지로 전부 거부)', 'a: &x [1]\nb: *x'],
    ['여러 문서', 'a: 1\n---\nb: 2'],
  ])('%s 는 malformed 로 남고 본문을 담지 않는다', (_case, text) => {
    const SENTINEL = 'FAKE-DO-NOT-USE-0001';
    const parsed = parseTargetDocuments(
      memoryFileSource({ 'manifest.yaml': `${text}\n# ${SENTINEL}` }),
    );

    expect(parsed.documents).toEqual([]);
    expect(parsed.malformed).toEqual(['manifest.yaml']);
    expect(JSON.stringify(parsed)).not.toContain(SENTINEL);
  });
});

describe('JSON Pointer 도구', () => {
  it('세그먼트를 RFC 6901 로 escape 한다', () => {
    expect(escapePointerSegment('a/b~c')).toBe('a~1b~0c');
    expect(joinPointer('', 'models', 2, 'allowed_labels')).toBe('/models/2/allowed_labels');
  });

  it('escape 한 세그먼트를 되읽는다 (왕복)', () => {
    const data = { 'a/b': { 'c~d': 7 } };

    expect(pointerValue(data, joinPointer('', 'a/b', 'c~d'))).toBe(7);
  });

  it('배열 인덱스와 없는 경로를 다룬다', () => {
    const data = { models: [{ model_id: 'first' }] };

    expect(pointerValue(data, '/models/0/model_id')).toBe('first');
    expect(pointerValue(data, '/models/9/model_id')).toBeUndefined();
    expect(pointerValue(data, '/absent')).toBeUndefined();
    expect(pointerValue(data, '')).toBe(data);
    expect(pointerValue('스칼라', '/x')).toBeUndefined();
  });

  it('isRecord 는 배열과 null 을 객체로 보지 않는다', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
  });
});

describe('모델 본문과 io-schema 순회', () => {
  const io = {
    description: '입력',
    fields: [
      { name: 'load_cell', description: '하중', config: { kind: 'con', min: 0, max: 1 } },
      {
        name: 'window',
        description: '묶음',
        fields: [{ name: 'length', description: '길이', config: { kind: 'ref', count: 1 } }],
      },
      '필드가 아닌 항목',
    ],
  };

  it('모델 매니페스트는 뿌리 1건, 모듈 매니페스트는 models[] 각 항목이다', () => {
    expect(modelBodies(document('model-manifest', { model_id: 'a' }))).toEqual([
      { pointer: '', body: { model_id: 'a' } },
    ]);
    expect(
      modelBodies(document('module-manifest', { models: [{ model_id: 'a' }, 'not-a-model'] })).map(
        (entry) => entry.pointer,
      ),
    ).toEqual(['/models/0']);
  });

  it('모델 선언이 아닌 문서에서는 본문이 없다', () => {
    expect(modelBodies(document('envelope', { meta: {}, payload: {} }))).toEqual([]);
    expect(modelBodies(document('module-manifest', { models: 'not-an-array' }))).toEqual([]);
    expect(modelBodies(document('model-manifest', null))).toEqual([]);
  });

  it('중첩 그룹을 내려가며 값 필드의 pointer 를 만든다', () => {
    expect(ioLeafFields(io, '/input').map((field) => `${field.pointer} ${field.name}`)).toEqual([
      '/input/fields/0 load_cell',
      '/input/fields/1/fields/0 length',
    ]);
  });

  it('그룹 이름까지 포함한 필드 이름 목록을 낸다', () => {
    expect(ioFieldNames(io)).toEqual(['load_cell', 'window', 'length']);
    expect(ioFieldNames(undefined)).toEqual([]);
    expect(ioLeafFields(undefined, '/input')).toEqual([]);
  });
});
