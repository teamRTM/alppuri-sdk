// SPDX-License-Identifier: AGPL-3.0-only
/**
 * M03 표준 적합 — 선언한 표준 버전의 프로필과 코드 목록으로 `domain` 을 본다(설계 4.4절).
 *
 * 같은 파일을 번들 status 만 바꿔 두 번 돌린다: draft 는 참고(info), published 는 차단(reject).
 * 폐기 값은 두 status 모두 경고(warn)다.
 */
import type { StandardBundle } from '@alppuri/standards';
import { resolveStandardBundle } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';

import { checkStandardFit, suggestCodeListValue } from '../src/checks/standard-fit.js';
import { parseTargetDocuments } from '../src/documents.js';
import type { Finding } from '../src/findings.js';
import { computeVerdict } from '../src/findings.js';
import { parseValidationLog, serializeLog, validationLogViolations } from '../src/log-format.js';
import { collectFindings } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const draft = ((): StandardBundle => {
  const bundle = resolveStandardBundle('0.1');
  if (bundle === undefined) {
    throw new Error('0.1 번들이 없다');
  }
  return bundle;
})();

const withDeprecated = (bundle: StandardBundle): StandardBundle => ({
  ...bundle,
  codelists: bundle.codelists.map((list) =>
    list.id === 'process-type'
      ? {
          ...list,
          values: list.values.map((value) =>
            value.id === 'spot-welding'
              ? { ...value, deprecated: { since: '0.1', replacedBy: 'rolling' } }
              : value,
          ),
        }
      : list,
  ),
});

const BUNDLES = {
  draft: [withDeprecated(draft)],
  published: [{ ...withDeprecated(draft), status: 'published' as const }],
};

const model = (domain: unknown, extra: Record<string, unknown> = {}) => ({
  manifest_version: '1',
  standard: '0.1',
  id: 'pass-fail-judge',
  kind: 'model',
  version: '0.1.0',
  license: 'LicenseRef-demolab-eval',
  description: '판정',
  interface: {
    input: {
      description: '입력',
      fields: [
        { name: 'x', description: 'x', config: { kind: 'con', min: 0, max: 1, interval: 0.1 } },
      ],
    },
    output: {
      description: '출력',
      fields: [
        {
          name: 'pass',
          description: '양불',
          config: { kind: 'cat', codelist: 'judgement-2class' },
        },
      ],
    },
  },
  run: { build: 'Dockerfile', port: 8080 },
  examples: [{ input: 'examples/a.json' }],
  ...(domain === undefined ? {} : { domain }),
  ...extra,
});

const documentsOf = (manifest: unknown) =>
  parseTargetDocuments(memoryFileSource({ 'manifest.yaml': stringify(manifest) })).documents;

const fit = (manifest: unknown, status: 'draft' | 'published' = 'draft') =>
  checkStandardFit(documentsOf(manifest), BUNDLES[status]);

const summary = (findings: readonly Finding[]) =>
  findings.map((finding) => {
    const detail = finding.detail as Extract<Finding['detail'], { kind: 'standard-fit' }>;
    return [detail.reason, finding.pointer, detail.value, detail.suggestion];
  });

const OK_DOMAIN = { product_level: 'L1', process: ['eddy-current-inspection'] };

describe('M03 — 프로필 경로별 판정 표', () => {
  it.each([
    ['통과', OK_DOMAIN, []],
    [
      '목록 밖 값(배열)',
      { ...OK_DOMAIN, process: ['eddy-current-inspection', 'eddy_current'] },
      [['value-not-in-codelist', '/domain/process/1', 'eddy_current', 'eddy-current-inspection']],
    ],
    [
      '목록 밖 값(스칼라)과 대소문자 추천',
      { ...OK_DOMAIN, product_level: 'l2' },
      [['value-not-in-codelist', '/domain/product_level', 'l2', 'L2']],
    ],
    [
      '추천할 값이 없는 목록 밖 값',
      { ...OK_DOMAIN, materials: ['titanium'] },
      [['value-not-in-codelist', '/domain/materials/0', 'titanium', null]],
    ],
    [
      '개수 초과',
      { ...OK_DOMAIN, process: ['rolling', 'casting', 'machining', 'press-forming'] },
      [['count-above-max', '/domain/process', null, null]],
    ],
    [
      '개수 미달(빈 배열)',
      { ...OK_DOMAIN, process: [] },
      [['count-below-min', '/domain/process', null, null]],
    ],
    [
      '필수 누락',
      { process: ['rolling'] },
      [['required-missing', '/domain/product_level', null, null]],
    ],
    [
      'domain 블록 자체가 없음',
      undefined,
      [
        ['required-missing', '/domain/product_level', null, null],
        ['required-missing', '/domain/process', null, null],
      ],
    ],
    [
      '정수 범위',
      { ...OK_DOMAIN, sensors: { channels: 65 } },
      [['integer-out-of-range', '/domain/sensors/channels', null, null]],
    ],
    [
      '정수 자리에 정수가 아님',
      { ...OK_DOMAIN, sensors: { channels: 'eight' } },
      [['wrong-type', '/domain/sensors/channels', null, null]],
    ],
    [
      '코드 목록 자리에 객체',
      { ...OK_DOMAIN, process: { a: 1 } },
      [['wrong-type', '/domain/process', null, null]],
    ],
    [
      '레이블 집합 개수 미달',
      { ...OK_DOMAIN, labels: ['OK'] },
      [['count-below-min', '/domain/labels', null, null]],
    ],
    [
      '레이블 집합 자리에 문자열이 아닌 항목',
      { ...OK_DOMAIN, labels: ['OK', 3] },
      [['wrong-type', '/domain/labels', null, null]],
    ],
    ['예약 자리와 x- 확장은 보지 않는다', { ...OK_DOMAIN, semantic_id: '', 'x-site': 1 }, []],
  ] as const)(
    '%s — draft 는 참고, published 는 차단(발행 전후 대칭)',
    (_name, domain, expected) => {
      const before = fit(model(domain), 'draft');
      const after = fit(model(domain), 'published');

      expect(summary(before)).toEqual(expected);
      expect(summary(after)).toEqual(expected);
      expect(before.map((finding) => finding.level)).toEqual(expected.map(() => 'info'));
      expect(after.map((finding) => finding.level)).toEqual(expected.map(() => 'reject'));
    },
  );

  it('같은 선언이 실린 draft 0.1 에서는 참고, 실린 published 시험 번들 0.0 에서는 차단이다', () => {
    const levels = (standard: string) =>
      checkStandardFit(
        documentsOf(model({ ...OK_DOMAIN, process: ['eddy_current'] }, { standard })),
      ).map((finding) => [finding.level, finding.detail]);

    expect(levels('0.1')).toEqual([
      ['info', expect.objectContaining({ standardVersion: '0.1.0', standardStatus: 'draft' })],
    ]);
    expect(levels('0.0')).toEqual([
      [
        'reject',
        expect.objectContaining({ standardVersion: '0.0.0', standardStatus: 'published' }),
      ],
    ]);
  });

  it('개수 위반 detail 은 하한, 상한, 실제 개수를 싣는다', () => {
    const [finding] = fit(
      model({ ...OK_DOMAIN, process: ['rolling', 'casting', 'machining', 'x'] }),
    );

    expect(finding?.detail).toMatchObject({ codelist: 'process-type', min: 1, max: 3, actual: 4 });
  });
});

describe('M03 — 등급은 번들 status 가 정한다(같은 파일, status 만 다르다)', () => {
  const violating = model({ ...OK_DOMAIN, process: ['eddy_current'] });

  it('draft 는 참고(info)라 verdict 가 pass 다', () => {
    const findings = fit(violating, 'draft');

    expect(findings.map((finding) => [finding.ruleId, finding.level])).toEqual([['M03', 'info']]);
    expect(findings[0]?.detail).toMatchObject({
      standardVersion: '0.1.0',
      standardStatus: 'draft',
    });
    expect(computeVerdict(findings)).toBe('pass');
  });

  it('published 는 차단(reject)이라 verdict 가 reject 다', () => {
    const findings = fit(violating, 'published');

    expect(findings.map((finding) => [finding.ruleId, finding.level])).toEqual([['M03', 'reject']]);
    expect(computeVerdict(findings)).toBe('reject');
  });

  it('published 0.1.0 위에 draft 0.1.1 이 실려도 "0.1" 은 0.1.0 으로 해석돼 차단이 유지된다', () => {
    const published = { ...withDeprecated(draft), status: 'published' as const };
    const findings = checkStandardFit(documentsOf(violating), [
      published,
      { ...draft, version: '0.1.1' },
    ]);

    expect(findings.map((finding) => [finding.ruleId, finding.level])).toEqual([['M03', 'reject']]);
    expect(findings[0]?.detail).toMatchObject({
      standardVersion: '0.1.0',
      standardStatus: 'published',
    });
  });

  it.each(['draft', 'published'] as const)(
    '폐기 값은 %s 에서도 경고(warn)와 대체 값 안내다',
    (status) => {
      const findings = fit(model({ ...OK_DOMAIN, process: ['spot-welding'] }), status);

      expect(summary(findings)).toEqual([
        ['deprecated-value', '/domain/process/0', 'spot-welding', 'rolling'],
      ]);
      expect(findings[0]?.level).toBe('warn');
      expect(computeVerdict(findings)).toBe('pass_with_warnings');
    },
  );
});

describe('M03 — 대상이 아닌 선언', () => {
  it.each([
    ['v0 선언', { manifest_version: '0', id: 'x' }],
    ['모르는 표준 버전(M01 이 받는다)', model(OK_DOMAIN, { standard: '0.8' })],
    ['프로필이 없는 kind', model(OK_DOMAIN, { kind: 'space' })],
    ['문법 위반(M01 이 받는다)', model(OK_DOMAIN, { licence: 'x' })],
  ])('%s 은 M03 을 내지 않는다', (_name, manifest) => {
    expect(fit(manifest)).toEqual([]);
  });

  it('선언한 버전의 번들에 그 kind 프로필이 없으면 M03 을 내지 않는다', () => {
    expect(checkStandardFit(documentsOf(model(OK_DOMAIN)), [{ ...draft, profiles: [] }])).toEqual(
      [],
    );
  });

  it('검사기 실행에 M03 이 등록돼 있고 통과면 pass 한 줄이다', () => {
    const findings = collectFindings({
      files: memoryFileSource({ 'manifest.yaml': stringify(model(OK_DOMAIN)) }),
    });

    expect(findings.filter((f) => f.ruleId === 'M03').map((f) => f.status)).toEqual(['pass']);
  });
});

describe('비슷한 값 추천', () => {
  const ids = ['eddy-current-inspection', 'eddy-current-probe', 'SPCC', 'rolling'];

  it.each([
    ['spcc', 'SPCC'],
    ['Rolling', 'rolling'],
    ['eddy_current inspection', 'eddy-current-inspection'],
    ['eddy_current', undefined],
    ['eddy_current_insp', 'eddy-current-inspection'],
    ['welding', undefined],
    ['', undefined],
  ])('%j → %j', (value, expected) => {
    expect(suggestCodeListValue(value, ids)).toBe(expected);
  });
});

describe('M03 — 로그 왕복과 등급 위조', () => {
  const target = { repoType: 'model' as const, revision: 'r1', files: [] };
  const finding = fit(model({ ...OK_DOMAIN, process: ['eddy_current'] }), 'draft')[0];
  const roundTrip = (detail: Record<string, unknown>) =>
    parseValidationLog(
      JSON.parse(
        JSON.stringify(
          serializeLog({
            target,
            findings: finding === undefined ? [] : [{ ...finding, detail } as Finding],
          }),
        ),
      ),
    ).findings[0];

  it('draft 번들의 M03 은 로그 스키마를 통과하고 왕복해도 info 다', () => {
    const log = serializeLog({ target, findings: finding === undefined ? [] : [finding] });

    expect(validationLogViolations(log)).toEqual([]);
    expect(roundTrip({ ...finding?.detail })?.level).toBe('info');
  });

  it('로그가 status 를 draft 로 적어도 검증기가 모르는 버전이면 reject 로 재구성한다', () => {
    const forged = roundTrip({
      ...finding?.detail,
      standardVersion: '0.1.7',
      standardStatus: 'draft',
    });

    expect(forged?.level).toBe('reject');
    expect(forged?.detail).toMatchObject({ standardStatus: 'published' });
  });

  it('로그가 status 를 published 로 적어도 싣고 있는 draft 버전이면 info 로 재구성한다', () => {
    expect(roundTrip({ ...finding?.detail, standardStatus: 'published' })?.level).toBe('info');
  });
});

describe('M01 — 표준 참조 (모르는 표준 버전, 없는 코드 목록)', () => {
  const m01 = (manifest: unknown) =>
    collectFindings({ files: memoryFileSource({ 'manifest.yaml': stringify(manifest) }) })
      .filter((f) => f.ruleId === 'M01' && f.status === 'fail')
      .map((f) => [f.pointer, f.detail]);

  it('그룹 필드 안의 codelist 참조도 대조하고, 아는 목록은 통과한다', () => {
    const manifest = model(OK_DOMAIN, {
      interface: {
        input: {
          description: '입력',
          fields: [
            {
              name: 'g',
              description: '그룹',
              fields: [
                { name: 'a', description: 'a', config: { kind: 'cat', codelist: 'nope-list' } },
                { name: 'b', description: 'b', config: { kind: 'cat', codelist: 'retrain-mode' } },
              ],
            },
          ],
        },
        output: {
          description: '출력',
          fields: [
            { name: 'p', description: 'p', config: { kind: 'cat', codelist: 'judgement-2class' } },
          ],
        },
      },
    });

    expect(m01(manifest)).toEqual([
      [
        '/interface/input/fields/0/fields/0/config/codelist',
        { kind: 'unknown-codelist', codelist: 'nope-list' },
      ],
    ]);
  });

  it('모르는 표준 버전이면 그 한 건만 싣고 코드 목록은 보지 않는다', () => {
    expect(m01(model(OK_DOMAIN, { standard: '2.0' }))).toEqual([
      ['/standard', { kind: 'unknown-standard-version' }],
    ]);
  });
});
