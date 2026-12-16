// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import {
  ACTION_TESTS,
  BADGE_CONDITIONS_KO,
  COMPOSITE_TESTS,
  DATASET_TESTS,
} from '../src/action-tests.js';
import type { Rule } from '../src/rules.js';
import { findRuleById, RULES } from '../src/rules.js';
import { renderConformanceChapter } from '../src/standard-conformance.js';

const chapter = renderConformanceChapter();
const rowOf = (code: string): string =>
  chapter.split('\n').find((line) => line.startsWith(`| \`${code}\` |`)) ?? '';

describe('적합성 장 — 카탈로그에서 생성한다(손 표 없음)', () => {
  it('7장 제목과 절 제목을 갖는다', () => {
    expect(chapter.startsWith('# 7. 적합성\n')).toBe(true);
    expect(chapter).toContain('## 7.2 선언과 업로드 검사 규칙');
    expect(chapter).toContain('## 7.6 배지 조건');
  });

  it.each([
    ...RULES.map((rule) => rule.id),
    ...ACTION_TESTS.map((test) => test.id),
    ...DATASET_TESTS.map((test) => test.id),
    ...COMPOSITE_TESTS.map((test) => test.id),
  ])('%s 가 표에 한 줄로 실린다', (code) => {
    expect(chapter.split('\n').filter((line) => line.startsWith(`| \`${code}\` |`))).toHaveLength(
      1,
    );
  });

  it('M03 은 표준 draft 에서 참고, published 에서 차단이고 폐기 값은 상태와 무관하게 경고다', () => {
    expect(rowOf('M03')).toContain('| 참고(info) | 차단(reject) |');
    expect(chapter).toContain('`M03`: 폐기된 값을 쓰면 표준 상태와 무관하게 경고(warn)다');
  });

  it('표준 상태와 무관한 규칙은 두 칸이 같다', () => {
    expect(rowOf('R10')).toContain('| 차단(reject) | 차단(reject) |');
    expect(rowOf('W18')).toContain('| 참고(info) | 참고(info) |');
  });

  it('판정 기준 칸은 카탈로그 문구를 그대로 쓴다(표 구분자는 escape)', () => {
    const r06 = findRuleById('R06') as Rule;

    expect(rowOf('R06')).toContain(r06.messageKo);
    expect(rowOf('ACT-05')).toContain('ACT_EXPECT_MISMATCH');
    expect(rowOf('CP-05')).toContain('동적');
    expect(rowOf('CP-01')).toContain('정적');
  });

  it('배지 조건은 카탈로그의 문장을 목록으로 싣는다', () => {
    expect(BADGE_CONDITIONS_KO.length).toBeGreaterThan(0);
    for (const condition of BADGE_CONDITIONS_KO) {
      expect(chapter).toContain(`- ${condition}`);
    }
  });

  it('카탈로그를 주입하면 그 행만 그린다(문구의 | 를 escape)', () => {
    const only = renderConformanceChapter({
      rules: [{ ...(findRuleById('M01') as Rule), messageKo: 'a | b' }],
      actionTests: [],
      datasetTests: [],
      compositeTests: [],
      badgeConditions: [],
    });

    expect(only).toContain('a \\| b');
    expect(only).not.toContain('`M02`');
    expect(only).toContain('(항목 없음)');
  });
});
