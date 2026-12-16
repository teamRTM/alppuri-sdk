// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `Finding` 계약 3축: 문구 출처(카탈로그), 결정적 정렬, 파생 verdict.
 */
import { findRuleById, RULES } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import {
  compareFindings,
  computeVerdict,
  dedupeFindings,
  DETAIL_KINDS_COMPLETE,
  failingRuleIds,
  FINDING_DETAIL_KINDS,
  makeFinding,
  sortFindings,
  summarize,
  UnknownRuleError,
} from '../src/findings.js';

describe('makeFinding — 문구는 규칙 카탈로그에서만 온다', () => {
  it('22개 규칙 전부에서 tc, level, messageKo 를 카탈로그와 동일하게 채운다', () => {
    const mismatches = RULES.filter((rule) => {
      const finding = makeFinding(rule.id, 'fail');
      return (
        finding.tc !== rule.tc ||
        finding.level !== rule.level ||
        finding.messageKo !== rule.messageKo
      );
    }).map((rule) => rule.id);

    expect(mismatches).toEqual([]);
    expect(RULES.length).toBe(22);
  });

  it('path, pointer, detail 기본값은 "대상 전체 / 사유 없음" 이다', () => {
    const finding = makeFinding('R01', 'pass');

    expect(finding).toMatchObject({ path: '', pointer: '', detail: { kind: 'none' } });
  });

  it('카탈로그에 없는 규칙 id 는 사유 코드가 붙은 예외로 거부된다', () => {
    // @ts-expect-error 런타임 경계 방어를 확인한다 — 타입은 이미 막고 있다.
    const build = (): unknown => makeFinding('R99', 'fail');

    expect(build).toThrow(UnknownRuleError);
    expect(build).toThrow('unknown_rule: R99');
  });

  it('detail kind 목록이 union 을 전수 덮는다 (컴파일 시점 단언의 런타임 증거)', () => {
    expect(DETAIL_KINDS_COMPLETE).toBe(true);
    expect(new Set(FINDING_DETAIL_KINDS).size).toBe(FINDING_DETAIL_KINDS.length);
  });
});

describe('정렬 — (ruleId, path, pointer) 순서로 완전히 닫힌다', () => {
  const unsorted = [
    makeFinding('R05', 'fail', { path: 'b.json', pointer: '/models/1' }),
    makeFinding('R01', 'fail', { path: 'b.json', pointer: '/x' }),
    makeFinding('R01', 'fail', { path: 'a.json', pointer: '/z' }),
    makeFinding('R01', 'fail', { path: 'a.json', pointer: '/a' }),
  ];

  it('ruleId 다음 path, 그다음 pointer 순으로 정렬한다', () => {
    expect(
      sortFindings(unsorted).map(
        (finding) => `${finding.ruleId} ${finding.path} ${finding.pointer}`,
      ),
    ).toEqual(['R01 a.json /a', 'R01 a.json /z', 'R01 b.json /x', 'R05 b.json /models/1']);
  });

  it('입력 배열을 변이하지 않는다', () => {
    const snapshot = unsorted.map((finding) => finding.ruleId);
    sortFindings(unsorted);

    expect(unsorted.map((finding) => finding.ruleId)).toEqual(snapshot);
  });

  it('앞 세 키가 같아도 detail 로 순서가 갈린다 (Map 순회 누출 방지)', () => {
    const left = makeFinding('R05', 'fail', {
      path: 'm.json',
      pointer: '',
      detail: { kind: 'chaining-cycle', cycle: ['a'] },
    });
    const right = makeFinding('R05', 'fail', {
      path: 'm.json',
      pointer: '',
      detail: { kind: 'chaining-cycle', cycle: ['b'] },
    });

    expect(compareFindings(left, right)).toBe(-1);
    expect(compareFindings(right, left)).toBe(1);
    expect(compareFindings(left, left)).toBe(0);
  });

  it('status 가 갈리면 그것으로 순서가 정해진다', () => {
    const failed = makeFinding('R10', 'fail');
    const serverOnly = makeFinding('R10', 'server_only');

    expect(compareFindings(failed, serverOnly)).toBe(-1);
  });

  it('완전히 같은 finding 은 1건으로 줄어든다', () => {
    const duplicated = [
      makeFinding('R06', 'fail', {
        path: 'a.json',
        pointer: '/purpose',
        detail: { kind: 'pattern-match', patternId: 'p', occurrences: 1 },
      }),
      makeFinding('R06', 'fail', {
        path: 'a.json',
        pointer: '/purpose',
        detail: { kind: 'pattern-match', patternId: 'p', occurrences: 1 },
      }),
      makeFinding('R06', 'fail', {
        path: 'a.json',
        pointer: '/purpose',
        detail: { kind: 'pattern-match', patternId: 'q', occurrences: 1 },
      }),
    ];

    expect(dedupeFindings(duplicated)).toHaveLength(2);
  });
});

describe('verdict 와 summary — findings 에서 계산되는 파생값', () => {
  /** 카탈로그에는 지금 warn 등급이 없다 — 경고 갈래는 등급만 바꾼 finding 으로 본다. */
  const warnFailure = { ...makeFinding('W13', 'fail'), level: 'warn' as const };

  it('차단 실패가 있으면 reject 다', () => {
    expect(computeVerdict([makeFinding('M01', 'fail'), warnFailure])).toBe('reject');
    expect(computeVerdict([makeFinding('R06', 'fail')])).toBe('reject');
  });

  it('warn 실패만 있으면 pass_with_warnings 다', () => {
    expect(computeVerdict([makeFinding('M01', 'pass'), warnFailure])).toBe('pass_with_warnings');
  });

  it('참고(info) 실패는 verdict 에 반영되지 않는다 — 강등된 표준 규칙은 거부하지 않는다', () => {
    expect(
      computeVerdict([
        makeFinding('R01', 'fail'),
        makeFinding('R05', 'fail'),
        makeFinding('W13', 'fail'),
      ]),
    ).toBe('pass');
  });

  it('실패가 없으면 pass 다 — server_only 는 실패가 아니다', () => {
    expect(computeVerdict([makeFinding('M01', 'pass'), makeFinding('R10', 'server_only')])).toBe(
      'pass',
    );
  });

  it('server_only 는 rejectCount 에 들어가지 않고 info 실패는 infoCount 로 센다', () => {
    const summary = summarize([
      makeFinding('M01', 'fail'),
      makeFinding('R01', 'fail'),
      makeFinding('R07', 'server_only'),
      makeFinding('R10', 'server_only'),
      warnFailure,
      makeFinding('W14', 'pass'),
    ]);

    expect(summary).toEqual({
      verdict: 'reject',
      rejectCount: 1,
      warnCount: 1,
      infoCount: 1,
      serverOnlyCount: 2,
    });
  });

  it('failingRuleIds 는 등급별로 중복 없이 정렬된 id 를 낸다', () => {
    const findings = [
      makeFinding('R06', 'fail', { path: 'b.json' }),
      makeFinding('M01', 'fail', { path: 'a.json' }),
      makeFinding('M01', 'fail', { path: 'c.json' }),
      makeFinding('R12', 'fail'),
      makeFinding('W13', 'fail'),
    ];

    expect(failingRuleIds(findings, 'reject')).toEqual(['M01', 'R06']);
    expect(failingRuleIds(findings, 'info')).toEqual(['R12', 'W13']);
    expect(failingRuleIds(findings, 'warn')).toEqual([]);
  });

  it('messageKo 를 카탈로그 밖에서 만들 수 없다 — R10 사유가 카탈로그와 글자까지 같다', () => {
    expect(makeFinding('R10', 'fail').messageKo).toBe(findRuleById('R10')?.messageKo);
  });
});
