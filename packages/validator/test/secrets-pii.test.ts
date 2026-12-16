// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R06(시크릿)과 R09(개인정보) — 검출 코퍼스와 오탐 코퍼스 양쪽.
 *
 * 코퍼스는 `scan-corpora.ts` 하나가 정본이다(노출 규약 스펙과 같은 값을 본다).
 * 그 코퍼스는 전부 **동작하지 않는 합성 sentinel** 이다. 아래 세 단언이 그것을 강제한다.
 * 1. 시크릿 코퍼스의 모든 파일이 `FAKE-DO-NOT-USE` 표식을 포함한다.
 * 2. 주민등록번호 합성 값의 생년월일 자리가 **불가능한 날짜**(99월 99일)라 실제 사람에게
 *    배정될 수 없다.
 * 3. 휴대전화번호는 미배정 대역(0000-0000)이다.
 *
 * 보안 셀프 프로브가 두 번째 축이다 — 검출된 값 자체가 finding, detail, 직렬화 어디에도
 * 나타나지 않는다는 것을 코퍼스 원문 토큰으로 되짚어 확인한다. 보호를 걷어내면 RED 가 된다.
 */
import { RULES } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { validationLogViolations } from '../src/log-format.js';
import { runValidation } from '../src/run.js';
import { checkPii } from '../src/checks/pii.js';
import { checkSecrets } from '../src/checks/secrets.js';
import {
  isValidResidentNumberChecksum,
  PII_PATTERNS,
  residentNumberWeight,
  SECRET_PATTERNS,
} from '../src/scan-patterns.js';
import type { ScanPattern } from '../src/checks/text-scan.js';
import { looksBinary, SCAN_MAX_BYTES, scanSkips, scanTarget } from '../src/checks/text-scan.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import {
  CLEAN_CORPUS,
  FAKE_MARK,
  patternIds,
  PII_CORPUS,
  PROSE_CORPUS,
  scan,
  SECRET_CORPUS,
  SYNTHETIC_PHONE,
  SYNTHETIC_RRN_INVALID,
  SYNTHETIC_RRN_VALID,
} from './scan-corpora.js';

describe('코퍼스 안전 (합성 sentinel)', () => {
  it('시크릿 코퍼스의 모든 파일이 FAKE-DO-NOT-USE 표식을 갖는다', () => {
    const unmarked = Object.entries(SECRET_CORPUS)
      .filter(([, text]) => !text.includes(FAKE_MARK))
      .map(([path]) => path);

    expect(unmarked).toEqual([]);
    expect(Object.keys(SECRET_CORPUS).length).toBeGreaterThan(3);
  });

  it('합성 주민등록번호의 생년월일 자리가 불가능한 날짜다 (실제 배정 불가)', () => {
    for (const value of [SYNTHETIC_RRN_VALID, SYNTHETIC_RRN_INVALID]) {
      expect(value.slice(2, 4)).toBe('99');
      expect(value.slice(4, 6)).toBe('99');
    }
    expect(SYNTHETIC_PHONE).toBe('010-0000-0000');
  });

  it('체크섬 검증이 유효, 무효를 가른다', () => {
    expect(isValidResidentNumberChecksum(SYNTHETIC_RRN_VALID)).toBe(true);
    expect(isValidResidentNumberChecksum(SYNTHETIC_RRN_INVALID)).toBe(false);
    expect(isValidResidentNumberChecksum('9999991000002')).toBe(true);
    expect(isValidResidentNumberChecksum('99999-91000002')).toBe(false);
    expect(isValidResidentNumberChecksum('1234')).toBe(false);
    expect(isValidResidentNumberChecksum('999999-9000000')).toBe(false);
  });

  it('닫힌 식으로 계산한 가중치가 공표된 표와 자리마다 같다', () => {
    const published = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];

    expect(published.map((_, position) => residentNumberWeight(position))).toEqual(published);
  });
});

describe('R06 시크릿 검출', () => {
  const findings = scan(SECRET_CORPUS).secrets;

  it('네 갈래 패턴이 모두 걸린다', () => {
    expect(patternIds(findings)).toEqual(
      expect.arrayContaining([
        'aws-access-key-id',
        'aws-secret-access-key',
        'credential-assignment',
        'license-key-assignment',
        'pem-private-key-block',
        'segmented-license-key',
      ]),
    );
  });

  it('전부 R06 reject fail 이고 문구가 카탈로그에서 온다', () => {
    const rule = RULES.find((candidate) => candidate.id === 'R06');

    expect(findings.length).toBeGreaterThan(0);
    expect([...new Set(findings.map((finding) => finding.ruleId))]).toEqual(['R06']);
    expect([...new Set(findings.map((finding) => finding.level))]).toEqual(['reject']);
    expect([...new Set(findings.map((finding) => finding.status))]).toEqual(['fail']);
    expect([...new Set(findings.map((finding) => finding.messageKo))]).toEqual([rule?.messageKo]);
  });

  it('검출된 값이 finding 직렬화 어디에도 나타나지 않는다 (셀프 프로브)', () => {
    const serialized = JSON.stringify(findings);
    const leakedTokens = [
      'AKIAFAKEDONOTUSE0000',
      'FAKE-DO-NOT-USE-00000000000000000000',
      'FAKE-DO-NOT-USE-A1B2C3D4E5',
      'FAKEX-DONOT-USEXX-00000-00000',
      'FAKE-DO-NOT-USE-9Z8Y7X6W5V',
      'BEGIN RSA PRIVATE KEY',
    ].filter((token) => serialized.includes(token));

    expect(leakedTokens).toEqual([]);
  });

  it('경로와 pointer 만으로 위치를 짚는다', () => {
    const jsonHit = findings.find(
      (finding) => finding.path === 'manifest.json' && finding.pointer === '/purpose',
    );

    expect(jsonHit).toBeDefined();
    expect(findings.some((finding) => finding.path === 'deploy/service.pem')).toBe(true);
    expect(findings.some((finding) => finding.path === 'app.conf')).toBe(true);
  });

  it('정상 코퍼스에서 오탐이 0건이다', () => {
    expect(scan(CLEAN_CORPUS).secrets).toEqual([]);
  });
});

describe('R09 개인정보 검출', () => {
  const findings = scan(PII_CORPUS).pii;

  it('주민등록번호(체크섬), 라벨된 주민등록번호, 휴대전화번호, 작업자 식별을 잡는다', () => {
    expect(patternIds(findings)).toEqual(
      expect.arrayContaining([
        'kr-mobile-phone',
        'kr-resident-registration-number',
        'kr-resident-registration-number-labeled',
        'worker-id-name-pair',
        'worker-name-labeled',
      ]),
    );
  });

  it('전부 R09 reject fail 이고 문구가 카탈로그에서 온다', () => {
    const rule = RULES.find((candidate) => candidate.id === 'R09');

    expect(findings.length).toBeGreaterThan(0);
    expect([...new Set(findings.map((finding) => finding.ruleId))]).toEqual(['R09']);
    expect([...new Set(findings.map((finding) => finding.level))]).toEqual(['reject']);
    expect([...new Set(findings.map((finding) => finding.messageKo))]).toEqual([rule?.messageKo]);
  });

  it('개인정보 값이 finding 직렬화 어디에도 나타나지 않는다 (셀프 프로브)', () => {
    const serialized = JSON.stringify(findings);
    const leakedTokens = [
      SYNTHETIC_RRN_VALID,
      SYNTHETIC_RRN_INVALID,
      SYNTHETIC_PHONE,
      '홍길동',
      '김철수',
      'A12345',
    ].filter((token) => serialized.includes(token));

    expect(leakedTokens).toEqual([]);
  });

  it('체크섬이 틀린 형식만으로는 라벨 없이 검출하지 않는다 (오탐 억제)', () => {
    const unlabeled = scan({
      'notes.json': JSON.stringify({ note: `일련번호 ${SYNTHETIC_RRN_INVALID}` }),
    }).pii;

    expect(unlabeled).toEqual([]);
  });

  it('정상 코퍼스에서 오탐이 0건이다', () => {
    expect(scan(CLEAN_CORPUS).pii).toEqual([]);
  });

  it('평범한 한국어 산문(필드 목록, 부인 문구)을 개인정보로 검출하지 않는다', () => {
    expect(scan(PROSE_CORPUS).pii).toEqual([]);
    expect(Object.keys(PROSE_CORPUS).length).toBeGreaterThan(5);
  });

  it('라벨된 진짜 이름은 여전히 잡는다 (보호가 과잉이 아닌지)', () => {
    const findings = scan({ 'note.md': '작업자: 김철수\n담당자 홍길동\n' }).pii;

    expect(patternIds(findings)).toEqual(['worker-name-labeled']);
    expect(findings[0]?.detail).toEqual({
      kind: 'pattern-match',
      patternId: 'worker-name-labeled',
      occurrences: 2,
    });
  });

  it('구분자가 없으면 성씨 + 2음절만 인정한다 (1음절 이름은 구분자가 있을 때만)', () => {
    expect(scan({ 'a.md': '작업자 김수\n' }).pii).toEqual([]);
    expect(patternIds(scan({ 'b.md': '작업자: 김수\n' }).pii)).toEqual(['worker-name-labeled']);
  });

  it('markdown 표 칸은 성씨 + 2음절만 이름으로 본다 (오탐 0, 검출은 유지)', () => {
    // 표 칸(`|`)은 대입이 아니라 칸 경계라 옆 칸에 아무 단어나 온다. 그래서 갈래를 좁혔는데,
    // 좁힘이 지나치면 표 안의 진짜 이름이 통째로 빠져나가고 넓히면 표가 통째로 오탐이 된다.
    // 두 방향을 함께 못박는다 — 어느 쪽으로 되돌려도 RED 다.
    const table = [
      '| 항목 | 값 |',
      '| --- | --- |',
      // stopword 가 아닌 값(강남)도 걸리지 않아야 한다 — stopword 목록에 기대는 보호가 아니다.
      '| 작업자 | 강남 |',
      '| 담당자 | 주간 |',
      '| 검사자 | 연락처 |',
    ].join('\n');

    expect(scan({ 'shift.md': table }).pii).toEqual([]);
    expect(patternIds(scan({ 'crew.md': '| 작업자 | 홍길동 |\n' }).pii)).toEqual([
      'worker-name-labeled',
    ]);
  });

  it('시크릿 코퍼스와 개인정보 코퍼스가 서로를 오염시키지 않는다', () => {
    expect(scan(SECRET_CORPUS).pii).toEqual([]);
    expect(scan(PII_CORPUS).secrets).toEqual([]);
  });
});

/**
 * ReDoS 가드는 **형태가 아니라 실측 증가율**로 본다.
 *
 * 그룹 안 중첩 수량자(`(a+)+`)만 보는 형태 검사는 필요조건일 뿐이다. `\s*[:=]?\s*` 처럼 상한 없는
 * 수량자 둘 사이에 optional 구분자를 두면 중첩이 없어도 길이 n 공백 런의 분할 가지가 O(n) 이라
 * 매칭이 이차식이 된다(입력 2배 → 시간 4배). 그래서 패턴마다 **자기 발동어**(정규식 소스의 리터럴
 * 단어)를 앞에 붙인 공백 런으로 n, 4n 시간을 재고 증가율이 선형 범위에 있는지 본다.
 *
 * 실측이라 벽시계 잡음(다른 프로세스의 CPU 점유로 인한 descheduling, GC, JIT 워밍업)이 섞인다.
 * 증가율 하나만 보면 작은 쪽 측정이 바닥값으로 clamp 되고 큰 쪽만 부풀 때 비율이 튀어 거짓 실패가
 * 난다. 그래서 잡음을 두 겹으로 막는다:
 *  1) **min-of-N** — 같은 측정을 N 회 반복해 **최소값**을 쓴다. 잡음은 위쪽으로만 튀므로 최소값은
 *     평균과 달리 꼬리에 끌려가지 않는다(대용량 스캔 실측: 단발 23ms → 이후 8ms 대).
 *  2) **증가율 + 절대 예산 두 축** — min-of-N 실측에서 선형 패턴의 LARGE_RUN 은 전부 0.2ms 미만,
 *     이차식 프로브는 410ms 대다. 절대 예산은 나눗셈이 없어 clamp 에 흔들리지 않는 독립 증거다.
 *     가드는 **두 축을 모두** 만족해야 통과하고(AND → 검출력은 오히려 늘어난다), 자기 검증 프로브는
 *     **어느 축이든 걸리면** 검출로 본다(OR). 한 축이 흔들려도 판정이 뒤집히지 않는다.
 */
const WORD_LITERAL = /[가-힣A-Za-z_]{2,}/g;

/** 공백 런 길이 두 축(4배 차이). 이차식이면 16배가 나온다. */
const SMALL_RUN = 4_000;
const LARGE_RUN = SMALL_RUN * 4;

/** 측정 반복 횟수. 최소값을 취하므로 3 회로도 워밍업과 단발 descheduling 이 걸러진다. */
const MEASURE_REPEATS = 3;

/**
 * 잡음 나눗셈 방지 바닥값. `performance.now()` 해상도와 JIT 워밍업을 감안하면 ms 미만 측정은
 * 신호가 아니다. 이전 값 0.5ms 는 너무 낮아, 부하 중 작은 쪽만 clamp 되면 비율이 튈 수 있었다.
 */
const NOISE_FLOOR_MS = 2;

/** 이차식과 선형을 가르는 증가율 문턱(선형 4배, 이차식 16배). */
const LINEAR_RATIO_LIMIT = 6;

/** LARGE_RUN 절대 시간 예산. 실측은 선형 패턴 0.2ms 미만 대 이차식 프로브 400ms 대다. */
const LARGE_RUN_BUDGET_MS = 25;

/** 대용량 적대적 입력 1회 스캔 예산. 실측 정상값은 10ms 대(첫 회는 워밍업으로 20ms 대). */
const ADVERSARIAL_BUDGET_MS = 250;

/** 정규식 소스에서 발동어 후보를 뽑는다. 빈 접두어(공백 런만)도 항상 함께 본다. */
const literalTriggers = (pattern: ScanPattern): readonly string[] => [
  '',
  ...new Set([...pattern.regex.source.matchAll(WORD_LITERAL)].map((match) => match[0])),
];

const elapsedMs = (action: () => void): number => {
  const start = performance.now();
  action();
  return performance.now() - start;
};

/** 같은 측정을 반복해 **최소값**을 취한다. 잡음은 위쪽으로만 튀므로 최소값이 가장 안정적이다. */
const minElapsedMs = (action: () => void): number =>
  Math.min(...Array.from({ length: MEASURE_REPEATS }, () => elapsedMs(action)));

/** 발동어 + 공백 런 입력에서 이 패턴이 쓰는 최악 시간(발동어별 min-of-N 중 최댓값). */
const worstMs = (pattern: ScanPattern, whitespace: number): number =>
  Math.max(
    ...literalTriggers(pattern).map((trigger) =>
      minElapsedMs(() => {
        void [...`${trigger}${' '.repeat(whitespace)}`.matchAll(pattern.regex)];
      }),
    ),
  );

interface WhitespaceCost {
  /** 공백 런을 4배로 늘렸을 때의 시간 증가율. */
  readonly growthRatio: number;
  /** LARGE_RUN 에서의 절대 최악 시간. */
  readonly largeMs: number;
}

const whitespaceCost = (pattern: ScanPattern): WhitespaceCost => {
  const smallMs = worstMs(pattern, SMALL_RUN);
  const largeMs = worstMs(pattern, LARGE_RUN);

  return { growthRatio: largeMs / Math.max(smallMs, NOISE_FLOOR_MS), largeMs };
};

/** 초선형 혐의가 걸린 축 이름. 비었으면 선형이다(어느 축이든 걸리면 혐의로 본다). */
const superlinearAxes = (cost: WhitespaceCost): readonly string[] => [
  ...(cost.growthRatio >= LINEAR_RATIO_LIMIT ? ['growth'] : []),
  ...(cost.largeMs >= LARGE_RUN_BUDGET_MS ? ['budget'] : []),
];

describe('정규식 안전', () => {
  const allPatterns: readonly ScanPattern[] = [...SECRET_PATTERNS, ...PII_PATTERNS];

  it('공백 런을 4배로 늘려도 시간이 선형 범위에 머문다 (polynomial ReDoS 가드)', () => {
    // 증가율과 절대 예산을 **모두** 만족해야 통과한다. 걸린 축 이름을 함께 남겨 실패 시
    // "어느 축이 왜 걸렸는지"가 바로 보이게 한다.
    const offenders = allPatterns
      .map((pattern) => ({ axes: superlinearAxes(whitespaceCost(pattern)), id: pattern.id }))
      .filter((row) => row.axes.length > 0);

    expect(offenders).toEqual([]);
    expect(allPatterns.length).toBeGreaterThan(8);
  });

  it('가드가 인접 모호 수량자를 실제로 잡아낸다 (통과 위장 방지)', () => {
    const ambiguous: ScanPattern = {
      id: 'probe-adjacent-ambiguous-quantifier',
      descriptionKo: '가드 자신을 검증하는 프로브. 라벨과 값 사이가 상한 없는 수량자 둘이다.',
      regex: new RegExp('작업자\\s*[:=]?\\s*(?:김)[가-힣]{2}', 'g'),
    };
    const cost = whitespaceCost(ambiguous);

    // 가드와 **같은 판정 함수**를 쓴다 — 문턱을 느슨하게 만들어 가드를 무력화하면 여기가 먼저 RED 다.
    expect(superlinearAxes(cost)).not.toEqual([]);
    // 절대 시간 축은 부하가 걸려도 위로만 움직여 거짓 실패가 없다. 이차식은 예산의 몇 배가 난다
    // (실측 400ms 대 vs 선형 패턴 0.2ms 미만).
    expect(cost.largeMs).toBeGreaterThan(LARGE_RUN_BUDGET_MS * 4);
    expect(literalTriggers(ambiguous)).toContain('작업자');
  });

  it('모든 패턴에 g 플래그가 있다 (건수 집계 전제)', () => {
    const missing = allPatterns.filter((pattern) => !pattern.regex.global).map((p) => p.id);

    expect(missing).toEqual([]);
  });

  it('패턴 id 가 유일하다', () => {
    const ids = allPatterns.map((pattern) => pattern.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('대용량 적대적 입력에서 선형에 가깝게 돈다', () => {
    const adversarial = [
      'api_key='.repeat(1),
      'A'.repeat(60_000),
      ' aws_secret_access_key=',
      '0-'.repeat(30_000),
      '010-0000-000'.repeat(5_000),
      'AKIA'.repeat(20_000),
      // 발동어 뒤에 공백 런을 붙인 갈래 — 라벨 간격이 이차식이면 여기서 초 단위로 늘어난다.
      `작업자${' '.repeat(50_000)}`,
      `사번${'\t'.repeat(50_000)}`,
    ].join('');
    const files = memoryFileSource({ 'big.log': adversarial });
    const findings = [...checkSecrets(files, []), ...checkPii(files, [])];
    // 여기도 min-of-N 이다. 단발 측정은 JIT 워밍업만으로 2배 이상 부풀어 예산을 3s 처럼 무의미하게
    // 넓혀야 했다. 최소값을 쓰면 250ms 로 조여도 안정적이라 이차식 회귀를 훨씬 일찍 잡는다.
    const scanMs = minElapsedMs(() => {
      void [...checkSecrets(files, []), ...checkPii(files, [])];
    });

    expect(adversarial.length).toBeGreaterThan(200_000);
    expect(findings.length).toBeGreaterThan(0);
    expect(scanMs).toBeLessThan(ADVERSARIAL_BUDGET_MS);
  });

  it('바이너리로 보이는 파일은 텍스트 패턴 검사에서 제외되고 그 사실이 남는다', () => {
    // 진짜 가중치, 이미지 파일은 앞부분에 NUL 이 수백, 수천 개다. 그 정도로 촘촘해야 바이너리다 —
    // 몇 개만으로 바이너리가 되면 그것이 곧 회피 통로다(아래 크기 구간 표가 그 반대 축을 덮는다).
    const files = memoryFileSource({
      'weights.bin': `${'\u0000\u0000\u0000x'.repeat(64)}api_key=FAKE-DO-NOT-USE-9Z8Y7X6W5V`,
    });

    expect(checkSecrets(files, [])).toEqual([]);
    expect(scanSkips(files, [])).toEqual([{ path: 'weights.bin', reason: 'binary' }]);
  });

  /**
   * 비율 문턱에 **절대 개수 하한**이 없으면 회피가 소형 파일로 그대로 옮겨간다 — 1% 는 NUL 1개당
   * 100바이트를 요구하므로 100바이트 미만 파일은 NUL 1개로 스킵이고, 20자 AWS 액세스 키와 14자
   * 주민등록번호는 그 안에 여유롭게 들어간다. 시크릿을 잔파일로 쪼개면 전량 회피다.
   * 그래서 문턱 아래 **크기 구간 전체**를 표로 덮는다.
   */
  it.each([
    [24, '키 하나짜리 잔파일'],
    [64, '짧은 메모'],
    [99, '비율 문턱 바로 아래'],
    [512, '보통 텍스트'],
  ])('NUL 을 섞어도 %i 바이트(%s) 파일은 검사를 회피하지 못한다', (size, label) => {
    const secret = 'AKIAIOSFODNN7EXAMPLE';
    const body = `${secret}\n${'x'.repeat(Math.max(0, size - secret.length - 2))}`;
    const sneaky = `\u0000${body}`;
    const files = memoryFileSource({ 'sneaky.md': sneaky });

    expect(looksBinary(sneaky), label).toBe(false);
    expect(scanSkips(files, []), label).toEqual([]);
    expect(checkSecrets(files, []).length, label).toBeGreaterThan(0);
  });

  it('NUL 한 바이트로는 검사를 회피할 수 없다 (본문이 긴 파일에서도 같다)', () => {
    // 바이너리 판정이 "NUL 이 있는가"면 텍스트 파일 앞에 NUL 하나를 붙이는 것만으로 R06, R09 가
    // 파일 단위로 꺼진다 — 가장 값싼 검사 회피다. 비율로 가르면 진짜 가중치 파일은 계속 걸러지고
    // 이 우회는 막힌다.
    const body = `api_key=FAKE-DO-NOT-USE-9Z8Y7X6W5V\n${'문서 본문 줄\n'.repeat(40)}`;
    // NUL 을 하나만 섞은 파일. 소스에 제어 문자를 리터럴로 박지 않고 escape 표기로 만든다.
    const sneaky = `\u0000${body}`;
    const files = memoryFileSource({ 'sneaky.md': sneaky });

    expect(looksBinary(sneaky)).toBe(false);
    expect(scanSkips(files, [])).toEqual([]);
    expect(checkSecrets(files, []).length).toBeGreaterThan(0);
  });
});

describe('원문 스캔 상한 (사각지대를 로그에 남긴다)', () => {
  const secret = 'api_key=FAKE-DO-NOT-USE-9Z8Y7X6W5V';
  /** 같은 갈래로 걸리지만 더 짧은 값. 상한 아래에 두려면 크기가 달라야 한다. */
  const shortSecret = 'api_key=FAKE-DO-NOT';

  it('상한을 넘는 파일도 앞부분까지는 스캔하고 사유를 남긴다 (크기로 회피할 수 없다)', () => {
    // 상한 초과를 **전량 회피**로 처리하면 크기만 부풀린 파일 하나로 R06, R09 를 통째로
    // 빠져나간다 — 상한 자체가 우회 통로가 된다. 앞부분은 보고, 못 본 뒤쪽만 사유로 남긴다.
    // 전량 적재가 아니라는 것은 "요청한 바이트가 상한을 넘지 않았다"로 단언한다.
    const requested: number[] = [];
    const source = memoryFileSource({ 'big.bin': secret, 'small.conf': shortSecret });
    const files = {
      ...source,
      read: (path: string): string => {
        throw new Error(`원문 스캔은 상한 없는 read 를 쓰지 않아야 한다: ${path}`);
      },
      readPrefix: (path: string, maxBytes: number): string => {
        requested.push(maxBytes);
        return source.readPrefix(path, maxBytes);
      },
    };
    const options = { maxBytes: shortSecret.length };

    // 앞부분에 있던 시크릿은 여전히 잡히고, 두 파일 다 스캔된다.
    expect(scanTarget(files, [], SECRET_PATTERNS, options).map((hit) => hit.path)).toEqual([
      'big.bin',
      'small.conf',
    ]);
    // 사각지대는 사유로 남는다(해시는 로그에 그대로 남는다 — 아래 케이스가 확인한다).
    expect(scanSkips(files, [], options)).toEqual([{ path: 'big.bin', reason: 'size_limit' }]);
    expect(Math.max(...requested)).toBeLessThanOrEqual(shortSecret.length);
  });

  it('기본 상한은 8MiB 이고 그 아래 파일은 그대로 스캔한다', () => {
    const files = memoryFileSource({ 'app.conf': secret });

    expect(SCAN_MAX_BYTES).toBe(8 * 1024 * 1024);
    expect(scanSkips(files, [])).toEqual([]);
    expect(checkSecrets(files, []).length).toBeGreaterThan(0);
  });

  it('건너뛴 파일이 로그에 사유 코드로 남는다 (해시는 그대로)', () => {
    const files = memoryFileSource({ 'weights.bin': secret, 'manifest.json': '{}' });
    const log = runValidation({ files, scanMaxBytes: secret.length - 1 });
    const skipped = log.target.files.find((file) => file.path === 'weights.bin');

    expect(skipped?.scanSkipped).toBe('size_limit');
    expect(skipped?.sha256).toBe(files.stat('weights.bin').sha256);
    expect(log.target.files.find((file) => file.path === 'manifest.json')?.scanSkipped).toBe(
      undefined,
    );
    expect(validationLogViolations(log)).toEqual([]);
    expect(log.findings.some((finding) => finding.ruleId === 'R06')).toBe(true);
  });
});
