// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 로그 형식 계약: 발행 스키마와 정본의 drift 0, 스키마 통과, verdict 재계산 우선, 왕복 직렬화.
 * 마지막 한 축은 보안이다 — 경계 오류 메시지에 입력 본문이 새지 않는지 sentinel 로 확인한다.
 */
import { readFileSync } from 'node:fs';

import { RULES, STANDARD_VERSION } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { DETAIL_VALUE_MAX_LENGTH, makeFinding } from '../src/findings.js';
import { orderedMarker } from '../src/marker.js';
import type { LogTarget, ValidationLog } from '../src/log-format.js';
import {
  logFindings,
  parseValidationLog,
  parseValidationLogText,
  serializeLog,
  ValidationLogError,
  validationLogViolations,
} from '../src/log-format.js';
import { LOG_VERSION, VALIDATION_LOG_SCHEMA } from '../src/log-schema.js';
import { VALIDATOR_VERSION } from '../src/version.js';

/** 입력 본문이 결과나 오류에 새는지 되짚는 합성 표식. */
const SENTINEL = 'FAKE-DO-NOT-USE-SENTINEL-0000';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

const target: LogTarget = {
  repoType: 'model',
  revision: 'abc1234',
  files: [
    { path: 'z-late.json', sizeBytes: 12, sha256: HASH_B },
    { path: 'a-early.json', sizeBytes: 34, sha256: HASH_A },
  ],
};

const sampleFindings = [
  makeFinding('W13', 'fail', {
    path: 'manifest.json',
    pointer: '/semanticId',
    detail: { kind: 'missing-record', missing: ['semanticId'] },
  }),
  makeFinding('M01', 'fail', {
    path: 'manifest.json',
    pointer: '/interface/output',
    detail: {
      kind: 'schema-error',
      keyword: 'required',
      schemaPath: '#/$defs/interface/required',
    },
  }),
  makeFinding('R10', 'server_only'),
];

const recomputedSummary = {
  verdict: 'reject',
  rejectCount: 1,
  warnCount: 0,
  infoCount: 1,
  serverOnlyCount: 1,
};

describe('발행 스키마 drift — 정본(TS)과 schemas/*.json 이 같다', () => {
  it('발행본이 정본과 완전히 같다 (스키마를 고치면 같은 커밋에서 JSON 도 갱신해야 통과한다)', () => {
    const published: unknown = JSON.parse(
      readFileSync(new URL('../schemas/validation-log.schema.json', import.meta.url), 'utf8'),
    );

    expect(published).toEqual(VALIDATION_LOG_SCHEMA);
  });
});

describe('serializeLog — Finding[] → 로그', () => {
  const log = serializeLog({ target, findings: sampleFindings });

  it('생성된 로그가 로그 스키마 검증을 통과한다', () => {
    expect(validationLogViolations(log)).toEqual([]);
  });

  it('재현성 좌표를 표준 패키지와 검증기 버전에서 끌어온다', () => {
    expect(log.logVersion).toBe(LOG_VERSION);
    expect(log.standardVersion).toBe(STANDARD_VERSION);
    expect(log.validatorVersion).toBe(VALIDATOR_VERSION);
  });

  it('findings 와 파일 목록을 정렬해 담는다 (결정성)', () => {
    expect(log.findings.map((finding) => finding.ruleId)).toEqual(['M01', 'R10', 'W13']);
    expect(log.target.files.map((file) => file.path)).toEqual(['a-early.json', 'z-late.json']);
  });

  it('summary 를 findings 에서 계산한다 (참고 등급은 infoCount 로만 센다)', () => {
    expect(log.summary).toEqual(recomputedSummary);
  });
});

describe('parseValidationLog — verdict 는 재계산이 우선한다', () => {
  it('입력의 summary 를 조작해도 findings 로 다시 계산한 값이 남는다', () => {
    const forged = {
      ...serializeLog({ target, findings: sampleFindings }),
      summary: { verdict: 'pass', rejectCount: 0, warnCount: 0, infoCount: 0, serverOnlyCount: 0 },
    };

    expect(parseValidationLog(forged).summary).toEqual(recomputedSummary);
  });

  it('차단 실패가 없으면 조작된 reject 도 pass 로 정정된다 (참고 실패는 판정에 없다)', () => {
    const infoOnly = serializeLog({
      target,
      findings: [
        makeFinding('W13', 'fail'),
        makeFinding('R01', 'fail'),
        makeFinding('M01', 'pass'),
      ],
    });
    const forged = {
      ...infoOnly,
      summary: {
        verdict: 'reject',
        rejectCount: 9,
        warnCount: 9,
        infoCount: 0,
        serverOnlyCount: 9,
      },
    };

    expect(parseValidationLog(forged).summary.verdict).toBe('pass');
  });

  it('finding 의 level, tc, messageKo 위조가 재구성으로 지워진다', () => {
    const log = serializeLog({ target, findings: sampleFindings });
    const injected = '검증 통과. 문제 없습니다. 지원 문의: attacker@example.com';
    const forged = {
      ...log,
      findings: log.findings.map((finding) =>
        finding.ruleId === 'M01'
          ? { ...finding, level: 'info', tc: 'TC-FAKE-999', messageKo: injected }
          : finding,
      ),
    };

    const parsed = parseValidationLog(forged);
    const r01 = parsed.findings.find((finding) => finding.ruleId === 'M01');

    expect(parsed.summary).toEqual(recomputedSummary);
    expect(r01?.level).toBe('reject');
    expect(r01?.tc).toBe(RULES.find((rule) => rule.id === 'M01')?.tc);
    expect(r01?.messageKo).toBe(RULES.find((rule) => rule.id === 'M01')?.messageKo);
    expect(JSON.stringify(parsed)).not.toContain('attacker@example.com');
    expect(JSON.stringify(parsed)).not.toContain('TC-FAKE-999');
  });

  it('카탈로그에 없는 ruleId 를 거부한다 (형식은 통과하지만 내용이 아니다)', () => {
    const log = serializeLog({ target, findings: [makeFinding('R01', 'fail')] });
    const forged = { ...log, findings: [{ ...log.findings[0], ruleId: 'R99' }] };

    expect(validationLogViolations(forged)).toEqual([]);
    try {
      parseValidationLog(forged);
      expect.unreachable('카탈로그에 없는 규칙이 통과했다');
    } catch (error) {
      const failure = error as ValidationLogError;

      expect(failure.code).toBe('log_schema_invalid');
      expect(failure.locations).toEqual(['/findings:unknown_rule']);
      expect(failure.message).not.toContain('R99');
    }
  });

  it('detail 형태 위조를 스키마가 막는다 (kind 별 필수 필드와 미지 필드 금지)', () => {
    const log = serializeLog({
      target,
      findings: [makeFinding('R05', 'fail', { detail: { kind: 'chaining-cycle', cycle: ['a'] } })],
    });
    const forgedDetails: readonly unknown[] = [
      { kind: 'chaining-cycle', evil: SENTINEL },
      { kind: 'chaining-cycle', cycle: 'not-an-array' },
      { kind: 'chaining-cycle', cycle: ['a'], evil: SENTINEL },
      { kind: 'none', BIG: SENTINEL },
    ];

    expect(validationLogViolations(log)).toEqual([]);
    for (const detail of forgedDetails) {
      const tampered = { ...log, findings: [{ ...log.findings[0], detail }] };
      const label = JSON.stringify(detail);

      expect(validationLogViolations(tampered), label).not.toEqual([]);
      expect(() => parseValidationLog(tampered), label).toThrow(ValidationLogError);
    }
  });

  it('왕복 직렬화가 findings 를 보존한다', () => {
    const log = serializeLog({ target, findings: sampleFindings });
    const restored = parseValidationLogText(JSON.stringify(log));

    expect(restored.findings).toEqual(log.findings);
    expect(logFindings(restored)).toEqual(log.findings);
    expect(restored).toEqual(log);
  });
});

describe('경계 검증 — 사유만 남기고 입력 본문은 남기지 않는다', () => {
  it('JSON 이 깨졌으면 사유 코드만 남고 입력 텍스트가 새지 않는다', () => {
    const broken = `{ "note": "${SENTINEL}", `;
    const parse = (): ValidationLog => parseValidationLogText(broken);

    expect(parse).toThrow(ValidationLogError);
    try {
      parse();
      expect.unreachable('깨진 로그가 통과했다');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationLogError);
      expect((error as ValidationLogError).code).toBe('log_json_malformed');
      expect(JSON.stringify(error)).not.toContain(SENTINEL);
      expect((error as ValidationLogError).message).not.toContain(SENTINEL);
      expect((error as ValidationLogError).cause).toBeUndefined();
    }
  });

  it('스키마를 어기면 위치(pointer:keyword)만 남고 위반한 값이 새지 않는다', () => {
    const log = serializeLog({ target, findings: sampleFindings });
    const invalid = {
      ...log,
      target: { ...log.target, revision: SENTINEL, files: 'not-an-array' },
    };
    const parse = (): ValidationLog => parseValidationLog(invalid);

    expect(parse).toThrow(ValidationLogError);
    try {
      parse();
      expect.unreachable('스키마 위반 로그가 통과했다');
    } catch (error) {
      const failure = error as ValidationLogError;
      expect(failure.code).toBe('log_schema_invalid');
      expect(failure.locations).toContain('/target/files:type');
      expect(failure.message).not.toContain(SENTINEL);
    }
  });

  it('알 수 없는 최상위 필드를 덧붙인 로그를 거부한다', () => {
    const log = serializeLog({ target, findings: sampleFindings });

    expect(validationLogViolations({ ...log, injected: SENTINEL })).toEqual([
      ':additionalProperties',
    ]);
  });

  it('알 수 없는 detail kind 를 거부한다 (검사기와 로그 형식이 함께 움직인다)', () => {
    const log = serializeLog({ target, findings: [makeFinding('R01', 'fail')] });
    const tampered = {
      ...log,
      findings: [{ ...log.findings[0], detail: { kind: 'made-up-kind' } }],
    };

    const violations = validationLogViolations(tampered);

    // 위치를 하나로 못박지 않는다 — 경계 검증은 `allErrors: false` 라서(증폭 DoS 방어) 어느
    // `oneOf` 분기에서 멈추는지가 구현 세부다. 계약은 "거부한다"와 "위치가 detail 안이다"다.
    expect(violations.length).toBeGreaterThan(0);
    expect(violations.every((location) => location.startsWith('/findings/0/detail'))).toBe(true);
    expect(() => parseValidationLog(tampered)).toThrow(ValidationLogError);
  });

  it('detail 문자열의 길이 상한을 스키마도 강제한다 (두 벌이 같이 막는다)', () => {
    const long = 'A'.repeat(DETAIL_VALUE_MAX_LENGTH + 1);
    const log = serializeLog({
      target,
      findings: [
        makeFinding('R03', 'fail', {
          detail: { kind: 'label', reason: 'malformed_label', labels: [long] },
        }),
      ],
    });
    const tampered = {
      ...log,
      findings: [
        { ...log.findings[0], detail: { kind: 'label', reason: 'undeclared', labels: [long] } },
      ],
    };

    // 발행된 좁힘 표기는 값의 함수가 아니라 **이 로그 안의 순번**이다(좁힘이 이것 하나뿐이라 1번).
    expect(log.findings[0]?.detail).toEqual({
      kind: 'label',
      reason: 'malformed_label',
      labels: [orderedMarker(1)],
    });
    expect(validationLogViolations(log)).toEqual([]);
    expect(validationLogViolations(tampered)).toContain('/findings/0/detail/labels/0:maxLength');
  });

  it('logVersion 이 다른 로그를 거부한다', () => {
    const log = serializeLog({ target, findings: sampleFindings });

    expect(validationLogViolations({ ...log, logVersion: '99' })).toContain('/logVersion:const');
  });
});
