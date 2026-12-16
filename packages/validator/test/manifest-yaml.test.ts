// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';

import {
  MANIFEST_V0_MAX_BYTES,
  parseDeclarationText,
  parseManifestYaml,
} from '../src/manifest-yaml.js';
import { collectFindings } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

/**
 * `manifest.yaml` 파싱은 인증 사용자가 원격에서 올리는 본문을 API event loop 안에서 동기로 돈다.
 * 부정형 명제
 * - 중복 키는 여전히 오류다(뒤 값이 조용히 이기면 JSON 형태와 판정이 갈라진다).
 * - 전용 바이트 상한을 넘으면 통과로 접지 않고 M01 로 거부된다.
 * - 중복 키 검사는 키 수에 선형이다(라이브러리의 `uniqueKeys` 는 키마다 앞의 모든 키와 비교한다).
 */

const mapWithKeys = (count: number): string =>
  Array.from({ length: count }, (_, index) => `k${index}: ${index}`).join('\n');

describe('parseManifestYaml', () => {
  it.each([
    ['최상위', 'a: 1\na: 2'],
    ['중첩 map', 'a:\n  b: 1\n  b: 2'],
    ['flow map', 'a: { b: 1, b: 2 }'],
    ['목록 안의 map', 'a:\n  - { b: 1, b: 2 }'],
    ['따옴표만 다른 같은 키', 'a: 1\n"a": 2'],
  ])('중복 키(%s)는 malformed 다', (_case, text) => {
    expect(parseManifestYaml(text)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('다른 map 의 같은 이름과 값이 다른 타입의 키는 중복이 아니다', () => {
    expect(parseManifestYaml('a: { x: 1 }\nb: { x: 2 }\n1: one\n"1": text')).toEqual({
      ok: true,
      value: { a: { x: 1 }, b: { x: 2 }, 1: 'text' },
    });
  });

  it.each([
    ['alias', 'a: &x [1]\nb: *x'],
    ['여러 문서', 'a: 1\n---\nb: 2'],
    ['깨진 YAML', 'a: [1'],
    ['복합 키', '? [a, b]\n: 1'],
  ])('%s 는 malformed 다', (_case, text) => {
    expect(parseManifestYaml(text).ok).toBe(false);
  });

  it('전용 바이트 상한을 넘으면 파싱하지 않고 too-large 다 (UTF-8 바이트로 잰다)', () => {
    // 한글 한 글자는 3바이트다 — 글자 수가 상한 아래여도 바이트가 넘으면 거부한다.
    const multibyte = `a: "${'가'.repeat(Math.ceil(MANIFEST_V0_MAX_BYTES / 3))}"`;
    const fits = `a: "${'x'.repeat(MANIFEST_V0_MAX_BYTES - 8)}"`;

    expect(multibyte.length).toBeLessThan(MANIFEST_V0_MAX_BYTES);
    expect(parseManifestYaml(multibyte)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseManifestYaml(`${fits}xxxxxxxx`)).toEqual({ ok: false, reason: 'too-large' });
    expect(parseManifestYaml(fits).ok).toBe(true);
  });

  // 루트 manifest.json 도 같은 상수다 — 전용 상한이 없으면 읽기 상한(8MiB)까지 파싱하고 검증한다.
  it.each([
    ['manifest.yaml', `manifest_version: "0"\nextra: "${'x'.repeat(MANIFEST_V0_MAX_BYTES)}"\n`],
    ['manifest.json', `{"manifest_version":"0","extra":"${'x'.repeat(MANIFEST_V0_MAX_BYTES)}"}`],
  ])('상한을 넘는 %s 는 파싱하지 않고 통과로 접지 않고 M01 로 거부된다', (path, oversized) => {
    const findings = collectFindings({ files: memoryFileSource({ [path]: oversized }) });

    expect(parseDeclarationText(path, oversized)).toEqual({ ok: false });
    expect(
      findings.filter((finding) => finding.ruleId === 'M01' && finding.status === 'fail'),
    ).toEqual([expect.objectContaining({ path, detail: { kind: 'manifest-parse-error' } })]);
  });

  it('키 수를 4배로 늘려도 시간은 선형으로 는다 (중복 키 검사가 이차가 아니다)', () => {
    const small = mapWithKeys(2_000);
    const large = mapWithKeys(8_000);

    expect(large.length).toBeLessThan(MANIFEST_V0_MAX_BYTES);

    const timeOf = (text: string): number => {
      const started = performance.now();
      const parsed = parseManifestYaml(text);

      expect(parsed.ok).toBe(true);

      return performance.now() - started;
    };
    const measure = () => {
      const base = Math.min(timeOf(small), timeOf(small));
      const grown = timeOf(large);

      return { grown, ratio: grown / base };
    };
    // 선형 ≈ 4, 이차 ≈ 16. 바닥(80ms) 아래면 비율을 묻지 않는다. 잡음은 재현되지 않고 이차 비용은
    // 재현된다 — 임계를 넘을 때만 최대 3회 재측정한다.
    const withinBudget = (sample: { grown: number; ratio: number }): boolean =>
      sample.grown < 80 || sample.ratio < 8;
    const verdict = [measure, measure, measure].reduce<boolean>(
      (passed, next) => passed || withinBudget(next()),
      false,
    );

    expect(verdict).toBe(true);
  }, 60_000);
});

describe('parseDeclarationText', () => {
  it('manifest.yaml 만 YAML 로, 나머지는 JSON 으로 읽는다', () => {
    expect(parseDeclarationText('manifest.yaml', 'a: 1')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseDeclarationText('manifest.json', '{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(parseDeclarationText('manifest.json', 'a: 1')).toEqual({ ok: false });
    expect(parseDeclarationText('manifest.yaml', 'a: 1\na: 2')).toEqual({ ok: false });
  });

  it('선언 상한은 루트 선언 파일에만 건다 (다른 .json 은 읽기 상한이 묶는다)', () => {
    const large = `{"a":"${'x'.repeat(MANIFEST_V0_MAX_BYTES)}"}`;

    expect(parseDeclarationText('model/manifest.json', large).ok).toBe(true);
    expect(parseDeclarationText('manifest.json', large).ok).toBe(false);
  });
});
