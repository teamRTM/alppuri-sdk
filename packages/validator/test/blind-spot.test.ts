// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 사각지대가 `pass` 로 포장되지 않는다 — 판정 축의 불변식.
 *
 * `run.ts` 가 스스로 적은 계약이 "사각지대는 pass 가 아니다"인데, 그 계약은 **원문 스캔
 * 규칙(R06, R09)에만** 배선되어 있었다. 그래서 세 갈래가 열려 있었다.
 *
 * 1. 정본 선언(`manifest.json`)을 **한 번도 파싱하지 못한** 대상이 `verdict: pass` 를 받는다.
 *    읽기 실패를 예외에서 값으로 바꾼 것은 옳지만(파일 하나로 런 전체를 죽이지 않는다),
 *    그 값을 판정에 잇지 않으면 "죽지 않게 고치기"가 "실패를 pass 로 바꾸기"가 된다.
 * 2. 100바이트 미만 파일은 NUL **1개**로 `binary` 스킵이 된다(비율 문턱에 절대 하한이 없다).
 *    20자 AWS 키와 14자 주민등록번호는 그 안에 여유롭게 들어가므로, 시크릿을 잔파일로
 *    쪼개면 전량 회피된다.
 * 3. 파일 **이름**은 스캔 축이 아니었다. 한국 제조 현장에서 파일명에 주민등록번호를 넣는 것은
 *    오타가 아니라 흔한 관행이다.
 */
import { describe, expect, it } from 'vitest';

import type { Finding } from '../src/findings.js';
import { runValidation } from '../src/run.js';
import { collectFindings } from '../src/run.js';

import { loadFixture } from './fixture-corpus.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const NUL = String.fromCharCode(0);

const statusOf = (findings: readonly Finding[], ruleId: string): readonly string[] =>
  findings.filter((finding) => finding.ruleId === ruleId).map((finding) => finding.status);

const manifestText = (): string => JSON.stringify(loadFixture('valid/model-manifest.full.json'));

describe('사각지대는 pass 가 아니다 — 선언을 읽지 못한 대상', () => {
  /**
   * 읽지 못한 선언은 **거부가 아니라 사각지대**다(읽어 봤더니 깨진 것과 다르다). 거부로 올리면
   * 읽지 못한 파일 하나가 대상 전체를 영구히 막는다 — 서버 게이트에서는 그 repo 의 모든 다음
   * 커밋이 막히고 파일을 지우는 것도 커밋이라 회복 경로가 없다. 대신 **어느 규칙도 `pass` 를
   * 주장하지 못하게** 해서 "검사했고 깨끗하다" 는 주장은 막는다.
   */
  it.each([
    ['읽기 상한 초과', memoryFileSource({ 'manifest.json': manifestText() }, { maxReadBytes: 16 })],
    [
      '읽기 실패',
      memoryFileSource({ 'manifest.json': manifestText() }, { readFailures: ['manifest.json'] }),
    ],
  ])('%s 인 선언은 문서 의존 규칙이 pass 도 fail 도 주장하지 않는다', (_label, files) => {
    const findings = collectFindings({ files });

    // R01(스키마)과 R12(라이선스)는 선언 문서를 읽어야 판정할 수 있다.
    for (const ruleId of ['R01', 'R02', 'R03', 'R04', 'R05', 'R12']) {
      expect(statusOf(findings, ruleId), ruleId).not.toContain('pass');
      expect(statusOf(findings, ruleId), ruleId).not.toContain('fail');
      expect(statusOf(findings, ruleId), ruleId).toContain('server_only');
    }
  });

  it('읽을 수 있는 정상 선언만 있으면 여전히 pass 다 (승격이 과하지 않다)', () => {
    const log = runValidation({ files: memoryFileSource({ 'manifest.json': manifestText() }) });
    expect(log.summary.verdict).toBe('pass');
  });
});

describe('사각지대는 pass 가 아니다 — NUL 1개 검사 회피', () => {
  it('NUL 1개를 붙인 소형 파일에서도 시크릿이 검출된다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'note.txt': `${NUL}AKIAIOSFODNN7EXAMPLE\n` }),
    });
    expect(statusOf(findings, 'R06')).toContain('fail');
  });

  it('NUL 1개를 붙인 소형 파일에서도 주민등록번호가 검출된다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'note.txt': `${NUL}900101-1234568\n` }),
    });
    expect(statusOf(findings, 'R09')).toContain('fail');
  });

  it('NUL 이 촘촘한 진짜 바이너리는 여전히 스캔 대상이 아니다', () => {
    const binary = Array.from({ length: 400 }, (_unused, index) =>
      index % 3 === 0 ? NUL : 'x',
    ).join('');
    const log = runValidation({ files: memoryFileSource({ 'weights.bin': binary }) });
    expect(log.target.files[0]?.scanSkipped).toBe('binary');
  });
});

describe('파일 이름도 스캔 축이다', () => {
  it('파일명에 담긴 주민등록번호가 R09 로 검출된다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ '검사결과_900101-1234568.txt': '판정 완료\n' }),
    });
    expect(statusOf(findings, 'R09')).toContain('fail');
  });

  it('파일명에 담긴 AWS 액세스 키가 R06 으로 검출된다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'AKIAIOSFODNN7EXAMPLE.md': '# 메모\n' }),
    });
    expect(statusOf(findings, 'R06')).toContain('fail');
  });

  it('평범한 파일명은 오탐을 내지 않는다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'docs/모델_설명서_v2.md': '# 설명\n' }),
    });
    expect(statusOf(findings, 'R06')).not.toContain('fail');
    expect(statusOf(findings, 'R09')).not.toContain('fail');
  });
});
