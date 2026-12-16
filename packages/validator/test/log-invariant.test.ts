// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 불변식 A — **`runValidation` 이 낸 로그는 항상 `VALIDATION_LOG_SCHEMA` 를 만족한다.**
 *
 * `corpus.test.ts` 의 스키마 정합 테스트는 **정상 fixture** 만 넣으므로, 생산 측(좁힘, 상한)이
 * 발행 스키마와 어긋나도 통과한다. 실패 지점이 아무에게도 안 보이는 것이 그 어긋남의 특징이다 —
 * 로컬은 exit 0 인데 서버 재검이 `log_schema_invalid` 로 거부한다.
 *
 * "항상"이라고 말하려면 **큐레이션 목록으로는 부족하다.** 실제로 그랬다 — fixture 7건짜리 목록은
 * 문자열 길이 축만 덮었고, 배열 개수 축과 revision 축은 통째로 빠져 있었다. 그래서 이 파일은
 * 두 축을 함께 세운다.
 *
 * 1. **적대적 입력** — 제어 문자와 시크릿 형태 파일명, 읽기 실패와 크기 초과, 깊은 스키마 오류,
 *    긴 SPDX 표현식, 파일 수가 많은 대상, 그리고 **상한을 넘기는 입력들**(detail 목록, findings
 *    개수, revision 길이와 제어 문자). 단언은 언제나 하나다 — `validationLogViolations(log)` 가
 *    빈 배열. 상한을 넘기는 입력은 **상한 상수에서 파생해** 만든다(상수를 바꾸면 입력도 따라간다).
 * 2. **상한의 단일 출처** — 스키마의 문자열 상한이 생산 측 상한 함수(`detailStringMaxLength`)에서,
 *    배열 상한과 revision 상한이 **export 된 생산 측 상수**에서 온다는 것을 스키마 자체를 훑어
 *    대조한다. 스키마에 새 배열이나 새 상한이 생기면 그 자리도 자동으로 이 대조에 걸린다.
 */
import { RULES } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import {
  DETAIL_LIST_MAX_ITEMS,
  detailStringMaxLength,
  makeFinding,
  POINTER_MAX_SEGMENTS,
  REVISION_MAX_LENGTH,
} from '../src/findings.js';
import type { ValidationLog } from '../src/log-format.js';
import { serializeLog, validationLogViolations } from '../src/log-format.js';
import { orderedMarker, redactionMarker } from '../src/marker.js';
import { VALIDATION_LOG_SCHEMA } from '../src/log-schema.js';
import type { FileAccessErrorCode, FileMeta, FileSource } from '../src/ports.js';
import { FileAccessError } from '../src/ports.js';
import type { RunInput } from '../src/run.js';
import { FILES_MAX_ITEMS, FINDINGS_MAX_ITEMS, runValidation } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import { readFixtureText } from './fixture-corpus.js';

/** 제어 문자는 소스에 리터럴로 박지 않는다(NUL 이 들어간 파일은 git 이 바이너리로 본다). */
const NUL = String.fromCharCode(0);
const ESC = String.fromCharCode(27);
const CRLF = `${String.fromCharCode(13)}${String.fromCharCode(10)}`;

/** 터미널 줄 지우기와 커서 이동을 담은 파일명. 사람이 읽는 요약과 로그 양쪽의 위조 통로다. */
const CONTROL_PATH = `report${NUL}${ESC}[2K${CRLF}.md`;

/**
 * 시크릿, 개인정보 형태를 담은 파일명. 한국 제조 현장에서 실제로 나오는 형태다.
 * 개인정보 쪽은 **체크섬까지 유효한 합성 값**(생년월일 자리가 99월 99일이라 실제 배정 불가)이다 —
 * 체크섬이 틀린 값은 R09 의 판정 축에 걸리지 않아 이 축이 공허해진다.
 */
const SECRET_PATH = 'AKIAIOSFODNN7EXAMPLE.md';
const PII_PATH = '검사결과_999999-1000002.txt';

/** 정상 업로더가 실제로 쓰는 62~73자대 SPDX 표현식. 64자 상한을 정면으로 넘는다. */
const LONG_SPDX = 'Apache-2.0 WITH LLVM-exception OR MIT AND BSD-3-Clause-Clear OR MPL-2.0';

const baseManifest = (): Record<string, unknown> =>
  JSON.parse(readFixtureText('valid/model-manifest.full.json')) as Record<string, unknown>;

const manifestWithLicense = (license: string): string =>
  JSON.stringify({ ...baseManifest(), license });

/** 규약을 어긴 레이블을 상한 너머로 채운 매니페스트. `detail.labels` 가 그 개수만큼 커진다. */
const manifestWithLabels = (count: number): string =>
  JSON.stringify({
    ...baseManifest(),
    allowed_labels: Array.from({ length: count }, (_, index) => `label-${String(index)}`),
  });

/**
 * findings 상한을 넘기는 대상. 문자열 잎마다 합성 자격증명이 있어 R06 fail 이 잎 수만큼 난다
 * (합성 값이라 실제로는 동작하지 않는다).
 */
const manyDetections = (count: number): string =>
  JSON.stringify(
    Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `k${String(index)}`,
        'api_key=FAKE-DO-NOT-USE-0000000000',
      ]),
    ),
  );

/**
 * 1자 세그먼트로 깊이를 채운 중첩 문서. 키가 형태 관문을 통과하지 못하는 1자(공백)라
 * **세그먼트마다** 좁힘 표기(22자)로 바뀌고, 조립 결과가 pointer 상한을 정면으로 넘는다
 * (깊이 60 이면 입력 120자가 출력 1380자다). 상한 둘(세그먼트 수, 길이)이 서로를 보지 않으면
 * 세그먼트 수 상한 안쪽인 이 깊이에서 우리 로그가 우리 발행 스키마를 어긴다.
 */
const deeplyNested = (depth: number): string =>
  JSON.stringify(
    Array.from({ length: depth }).reduce<unknown>(
      (inner) => ({ ' ': inner }),
      'api_key=FAKE-DO-NOT-USE-0000000000',
    ),
  );

/**
 * 프로토타입 멤버 이름을 그대로 쓴 meta 키들. 표 조회가 **자기 속성만** 보지 않으면
 * `ISA95_VOCABULARY['constructor']` 가 함수를, `['__proto__']` 가 객체를 돌려주고, 그 값이
 * detail 에 실린다 — 함수는 `JSON.stringify` 에서 통째로 사라져 우리 로그가 자기 발행 스키마의
 * `required` 를 어기고, 객체는 `type: string` 을 어긴다.
 */
const PROTOTYPE_KEYS: readonly string[] = [
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  '__proto__',
];

const envelopeWithMetaKeys = (keys: readonly string[]): string => {
  const base = JSON.parse(readFixtureText('valid/envelope.objectstore.json')) as Record<
    string,
    unknown
  >;
  const meta = base.meta as Record<string, unknown>;
  return JSON.stringify({
    ...base,
    meta: { ...meta, ...Object.fromEntries(keys.map((key) => [key, 'lot'])) },
  });
};

/** 상한을 넘는 리비전과 제어 문자를 담은 리비전. 둘 다 스키마의 `revision` 규약 밖이다. */
const LONG_REVISION = 'r'.repeat(REVISION_MAX_LENGTH + 44);
const CONTROL_REVISION = `main${ESC}[2K${NUL}`;

/** 실패를 심는 `FileSource` 래퍼. 어느 관문에서 걸리든 런은 계속되어야 한다. */
const withFailures = (
  base: FileSource,
  failures: Readonly<Record<string, FileAccessErrorCode>>,
): FileSource => {
  const guard = <T>(path: string, action: () => T): T => {
    const code = failures[path];
    if (code !== undefined) {
      throw new FileAccessError(code, path);
    }
    return action();
  };
  return {
    list: (): readonly string[] => base.list(),
    read: (path: string): string => guard(path, () => base.read(path)),
    readPrefix: (path: string, maxBytes: number): string =>
      guard(path, () => base.readPrefix(path, maxBytes)),
    stat: (path: string): FileMeta => guard(path, () => base.stat(path)),
  };
};

const violationsOf = (input: RunInput): readonly string[] =>
  validationLogViolations(runValidation(input));

/** 로그가 공허하게 통과하지 않는다는 확인 — findings 가 실제로 있고 파일도 실려 있다. */
const assertNonTrivial = (log: ValidationLog): void => {
  expect(log.findings.length).toBeGreaterThan(10);
};

const adversarialTargets: readonly (readonly [string, RunInput])[] = [
  [
    '제어 문자 파일명',
    { files: memoryFileSource({ [CONTROL_PATH]: '# 보고서\n', 'manifest.json': '{}' }) },
  ],
  [
    '시크릿, 개인정보 형태 파일명',
    {
      files: memoryFileSource({
        [SECRET_PATH]: '# 사용법\n',
        [PII_PATH]: '검사 결과 요약\n',
        'manifest.json': manifestWithLicense('MIT'),
      }),
    },
  ],
  [
    '긴 SPDX 표현식과 헤더 불일치',
    {
      files: memoryFileSource({
        'manifest.json': manifestWithLicense(LONG_SPDX),
        'train.py': '# 헤더 없음\n',
      }),
    },
  ],
  [
    '정본 선언 읽기 실패 (크기 초과)',
    {
      files: withFailures(memoryFileSource({ 'manifest.json': manifestWithLicense('MIT') }), {
        'manifest.json': 'size_limit',
      }),
    },
  ],
  [
    '원문 읽기 실패와 stat 실패',
    {
      files: withFailures(
        memoryFileSource({
          'manifest.json': manifestWithLicense('MIT'),
          'notes.md': '내용\n',
          'blob.bin': 'x',
        }),
        { 'notes.md': 'read_failed', 'blob.bin': 'path_rejected' },
      ),
    },
  ],
  [
    '깊은 스키마 오류 (긴 schemaPath)',
    {
      files: memoryFileSource({
        'envelope.json': JSON.stringify({
          ...(JSON.parse(readFixtureText('valid/envelope.objectstore.json')) as Record<
            string,
            unknown
          >),
          payload: {
            kind: 'objectstore',
            bucket: 'b',
            key: 'k',
            size_bytes: 1,
            checksum_sha256: 'z',
          },
        }),
      }),
    },
  ],
  [
    '레이블 목록이 detail 상한을 넘는 매니페스트',
    {
      files: memoryFileSource({ 'manifest.json': manifestWithLabels(DETAIL_LIST_MAX_ITEMS + 500) }),
    },
  ],
  [
    '길이 상한을 넘는 revision',
    {
      files: memoryFileSource({ 'manifest.json': manifestWithLicense('MIT') }),
      revision: LONG_REVISION,
    },
  ],
  [
    '제어 문자를 담은 revision',
    {
      files: memoryFileSource({ 'manifest.json': manifestWithLicense('MIT') }),
      revision: CONTROL_REVISION,
    },
  ],
  [
    '프로토타입 멤버 이름을 쓴 meta 키',
    { files: memoryFileSource({ 'envelope.json': envelopeWithMetaKeys(PROTOTYPE_KEYS) }) },
  ],
  [
    '좁힘이 곱해지는 깊은 pointer (1자 세그먼트 × 45~64단)',
    {
      files: memoryFileSource({
        'shallow.json': deeplyNested(POINTER_MAX_SEGMENTS - 19),
        'deep.json': deeplyNested(POINTER_MAX_SEGMENTS - 4),
      }),
    },
  ],
  [
    '검출이 findings 상한을 넘는 대상',
    { files: memoryFileSource({ 'leaks.json': manyDetections(FINDINGS_MAX_ITEMS + 500) }) },
  ],
  [
    '파일 개수가 많은 대상',
    {
      files: memoryFileSource(
        Object.fromEntries([
          ['manifest.json', manifestWithLicense('MIT')],
          ...Array.from({ length: 300 }, (_, index) => [
            `docs/note-${index}.md`,
            `내용 ${index}\n`,
          ]),
        ]),
      ),
    },
  ],
];

describe('불변식 A — 적대적 입력에서도 생성된 로그가 발행 스키마를 만족한다', () => {
  it.each(adversarialTargets)('%s', (label, input) => {
    // 기본 revision 은 여기서 주되, 대상이 자기 revision 을 말하면 그것을 쓴다.
    const log = runValidation({ revision: 'abc123', ...input });

    expect(validationLogViolations(log), label).toEqual([]);
    assertNonTrivial(log);
  });

  it('적대적 축을 한꺼번에 넣어도 위반이 0건이다', () => {
    const violations = violationsOf({
      files: withFailures(
        memoryFileSource({
          [CONTROL_PATH]: '# 보고서\n',
          [SECRET_PATH]: '# 사용법\n',
          [PII_PATH]: '검사 결과 요약\n',
          'manifest.json': manifestWithLicense(LONG_SPDX),
          'train.py': '# 헤더 없음\n',
          'huge.json': '{}',
        }),
        { 'huge.json': 'size_limit' },
      ),
      revision: 'abc123',
    });

    expect(violations).toEqual([]);
  });
});

/** 스키마의 detail variant 를 훑어 (kind, key, maxLength) 삼중항을 모은다. */
const schemaStringBounds = (): readonly (readonly [string, string, unknown])[] => {
  const detail = VALIDATION_LOG_SCHEMA.$defs as Record<string, Record<string, unknown>>;
  const variants = (detail.detail as { oneOf: readonly Record<string, unknown>[] }).oneOf;
  return variants.flatMap((variant) => {
    const kind = String(variant.title);
    const properties = variant.properties as Record<string, Record<string, unknown>>;
    return Object.entries(properties).flatMap(([key, node]) => {
      const isText =
        node.type === 'string' || (Array.isArray(node.type) && node.type.includes('string'));
      const items = node.items as Record<string, unknown> | undefined;
      if (isText) {
        return [[kind, key, node.maxLength] as const];
      }
      return items === undefined ? [] : [[kind, key, items.maxLength] as const];
    });
  });
};

/** 스키마 전체를 훑어 (위치, 값) 쌍을 모은다. 새 자리가 생겨도 자동으로 걸린다. */
const schemaBounds = (
  node: unknown,
  keyword: string,
  path = '',
): readonly (readonly [string, number])[] => {
  if (Array.isArray(node)) {
    return node.flatMap((item, index) => schemaBounds(item, keyword, `${path}/${String(index)}`));
  }
  if (node === null || typeof node !== 'object') {
    return [];
  }
  return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
    key === keyword && typeof value === 'number'
      ? ([[`${path}/${key}`, value]] as const)
      : schemaBounds(value, keyword, `${path}/${key}`),
  );
};

describe('불변식 A — 상한의 단일 출처', () => {
  it('스키마의 문자열 상한이 전부 생산 측 상한 함수와 같다', () => {
    const mismatched = schemaStringBounds().filter(
      ([kind, key, maxLength]) => maxLength !== detailStringMaxLength(kind, key),
    );

    expect(mismatched).toEqual([]);
    expect(schemaStringBounds().length).toBeGreaterThan(15);
  });

  it('내부 출처 필드는 상한까지 원문으로 남고 그 로그가 스키마를 통과한다', () => {
    const bound = detailStringMaxLength('schema-error', 'schemaPath');
    const schemaPath = `#/${'a'.repeat(bound - 2)}`;
    const finding = makeFinding('R01', 'fail', {
      path: 'manifest.json',
      detail: { kind: 'schema-error', keyword: 'const', schemaPath },
    });

    expect(finding.detail).toEqual({ kind: 'schema-error', keyword: 'const', schemaPath });
    expect(
      validationLogViolations(
        serializeLog({
          target: { repoType: 'model', revision: '', files: [] },
          findings: [finding],
        }),
      ),
    ).toEqual([]);
  });

  it('상한을 넘는 내부 출처 값은 좁혀져 스키마 안에 머문다', () => {
    const bound = detailStringMaxLength('schema-error', 'schemaPath');
    const finding = makeFinding('R01', 'fail', {
      detail: { kind: 'schema-error', keyword: 'const', schemaPath: 'a'.repeat(bound + 1) },
    });

    expect(finding.detail).toEqual({
      kind: 'schema-error',
      keyword: 'const',
      schemaPath: redactionMarker('a'.repeat(bound + 1)),
    });
  });

  it('상한을 넘는 detail 목록은 잘려서 스키마 안에 머문다', () => {
    const log = runValidation({
      files: memoryFileSource({ 'manifest.json': manifestWithLabels(DETAIL_LIST_MAX_ITEMS + 500) }),
    });
    const labels = log.findings.flatMap((finding) =>
      finding.detail.kind === 'label' && finding.detail.reason === 'malformed_label'
        ? [finding.detail.labels]
        : [],
    );

    expect(labels).toHaveLength(1);
    expect(labels[0]).toHaveLength(DETAIL_LIST_MAX_ITEMS);
    expect(validationLogViolations(log)).toEqual([]);
  });

  it('상한 밖 revision 은 좁혀지고 정상 revision 은 그대로 남는다', () => {
    const files = memoryFileSource({ 'manifest.json': manifestWithLicense('MIT') });
    const revisionOf = (revision: string): string =>
      runValidation({ files, revision }).target.revision;

    // 발행 표기는 값의 함수가 아니라 **이 로그 안의 순번**이다 — 두 대상 모두 좁힘이 revision
    // 하나뿐이라 1번이고, 값이 달라도 표기가 같다(표기로 값을 되짚을 수 없다는 뜻이다).
    expect(revisionOf(LONG_REVISION)).toBe(orderedMarker(1));
    expect(revisionOf(CONTROL_REVISION)).toBe(orderedMarker(1));
    // 좁힘이 과잉이 아닌지 — 정상 좌표는 재현성 정보라 반드시 살아남아야 한다.
    expect(revisionOf('v1.2.0-rc.1')).toBe('v1.2.0-rc.1');
    expect(revisionOf('')).toBe('');
  });

  it('상한을 넘는 findings 는 fail 을 남기고 잘린 규칙을 server_only 로 표기한다', () => {
    // 조용히 자르면 판정 누락이 로그 어디에도 안 드러난다 — 로컬은 exit 1 인데 서버 재검은
    // 같은 대상에서 더 많은 fail 을 보고, 그 차이가 위조처럼 보인다.
    const log = runValidation({
      files: memoryFileSource({ 'leaks.json': manyDetections(FINDINGS_MAX_ITEMS + 500) }),
    });
    const byStatus = (status: string): readonly string[] =>
      log.findings.filter((finding) => finding.status === status).map((finding) => finding.ruleId);

    expect(log.findings.length).toBeLessThanOrEqual(FINDINGS_MAX_ITEMS);
    expect(validationLogViolations(log)).toEqual([]);
    // fail 이 우선 보존된다 — 상한의 대부분이 판정이다.
    expect(byStatus('fail').length).toBeGreaterThan(FINDINGS_MAX_ITEMS - RULES.length - 1);
    // 잘린 규칙(R06)이 "이 지점에서 판정하지 않았다"로 남는다.
    expect(byStatus('server_only')).toContain('R06');
    expect(log.summary.verdict).toBe('reject');
  });

  it('스키마의 모든 배열 상한이 생산 측이 집행하는 상수에서 온다', () => {
    // 스키마에만 적힌 상한은 생산 측이 집행하지 않는다 — 그 어긋남은 서버가 거부할 때까지
    // 아무에게도 안 보인다. 새 배열을 스키마에 더하면서 상수를 만들지 않으면 여기서 걸린다.
    const enforced = new Set<number>([DETAIL_LIST_MAX_ITEMS, FINDINGS_MAX_ITEMS, FILES_MAX_ITEMS]);
    const bounds = schemaBounds(VALIDATION_LOG_SCHEMA, 'maxItems');

    expect(bounds.filter(([, value]) => !enforced.has(value))).toEqual([]);
    expect(bounds.length).toBeGreaterThan(10);
  });

  it('revision 상한이 스키마와 생산 측에서 같은 값이다', () => {
    const revisionBounds = schemaBounds(VALIDATION_LOG_SCHEMA, 'maxLength').filter(([location]) =>
      location.includes('/revision/'),
    );

    expect(revisionBounds.map(([, value]) => value)).toEqual([REVISION_MAX_LENGTH]);
  });

  it('상한을 넘는 파일 수는 목록에서만 잘리고 판정은 전 파일을 본다', () => {
    // 목록 표기와 판정을 같이 자르면 상한이 곧 검사 우회다 — 파일을 상한 너머로 밀어 넣는 것만으로
    // 그 파일의 R06 이 사라진다. 자르는 것은 로그의 목록뿐이라는 것을 두 단언으로 나눠 고정한다.
    const files = memoryFileSource({
      'manifest.json': manifestWithLicense('MIT'),
      'a.md': '가\n',
      'b.md': '나\n',
      'zz-late.md': 'api_key=FAKE-DO-NOT-USE-9Z8Y7X6W5V\n',
    });
    const log = runValidation({ files, maxFiles: 2 });

    expect(log.target.files.map((file) => file.path)).toEqual(['a.md', 'b.md']);
    expect(validationLogViolations(log)).toEqual([]);
    expect(
      log.findings.filter((finding) => finding.ruleId === 'R06' && finding.status === 'fail'),
    ).toHaveLength(1);
  });
});
