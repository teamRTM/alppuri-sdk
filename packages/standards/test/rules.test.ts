// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';

import type { Rule, RuleEvaluatedBy, RuleTarget } from '../src/rules.js';
import {
  findRuleById,
  INFO_RULE_IDS,
  messageKoOf,
  isRejectRuleId,
  REJECT_RULE_IDS,
  RULES,
  rulesByLevel,
  rulesEvaluatedBy,
  standardFitLevelOf,
  WARN_RULE_IDS,
} from '../src/rules.js';

const TARGETS: readonly RuleTarget[] = ['manifest', 'envelope', 'function', 'files', 'repo'];
const EVALUATED_BY: readonly RuleEvaluatedBy[] = ['local', 'server', 'both'];
const nonEmpty = (rule: Rule): readonly string[] =>
  [rule.tc, rule.titleKo, rule.messageKo].filter((value) => value.trim().length === 0);

describe('규칙 카탈로그', () => {
  it('표준 상태에 따라 등급이 바뀌는 규칙은 M03 하나이고 카탈로그가 그 등급을 적는다', () => {
    expect(RULES.filter((rule) => rule.draftLevel !== undefined).map((rule) => rule.id)).toEqual([
      'M03',
    ]);
    expect(findRuleById('M03')).toMatchObject({ draftLevel: 'info', deprecatedValueLevel: 'warn' });
  });

  it.each([
    ['M03', false, false, 'reject'],
    ['M03', true, false, 'info'],
    ['M03', true, true, 'warn'],
    ['M03', false, true, 'warn'],
    ['R10', true, false, 'reject'],
    ['R10', false, true, 'reject'],
  ] as const)(
    '%s 의 표준 적합 등급(draft=%s, 폐기 값=%s)은 %s 다',
    (id, draft, deprecatedValue, level) => {
      expect(standardFitLevelOf(findRuleById(id) as Rule, { draft, deprecatedValue })).toBe(level);
    },
  );

  it('정확히 22건이고 차단 6 + 참고 16 이다 (경고 등급은 지금 비어 있다)', () => {
    expect(RULES).toHaveLength(22);
    expect(rulesByLevel('reject')).toHaveLength(6);
    expect(rulesByLevel('warn')).toHaveLength(0);
    expect(rulesByLevel('info')).toHaveLength(16);
    expect(WARN_RULE_IDS).toEqual([]);
  });

  it('차단은 선언 문법(M01, M02), 표준 적합(M03, draft 에선 판정이 내린다)과 허브 안전(R06, R09, R10) 6건이다', () => {
    expect(REJECT_RULE_IDS).toEqual(['M01', 'M02', 'M03', 'R06', 'R09', 'R10']);
    expect(INFO_RULE_IDS).toEqual([
      'M04',
      'R01',
      'R02',
      'R03',
      'R04',
      'R05',
      'R07',
      'R08',
      'R11',
      'R12',
      'W13',
      'W14',
      'W15',
      'W16',
      'W17',
      'W18',
    ]);
  });

  it('id 와 tc 에 중복이 0건이고 선언 문법 규칙은 TC-MAN 계열이다', () => {
    const ids = RULES.map((rule) => rule.id);
    const tcs = RULES.map((rule) => rule.tc);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(tcs).size).toBe(tcs.length);
    expect(findRuleById('M01')?.tc).toBe('TC-MAN-001');
    expect(findRuleById('M02')?.tc).toBe('TC-MAN-002');
    expect(findRuleById('M03')?.tc).toBe('TC-MAN-003');
    expect(findRuleById('M04')?.tc).toBe('TC-MAN-004');
  });

  it('모든 레코드의 tc, titleKo, messageKo 가 비어 있지 않고 level, evaluatedBy, target 이 규약 값이다', () => {
    expect(RULES.flatMap(nonEmpty)).toEqual([]);
    expect(RULES.filter((rule) => !EVALUATED_BY.includes(rule.evaluatedBy))).toEqual([]);
    expect(RULES.filter((rule) => !TARGETS.includes(rule.target))).toEqual([]);
    expect(RULES.filter((rule) => !['reject', 'warn', 'info'].includes(rule.level))).toEqual([]);
  });

  it('evaluatedBy 가 server 인 규칙은 R07, R08, R10, R11 정확히 4건이다', () => {
    const serverOnly = RULES.filter((rule) => rule.evaluatedBy === 'server').map((rule) => rule.id);

    expect(serverOnly).toEqual(['R07', 'R08', 'R10', 'R11']);
  });

  it('local 지점과 server 지점이 both 를 양쪽에서 실행해 22건을 빠짐없이 덮는다', () => {
    const local = rulesEvaluatedBy('local').map((rule) => rule.id);
    const server = rulesEvaluatedBy('server').map((rule) => rule.id);

    expect(local).toContain('R12');
    expect(server).toContain('R12');
    expect(local).not.toContain('R10');
    expect(new Set([...local, ...server]).size).toBe(22);
  });

  it('모든 target 값이 실제로 쓰인다 (쓰이지 않는 축은 두지 않는다)', () => {
    const used = new Set(RULES.map((rule) => rule.target));

    expect([...TARGETS].filter((target) => !used.has(target))).toEqual([]);
  });

  it('id 로 규칙을 찾고, 없는 id 는 undefined 다', () => {
    expect(findRuleById('R05')?.tc).toBe('TC-CHAIN-001');
    expect(findRuleById('R99')).toBeUndefined();
    expect(isRejectRuleId('M01')).toBe(true);
    expect(isRejectRuleId('R06')).toBe(true);
    expect(isRejectRuleId('R01')).toBe(false);
    expect(isRejectRuleId('W13')).toBe(false);
  });
});

describe('사유 문구', () => {
  it('갈래 문구가 있으면 그것, 없으면 규칙 문구, 모르는 규칙은 빈 문자열이다', () => {
    expect(messageKoOf('M01', 'manifest-required')).toContain('이 org 는 선언이 필요합니다');
    expect(messageKoOf('M01', 'manifest-required')).toContain('선언 문법 v1');
    expect(messageKoOf('M01', 'schema-error')).toBe(findRuleById('M01')?.messageKo);
    expect(messageKoOf('M01', 'unknown-manifest-version')).toContain('"0" 또는 "1"');
    expect(messageKoOf('M01', 'unknown-standard-version')).toContain('표준 버전');
    expect(messageKoOf('M01', 'unknown-codelist')).toContain('codelist');
    expect(messageKoOf('M01', 'manifest-v0-retired')).toContain('선언 문법 v1');
    expect(findRuleById('M01')?.messageKo).toContain('v0 또는 v1');
    expect(messageKoOf('M01', undefined)).toBe(findRuleById('M01')?.messageKo);
    expect(messageKoOf('R99', 'toString')).toBe('');
  });
});
