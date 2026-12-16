// SPDX-License-Identifier: AGPL-3.0-only
/**
 * fixture 코퍼스 전수 순회.
 *
 * 이 파일이 지키는 계약은 하나다: **`evaluatedBy` 가 `local` 또는 `both` 인 규칙 전부에 대해,
 * 대응 invalid fixture 를 넣으면 그 `ruleId` 의 `status: fail` finding 이 나온다.** 등급은 카탈로그를
 * 따른다 — 강등된 표준 규칙의 fixture 는 지우지 않고 `info` 기대로 남는다(스펙 동결 때 재승격). 규칙이 하나라도
 * 검사기 없이 카탈로그에 남아 있으면 여기서 RED 가 된다 — 규칙 목록을 카탈로그에서 끌어오므로
 * 새 규칙을 추가하고 검사기를 안 붙이는 실수가 통과하지 않는다.
 *
 * 반대 방향도 함께 닫는다: valid fixture 전부에서 reject 등급 fail 이 0건이어야 한다.
 */
import { findRuleById, RULES, rulesEvaluatedBy } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { failingRuleIds } from '../src/findings.js';
import { validationLogViolations } from '../src/log-format.js';
import type { FileSource } from '../src/ports.js';
import {
  collectFindings,
  evaluatedRules,
  RULE_EVALUATORS,
  runValidation,
  serverOnlyRules,
} from '../src/run.js';
import { fakeScanner } from './fakes/fake-scanner.js';
import { memoryFileSource } from './fakes/memory-file-source.js';
import {
  fixtureFileName,
  invalidFixtureEntries,
  readFixtureText,
  validFixturePaths,
} from './fixture-corpus.js';

/** fixture 1건만 담은 검사 대상. 파일 이름은 fixture 이름을 그대로 쓴다. */
const targetOf = (fixturePath: string): FileSource =>
  memoryFileSource({ [fixtureFileName(fixturePath)]: readFixtureText(fixturePath) });

const localRejectRules = rulesEvaluatedBy('local').filter((rule) => rule.level === 'reject');

const invalidEntries = invalidFixtureEntries();
const instanceEntries = invalidEntries.filter((entry) => !entry.isCase);
const caseEntries = invalidEntries.filter((entry) => entry.isCase);

describe('코퍼스 전수 순회 — 위반 fixture', () => {
  it('로컬 판정 reject 규칙 전부에 대응 fixture 가 있다 (카탈로그와 코퍼스 정합)', () => {
    const covered = new Set(instanceEntries.map((entry) => entry.ruleId));
    const uncovered = localRejectRules.filter((rule) => !covered.has(rule.id as never));

    expect(uncovered.map((rule) => rule.id)).toEqual([]);
    expect(localRejectRules.map((rule) => rule.id)).toEqual(['M01', 'M02', 'M03', 'R06', 'R09']);
    expect(instanceEntries.length).toBeGreaterThan(6);
  });

  it.each(instanceEntries.map((entry) => [entry.path, entry.ruleId] as const))(
    '%s 는 %s 의 fail 을 낸다',
    (fixturePath, ruleId) => {
      const findings = collectFindings({ files: targetOf(fixturePath) });
      const failed = findings.filter(
        (finding) => finding.ruleId === ruleId && finding.status === 'fail',
      );

      expect(failed.length, `${fixturePath} → ${ruleId}`).toBeGreaterThan(0);
      // M03 의 등급은 선언한 표준 버전의 status 가 정한다 — 0.1 은 draft 라 참고(info)로 내려온다.
      expect(failed[0]?.level).toBe(ruleId === 'M03' ? 'info' : findRuleById(ruleId)?.level);
    },
  );

  it.each(caseEntries.map((entry) => [entry.path, entry.ruleId] as const))(
    '%s 는 서버 컨텍스트가 필요해 %s 가 server_only 로 남는다',
    (fixturePath, ruleId) => {
      const findings = collectFindings({ files: targetOf(fixturePath) });
      const forRule = findings.filter((finding) => finding.ruleId === ruleId);

      expect(
        forRule.map((finding) => finding.status),
        fixturePath,
      ).toEqual(['server_only']);
    },
  );
});

describe('코퍼스 전수 순회 — 정상 fixture', () => {
  it.each(validFixturePaths().map((path) => [path] as const))(
    '%s 에 reject 등급 fail 이 0건이다',
    (fixturePath) => {
      const findings = collectFindings({ files: targetOf(fixturePath) });

      expect(failingRuleIds(findings, 'reject'), fixturePath).toEqual([]);
    },
  );

  it('정상 fixture 를 한꺼번에 넣어도 reject 등급 fail 이 0건이다', () => {
    const files = memoryFileSource(
      Object.fromEntries(
        validFixturePaths().map((path) => [fixtureFileName(path), readFixtureText(path)]),
      ),
    );

    expect(failingRuleIds(collectFindings({ files }), 'reject')).toEqual([]);
  });

  it('탐색이 실제로 fixture 를 찾아낸다 (빈 목록으로 통과하지 않는다)', () => {
    expect(validFixturePaths().length).toBeGreaterThan(8);
    expect(caseEntries.length).toBe(4);
  });
});

describe('실행 분담과 로그', () => {
  const files = targetOf('valid/model-manifest.full.json');

  it('server 규칙 4건이 server_only 로 남고 rejectCount 에 들어가지 않는다', () => {
    const log = runValidation({ files });
    const serverIds = RULES.filter((rule) => rule.evaluatedBy === 'server').map((rule) => rule.id);

    expect(serverOnlyRules(false).map((rule) => rule.id)).toEqual(serverIds);
    expect(log.summary.serverOnlyCount).toBe(serverIds.length);
    expect(log.summary.rejectCount).toBe(0);
    expect(
      log.findings
        .filter((finding) => finding.status === 'server_only')
        .map((finding) => finding.ruleId),
    ).toEqual([...serverIds].sort());
  });

  it('실행한 규칙마다 pass 나 fail 이 정확히 한 종류로 남는다', () => {
    const findings = collectFindings({ files });
    const byRule = new Map<string, Set<string>>();
    for (const finding of findings) {
      byRule.set(finding.ruleId, (byRule.get(finding.ruleId) ?? new Set()).add(finding.status));
    }
    const conflicting = [...byRule.entries()].filter(([, statuses]) => statuses.size > 1);

    expect(conflicting.map(([ruleId]) => ruleId)).toEqual([]);
    expect(byRule.size).toBe(RULES.length);
  });

  it('ScannerPort 를 주입하면 R10 이 실제로 실행되어 fail 을 낸다', () => {
    const scanner = fakeScanner([
      { path: 'weights/model.pkl', code: 'PICKLE_REDUCE_CALL', severity: 'high' },
    ]);

    const log = runValidation({ files, scanner });
    const r10 = log.findings.filter((finding) => finding.ruleId === 'R10');

    expect(scanner.calls).toHaveLength(1);
    expect(scanner.calls[0]).toEqual(['model-manifest.full.json']);
    expect(r10.map((finding) => finding.status)).toEqual(['fail']);
    expect(r10[0]?.detail).toEqual({
      kind: 'scanner',
      code: 'PICKLE_REDUCE_CALL',
      severity: 'high',
    });
    expect(log.summary.verdict).toBe('reject');
    expect(log.summary.serverOnlyCount).toBe(3);
  });

  it('스캐너가 아무것도 못 찾으면 R10 은 pass 다 (server_only 가 아니다)', () => {
    const scanner = fakeScanner();

    const log = runValidation({ files, scanner });

    expect(
      log.findings.filter((finding) => finding.ruleId === 'R10').map((finding) => finding.status),
    ).toEqual(['pass']);
    expect(evaluatedRules(true).some((rule) => rule.id === 'R10')).toBe(true);
    expect(evaluatedRules(false).some((rule) => rule.id === 'R10')).toBe(false);
  });

  it('R10 검사기는 스캐너 없이 불려도 아무 판정을 만들지 않는다', () => {
    const context = {
      files,
      documents: [],
      malformed: [],
      scanner: undefined,
      rawSkips: [],
      unreadable: [],
      standardBundles: [],
    };

    expect(RULE_EVALUATORS.R10(context)).toEqual([]);
    expect(RULE_EVALUATORS.R07(context)).toEqual([]);
  });

  it('참고(info) 실패만 있으면 verdict 가 pass 다 (강등된 표준 규칙은 거부하지 않는다)', () => {
    const log = runValidation({ files: targetOf('valid/model-manifest.minimal.json') });

    expect(log.summary.rejectCount).toBe(0);
    expect(log.summary.infoCount).toBeGreaterThan(0);
    expect(log.summary.verdict).toBe('pass');
  });

  it('생성된 로그가 결과 로그 스키마를 통과한다', () => {
    const violations = validFixturePaths().flatMap((path) =>
      validationLogViolations(runValidation({ files: targetOf(path), revision: 'abc123' })).map(
        (violation) => `${path}: ${violation}`,
      ),
    );

    expect(violations).toEqual([]);
  });

  it('정본 선언 파일 이름으로 repoType 을 가리고, 아니면 unknown 이다', () => {
    const model = runValidation({
      files: memoryFileSource({
        'manifest.json': readFixtureText('valid/model-manifest.full.json'),
      }),
    });
    const unknown = runValidation({ files });

    expect(model.target.repoType).toBe('model');
    expect(unknown.target.repoType).toBe('unknown');
  });

  it('정본 선언 파일이 두 종류면 종류를 추측하지 않고 unknown 이다', () => {
    const log = runValidation({
      files: memoryFileSource({
        'manifest.json': readFixtureText('valid/model-manifest.full.json'),
        'function.json': readFixtureText('valid/function-declaration.retrain.json'),
        'sub/manifest.json': readFixtureText('valid/model-manifest.minimal.json'),
      }),
    });

    expect(log.target.repoType).toBe('unknown');
  });

  it('파싱 실패한 JSON 은 R01 의 json-parse-error 다 (본문을 담지 않는다)', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'data/record.json': '{ "model_id": ' }),
    });
    const r01 = findings.filter((finding) => finding.ruleId === 'R01');

    expect(r01.map((finding) => finding.detail)).toEqual([{ kind: 'json-parse-error' }]);
    expect(JSON.stringify(findings)).not.toContain('model_id');
  });

  it('루트 선언 파일이 깨지면 R01 이 아니라 M01(차단)이다 — 선언 없음으로 접히지 않는다', () => {
    const log = runValidation({
      files: memoryFileSource({ 'manifest.json': '{ "model_id": ' }),
    });
    const failed = log.findings.filter((finding) => finding.status === 'fail');

    expect(failed.map((finding) => [finding.ruleId, finding.detail.kind])).toEqual([
      ['M01', 'manifest-parse-error'],
    ]);
    expect(log.summary.verdict).toBe('reject');
  });
});
