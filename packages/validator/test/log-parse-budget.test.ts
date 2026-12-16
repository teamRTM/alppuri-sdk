// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 불변식 B — `parseValidationLog` 의 **최악 입력 시간 예산**.
 *
 * 경계 검증의 비용은 거부 경로만 보면 놓친다. 스키마를 **완전히 만족하는** 로그도 재구성 단계
 * (`makeFinding` → `redactPointer` → `isDetectable`)를 전부 통과하므로, 그 경로가 초선형이면
 * 정상 로그 하나로 서버 재검을 멈출 수 있다. 실제로 findings 10,000 × 긴 pointer 로그가
 * CPU 수십 초를 쓴 적이 있고, 그 입력은 **거부되지도 않는** 정상 로그였다.
 *
 * 그래서 여기서는 (1) 스키마를 만족한다는 것을 먼저 확인하고, (2) 입력을 4배로 늘렸을 때 시간이
 * 선형 범위에 머무는지(증가율)와 (3) 절대 예산을 함께 본다. 타이밍은 CPU 포화에서 위로만 튀므로
 * `secrets-pii.test.ts` 와 같은 방식으로 **반복 측정의 최소값**을 쓴다.
 */
import { findRuleById } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { parseValidationLogText, validationLogViolations } from '../src/log-format.js';
import { LOG_VERSION } from '../src/log-schema.js';

/** pointer 세그먼트 수. 스키마가 허용하는 최댓값 언저리가 곧 최악 입력이다. */
const POINTER_SEGMENTS = 64;

/** 세그먼트 하나의 길이. 노출 규약의 형태 관문(식별자 형태, 64자 이하)을 **통과하는** 값이라야
 * 뒤쪽의 검출 패턴 재적용까지 실제로 돈다 — 형태에서 걸리면 최악 경로가 아니다. */
const SEGMENT_LENGTH = 13;

/** 세그먼트를 전부 다르게 만든다 — 값별 memo 로 우연히 빨라지는 입력은 최악이 아니다. */
const pointerOf = (seed: number): string =>
  Array.from(
    { length: POINTER_SEGMENTS },
    (_, index) => `/${`s${String(seed)}x${String(index)}`.padEnd(SEGMENT_LENGTH, 'abcdefgh')}`,
  ).join('');

const RULE_ID = 'R01';

const logText = (findingCount: number): string => {
  const rule = findRuleById(RULE_ID);
  if (rule === undefined) {
    throw new Error('규칙 카탈로그에 R01 이 없다');
  }
  return JSON.stringify({
    logVersion: LOG_VERSION,
    standardVersion: '0.1-draft',
    validatorVersion: '0.1.0',
    target: { repoType: 'unknown', revision: '', files: [] },
    summary: { verdict: 'pass', rejectCount: 0, warnCount: 0, infoCount: 0, serverOnlyCount: 0 },
    findings: Array.from({ length: findingCount }, (_, index) => ({
      ruleId: rule.id,
      tc: rule.tc,
      level: rule.level,
      status: 'pass',
      messageKo: rule.messageKo,
      path: '',
      pointer: pointerOf(index),
      detail: { kind: 'none' },
    })),
  });
};

const SMALL_COUNT = 2_500;
const LARGE_COUNT = SMALL_COUNT * 4;

/** 측정 반복 횟수. 최소값을 취하므로 워밍업과 단발 descheduling 이 걸러진다. */
const MEASURE_REPEATS = 3;

/** 선형과 초선형을 가르는 증가율 문턱(선형 4배, 이차식 16배). */
const LINEAR_RATIO_LIMIT = 6;

/**
 * `LARGE_COUNT` 1회 파싱의 절대 예산. 실측 정상값의 몇 배를 남겨 CPU 포화에서도 흔들리지 않게
 * 두되, 회귀(수십 초)와는 자릿수가 다르도록 잡는다.
 */
const LARGE_BUDGET_MS = 4_000;

/**
 * 이 파일의 하네스 타임아웃. **예산 단언이 실패 지점이어야 한다** — 기본값(5s)을 그대로 두면
 * 측정 자체가 그 안에 들어가지 못한다(두 크기 × `MEASURE_REPEATS` 회 + 11MiB 입력 조립).
 * 그러면 `LARGE_BUDGET_MS` 는 도달할 수 없는 죽은 값이 되고, 회귀가 나도 "예산 초과"가 아니라
 * "타임아웃"으로만 보여 원인이 흐려진다. 회귀(수십 초)와는 자릿수가 다르게 잡는다.
 */
const HARNESS_TIMEOUT_MS = 120_000;

const elapsedMs = (action: () => void): number => {
  const start = performance.now();
  action();
  return performance.now() - start;
};

const minElapsedMs = (action: () => void): number =>
  Math.min(...Array.from({ length: MEASURE_REPEATS }, () => elapsedMs(action)));

describe('불변식 B — 로그 파싱 시간 예산', () => {
  it('최악 입력이 실제로 스키마를 완전히 만족한다 (거부 경로로 새지 않는다)', () => {
    const value: unknown = JSON.parse(logText(3));

    expect(validationLogViolations(value)).toEqual([]);
    expect(pointerOf(0).length).toBeGreaterThan(800);
    expect(pointerOf(0).split('/').length - 1).toBe(POINTER_SEGMENTS);
  });

  it(
    'findings 를 4배로 늘려도 파싱 시간이 선형 범위에 머문다',
    () => {
      const small = logText(SMALL_COUNT);
      const large = logText(LARGE_COUNT);

      const smallMs = minElapsedMs(() => void parseValidationLogText(small));
      const largeMs = minElapsedMs(() => void parseValidationLogText(large));

      const report = `small=${String(Math.round(smallMs))}ms large=${String(Math.round(largeMs))}ms`;

      expect(largeMs / smallMs, report).toBeLessThan(LINEAR_RATIO_LIMIT);
      expect(largeMs, report).toBeLessThan(LARGE_BUDGET_MS);
    },
    HARNESS_TIMEOUT_MS,
  );
});
