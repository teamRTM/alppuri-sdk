// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 노출 규약 — 검출된 값이 **다른 규칙의 로그 필드를 타고** 새어 나가지 않는가.
 *
 * 축이 셋이다.
 * 1. **판정기의 두 집합**(노출 축과 판정 축)이 각자의 패턴 전수와 같은 답을 낸다.
 * 2. **규칙 교차 유출** — R03, R04, R05, R12, W16 의 `detail` 과 pointer 로 문서 문자열이 나가지 않는다.
 * 3. **경로 좁힘** — 좁힘마다 그것을 설명하는 finding 이 있고, 좁힘 표기가 파일을 구분한다.
 */
import { describe, expect, it } from 'vitest';

import { formatSummary } from '../src/cli.js';
import {
  makeFinding,
  PATH_MAX_LENGTH,
  POINTER_MAX_SEGMENTS,
  redactDetailValue,
  redactPath,
  redactPointer,
} from '../src/findings.js';
import { parseValidationLogText } from '../src/log-format.js';
import { orderedMarker, redactionMarker } from '../src/marker.js';
import { runValidation } from '../src/run.js';
import {
  countMatches,
  DETECTABLE_PATTERNS,
  isDetectable,
  isJudgedDetectable,
  PII_PATTERNS,
  SECRET_PATTERNS,
} from '../src/scan-patterns.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import {
  CLEAN_CORPUS,
  FAKE_MARK,
  PII_CORPUS,
  PROSE_CORPUS,
  SECRET_CORPUS,
  SYNTHETIC_RRN_INVALID,
  SYNTHETIC_RRN_VALID,
} from './scan-corpora.js';

describe('검출 판정기 — 두 축이 각자의 패턴 집합과 동치다', () => {
  const JUDGED_PATTERNS = [...SECRET_PATTERNS, ...PII_PATTERNS];

  const PROBES: readonly string[] = [
    ...Object.values(SECRET_CORPUS),
    ...Object.values(PII_CORPUS),
    ...Object.values(CLEAN_CORPUS),
    ...Object.values(PROSE_CORPUS),
    '',
    'CRACK',
    'hong@example.com',
    'AKIAFAKEDONOTUSE0000',
    '240115-1234567',
    SYNTHETIC_RRN_VALID,
  ];

  it('탐침 최적화가 countMatches 전수 판정과 같은 답을 낸다 (두 집합 모두)', () => {
    const disagreements = PROBES.filter(
      (value) =>
        isDetectable(value) !==
          DETECTABLE_PATTERNS.some((pattern) => countMatches(pattern, value) > 0) ||
        isJudgedDetectable(value) !==
          JUDGED_PATTERNS.some((pattern) => countMatches(pattern, value) > 0),
    );

    expect(disagreements).toEqual([]);
    expect(PROBES.length).toBeGreaterThan(15);
  });

  it('두 축이 노출 전용 형태에서만 갈린다', () => {
    // 이메일은 노출 축에만 있다 — 판정 축이 이것까지 보면 경로가 finding 없이 좁혀진다.
    expect([isDetectable('hong@example.com'), isJudgedDetectable('hong@example.com')]).toEqual([
      true,
      false,
    ]);
    expect([
      isDetectable('AKIAFAKEDONOTUSE0000'),
      isJudgedDetectable('AKIAFAKEDONOTUSE0000'),
    ]).toEqual([true, true]);
    // 빈 교대로 조립된 탐침(`//`)은 **모든** 문자열에 걸린다. 그 사고를 여기서 막는다.
    expect([isDetectable(''), isJudgedDetectable('')]).toEqual([false, false]);
  });
});

describe('규칙 교차 유출 (detail 노출 규약)', () => {
  /**
   * 정상 문서 필드에 심은 합성 sentinel. 개인정보와 시크릿 형태를 한 문자열에 담았다.
   * R06, R09 가 값을 가려도 **다른 규칙이 같은 문자열을 detail 에 원문으로 실으면** 로그가 유출
   * 경로가 된다(그 로그는 CLI 출력을 지나 허브에 영구 저장된다).
   */
  const CROSS_SENTINEL = `작업자 홍길동 ${SYNTHETIC_RRN_VALID} api_key=AKIAFAKEDONOTUSE0000`;

  const CROSS_TARGET: Readonly<Record<string, string>> = {
    'model-manifest.json': JSON.stringify({
      model_id: CROSS_SENTINEL,
      license: CROSS_SENTINEL,
      allowed_labels: [CROSS_SENTINEL],
      input_from: { kind: 'model', model_id: CROSS_SENTINEL },
    }),
    'function.json': JSON.stringify({
      function_id: 'infer',
      input: { fields: [{ name: CROSS_SENTINEL, config: { kind: 'num' } }] },
    }),
    'report.json': JSON.stringify({
      task: 'classification',
      metrics: [{ name: CROSS_SENTINEL, value: 1 }],
    }),
    'src/a.py': '# SPDX-License-Identifier: MIT\n',
  };

  it('R03, R04, R05, R12, W16 을 통과한 문서 문자열이 로그와 사람 요약 어디에도 남지 않는다', () => {
    const log = runValidation({ files: memoryFileSource(CROSS_TARGET) });
    const detailKinds = [...new Set(log.findings.map((finding) => finding.detail.kind))].sort();
    const serialized = `${JSON.stringify(log)}\n${formatSummary('target', log)}`;

    // 통로가 실제로 열렸는지 먼저 본다 — 안 열렸으면 이 프로브는 공허하다.
    expect(detailKinds).toEqual(
      expect.arrayContaining([
        'chaining-cycle',
        'label',
        'license-header-mismatch',
        'metrics-misaligned',
        'signature',
      ]),
    );
    expect(
      [CROSS_SENTINEL, '홍길동', SYNTHETIC_RRN_VALID, 'AKIAFAKEDONOTUSE0000'].filter((token) =>
        serialized.includes(token),
      ),
    ).toEqual([]);
    expect(serialized).toContain('<redacted:id=');
  });

  it('노출 규약이 식별자 형태는 통과시키고 본문 조각만 버린다', () => {
    for (const allowed of ['CRACK', 'Apache-2.0', '@alppuri/db', 'detector@1.2.0', 'f1', '']) {
      expect(redactDetailValue(allowed), allowed).toBe(allowed);
    }
    const denied = [
      '작업자 홍길동',
      'api_key=AKIA',
      'a'.repeat(65),
      '"quoted"',
      // 형태 관문(식별자 문자, 짧음)을 **완전히 통과하는** 값. 하이픈이 없어 형태 패턴에는 걸리지
      // 않고 체크섬 검증까지 가야 검출된다 — 검출 관문이 형식 일치만 보는 것이 아님을 고정한다.
      SYNTHETIC_RRN_VALID.replace('-', ''),
    ];
    for (const value of denied) {
      const redacted = redactDetailValue(value);

      expect(redacted, value).toBe(redactionMarker(value));
      // 멱등이어야 한다 — 역직렬화가 findings 를 다시 만들므로 왕복마다 표기가 달라지면
      // 서버 재검 대조가 diff 로 무너진다.
      expect(redactDetailValue(redacted), value).toBe(redacted);
    }
    // 체크섬이 틀린 같은 형태는 하이픈이 없으면 검출이 아니다(관문이 형태만 보지 않는다는 역방향).
    const invalid = SYNTHETIC_RRN_INVALID.replace('-', '');
    expect(redactDetailValue(invalid)).toBe(invalid);
  });

  /**
   * pointer 세그먼트는 **검사 대상 문서의 키**에서 조립되므로 그 자체가 문서 내용이다.
   * 좁힘 비용 때문에 검출 관문을 pointer 통째로 앞당겼는데, 그 앞당김이 성립하려면 "이어 붙인
   * 문자열이 깨끗하면 세그먼트도 전부 깨끗하다"가 참이어야 한다. 그 등가를 여기서 못박는다 —
   * 앞당김이 잘못되면(세그먼트만 걸리는 값을 놓치면) 이 단언이 먼저 RED 다.
   */
  it('시크릿, 개인정보를 담은 pointer 세그먼트만 좁혀지고 구조는 남는다', () => {
    const noHyphenRrn = SYNTHETIC_RRN_VALID.replace('-', '');
    const cases: readonly (readonly [string, string])[] = [
      // 형태 관문은 통과하고 검출 관문에서만 걸리는 값들이다(형태만 보면 전부 살아남는다).
      ['/meta/작업자:홍길동/value', `/meta/${redactionMarker('작업자:홍길동')}/value`],
      [`/records/${noHyphenRrn}/id`, `/records/${redactionMarker(noHyphenRrn)}/id`],
      ['/models/0/purpose', '/models/0/purpose'],
      ['', ''],
    ];

    for (const [pointer, expected] of cases) {
      expect(redactPointer(pointer), pointer).toBe(expected);
      // 멱등 — 역직렬화가 findings 를 다시 만들므로 왕복마다 표기가 달라지면 대조가 무너진다.
      expect(redactPointer(expected), pointer).toBe(expected);
    }
  });

  /**
   * `misaligned` 는 **업로더가 임의로 쓴 문자열**이 detail 로 들어오는 유일한 자리다. 닫힌 어휘로
   * 받되 문법이 느슨하면(공백만 막거나 유니코드 문자를 열어 두면) 이름과 주소가 그대로 로그에
   * 실린다 — 라벨 없는 한국어 이름과 주소는 R06, R09 어느 패턴에도 안 걸려 검출 관문도 막지 못한다.
   * 양쪽 코퍼스를 함께 둔다: 문법을 넓히면 아래가, 좁히면 위가 RED 다.
   */
  it('지표 이름은 닫힌 토큰만 원문으로 남기고 자유 텍스트는 버린다', () => {
    const misalignedOf = (value: string): unknown =>
      makeFinding('W16', 'fail', {
        detail: { kind: 'metrics-misaligned', task: 'classification', misaligned: [value] },
      }).detail;
    const detailOf = (value: string): unknown => ({
      kind: 'metrics-misaligned',
      task: 'classification',
      misaligned: [value],
    });

    for (const name of ['accuracy', 'f1_score', 'iou@0.5', 'mAP/50', 'rmse', 'roc_auc']) {
      expect(misalignedOf(name), name).toEqual(detailOf(name));
    }
    for (const text of [
      '김철수(담당)',
      '서울시강남구테헤란로123',
      'Kim Chulsoo',
      'John Smith Manager',
      '123 Teheran-ro Gangnam Seoul',
      // 대가는 명시해 둔다 — 한국어 지표 이름과 공백을 담은 이름도 함께 좁혀진다.
      // 자유 텍스트와 가를 문법이 없다(무엇이 어긋났는지는 pointer 와 task 가 말한다).
      '재현율(macro)',
      'top-5 accuracy',
    ]) {
      expect(misalignedOf(text), text).toEqual(detailOf(redactionMarker(text)));
    }
  });

  it('좁힌 pointer 는 깊이와 무관하게 발행 스키마의 길이 상한 안에 머문다', () => {
    // 세그먼트마다 좁힘 표기(22자)로 바뀌므로 세그먼트 수 상한(64)만으로는 길이 상한(1024)을
    // 지키지 못한다 — 두 상한이 서로를 보지 않으면 깊이 45~64 에서 우리 로그가 우리 스키마를 어긴다.
    const overLong = Array.from({ length: POINTER_MAX_SEGMENTS }, (_, index) => {
      const depth = index + 1;
      return [depth, redactPointer('/ '.repeat(depth)).length] as const;
    }).filter(([, length]) => length > PATH_MAX_LENGTH);

    expect(overLong).toEqual([]);
    // 얕은 pointer 는 세그먼트별 좁힘이 그대로 남는다(통째 폴백이 과잉이 아님).
    expect(redactPointer('/ / ')).toBe(`/${redactionMarker(' ')}/${redactionMarker(' ')}`);
  });

  it('memo 상한을 넘겨도 판정이 바뀌지 않는다 (캐시가 정답을 대신하지 않는다)', () => {
    // 값별 memo 에는 상한이 있고, 넘치면 통째로 비운다. 그 비움이 판정을 흔들면 같은 로그가
    // 실행 순서에 따라 다른 좁힘을 내게 되어 서버 재검 대조가 무너진다.
    const secret = 'AKIAIOSFODNN7EXAMPLE';
    const before = redactDetailValue(secret);

    for (let index = 0; index < 6_000; index += 1) {
      void redactDetailValue(`filler${String(index)}`);
    }

    expect(before).toBe(redactionMarker(secret));
    expect(redactDetailValue(secret)).toBe(before);
    expect(redactDetailValue('filler0')).toBe('filler0');
  });
});

/**
 * 경로 좁힘의 축.
 *
 * 경로는 리포트가 "어느 파일인가"를 말하는 **좌표**라, 대응 finding 없이 좁히면 정보만 사라진다.
 * 그래서 관문 2 가 판정 축(R06, R09)과 같은 집합을 쓴다. 여기서 세우는 명제는 둘이다 —
 * (1) 좁혀진 경로마다 그것을 설명하는 finding 이 있다, (2) 판정이 pass 인 경로는 좁혀지지 않는다.
 * 관문을 노출 축으로 되돌리면 두 단언이 모두 RED 다.
 */
describe('경로 좁힘 — 좁힘마다 대응 finding 이 있다', () => {
  const NAMED_TARGET: Readonly<Record<string, string>> = {
    'manifest.json': JSON.stringify({ model_id: 'press-crack-detector' }),
    // 판정 축에 걸리는 이름들.
    'AKIAFAKEDONOTUSE0000.md': `# ${FAKE_MARK}\n`,
    [`검사결과_${SYNTHETIC_RRN_VALID}.txt`]: '검사 결과 요약\n',
    // 판정 축에 걸리지 않는 이름들 — 체크섬이 틀린 13자리와 이메일 형태(노출 전용 축).
    'lot/240115-1234567_report.csv': '측정 요약\n',
    'docs/문의_hong@example.com.md': '문의 안내\n',
  };

  const CLEAN_NAMES = ['docs/문의_hong@example.com.md', 'lot/240115-1234567_report.csv'];

  const isRedacted = (path: string): boolean => path.startsWith('<redacted:');

  const namedLog = (): ReturnType<typeof runValidation> =>
    runValidation({ files: memoryFileSource(NAMED_TARGET) });

  it('좁힘 표기가 값을 버리고 자리만 남긴다 (결정적, 멱등)', () => {
    const marker = redactPath('AKIAFAKEDONOTUSE0000.md');

    expect(marker).toMatch(/^<redacted:id=[0-9a-f]{8}>$/);
    // 결정성 — 같은 값은 언제나 같은 표기여야 서버 재검 대조가 성립한다.
    expect(redactPath('AKIAFAKEDONOTUSE0000.md')).toBe(marker);
    // 판별 — 길이가 같은 다른 값은 다른 표기여야 dedupe 가 둘을 접지 않는다.
    expect(redactPath('AKIAFAKEDONOTUSE1111.md')).not.toBe(marker);
    // 원문 길이도 남기지 않는다(후보 공간을 좁혀 주는 단서다).
    expect(marker).not.toContain('23');
    // 멱등 — 표기를 다시 좁혀도 그대로다.
    expect(redactPath(marker)).toBe(marker);
    expect(redactDetailValue(marker)).toBe(marker);
  });

  it('판별자는 FNV-1a 64비트 상위 32비트 그대로다 (순번 매김의 정렬 순서가 SDK 와 같다)', () => {
    // 발행 순번은 판별자의 **정렬 순서**로 매긴다. 판별자 함수가 바뀌면 같은 대상에서 SDK 와 서버가
    // 다른 순번을 내 재검 대조가 무너진다 — 구현을 바꿔도 이 참조 구현과 비트 단위로 같아야 한다.
    const reference = (value: string): string => {
      let hash = 0xcbf29ce484222325n;
      // 코드 유닛 단위다(`Array.from(value)` 는 코드 포인트라 서로게이트 쌍에서 갈린다).
      for (const code of Array.from({ length: value.length }, (_, i) => value.charCodeAt(i))) {
        hash = ((hash ^ BigInt(code & 0xff)) * 0x100000001b3n) & 0xffffffffffffffffn;
        hash = ((hash ^ BigInt(code >> 8)) * 0x100000001b3n) & 0xffffffffffffffffn;
      }
      return `<redacted:id=${hash.toString(16).padStart(16, '0').slice(0, 8)}>`;
    };
    const samples = [
      '',
      'a',
      'AKIAFAKEDONOTUSE0000.md',
      '작업자 김철수 900101-1234567',
      '\u0000￿😀',
      '/fields/0/fields/0'.repeat(300),
      Array.from({ length: 512 }, (_, index) => String.fromCharCode(index * 131)).join(''),
    ];

    expect(samples.map(redactionMarker)).toEqual(samples.map(reference));
  });

  it('발행된 표기는 값의 함수가 아니라 이 로그 안의 순번이다', () => {
    const log = namedLog();
    const serialized = JSON.stringify(log);
    const redactedPaths = log.target.files.map((file) => file.path).filter(isRedacted);

    // 값에서 만든 판별자는 **발행되지 않는다**. 발행하면 후보 공간이 좁은 값(휴대폰 번호 8×10^8,
    // 사번은 그보다 작다)이 전수 대입으로 사실상 유일하게 복원되고, 전역 고정 함수라 그 대응표를
    // 모든 로그에 재사용할 수 있다. 순번은 로그 밖에서 의미가 없어 두 성질이 함께 사라진다.
    expect(serialized).not.toContain(redactionMarker('AKIAFAKEDONOTUSE0000.md'));
    expect(redactedPaths).toEqual([orderedMarker(1), orderedMarker(2)]);
    // 결정성 — 같은 대상은 언제 돌려도 같은 로그다(서버 재검 대조가 diff 로 무너지지 않게).
    expect(JSON.stringify(namedLog())).toBe(serialized);
    // 멱등 — 왕복해도 표기가 그대로다(역직렬화가 findings 를 다시 만든다).
    expect(parseValidationLogText(serialized)).toEqual(log);
  });

  it('길이가 같은 서로 다른 파일의 검출이 1건으로 접히지 않는다', () => {
    // 좁힘 표기가 길이만 담으면 이름 길이가 같은 두 파일이 dedupe 에서 같은 키가 되어
    // R06 fail 2건이 1건으로 줄어든다(검출 손실). 그 회귀를 여기서 막는다.
    const log = runValidation({
      files: memoryFileSource({
        'AKIAFAKEDONOTUSE0000.md': `# ${FAKE_MARK}\n`,
        'AKIAFAKEDONOTUSE1111.md': `# ${FAKE_MARK}\n`,
      }),
    });
    const detections = log.findings.filter(
      (finding) => finding.ruleId === 'R06' && finding.status === 'fail',
    );

    expect(detections).toHaveLength(2);
    expect(new Set(detections.map((finding) => finding.path)).size).toBe(2);
    expect(log.target.files.map((file) => file.path).filter(isRedacted)).toHaveLength(2);
  });

  it('좁혀진 files[].path 마다 그것을 설명하는 R06, R09 fail 이 같은 로그에 있다', () => {
    const log = namedLog();
    const redactedPaths = log.target.files.map((file) => file.path).filter(isRedacted);
    const explained = redactedPaths.filter((path) =>
      log.findings.some(
        (finding) =>
          finding.path === path &&
          finding.status === 'fail' &&
          (finding.ruleId === 'R06' || finding.ruleId === 'R09'),
      ),
    );

    // 통로가 실제로 열렸는지 먼저 본다 — 좁힘이 0건이면 이 명제는 공허하다.
    expect(redactedPaths).toHaveLength(2);
    expect(explained).toEqual(redactedPaths);
  });

  it('판정이 pass 인 경로는 좁히지 않는다 (무관한 규칙의 경로까지 지우지 않는다)', () => {
    const log = namedLog();
    const paths = log.target.files.map((file) => file.path);
    const docPath = CLEAN_NAMES[0] ?? '';

    expect(paths).toEqual(expect.arrayContaining(CLEAN_NAMES));
    expect(
      log.findings.some((finding) => finding.ruleId === 'W17' && finding.path === docPath),
    ).toBe(true);
  });
});
