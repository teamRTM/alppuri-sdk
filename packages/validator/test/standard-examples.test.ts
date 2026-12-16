// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 표준 문서 예제는 문서이자 시험 재료다(설계 manifest-standard-v1 7절). 허브의 표준 문서 화면이
 * 복사 버튼과 함께 보여 주는 예제(`STANDARD_DOCS` 의 examples, 정본 `standard/<버전>/examples/`)가
 * 그 버전의 문법(M01)과 표준 적합(M03)을 **finding 하나 없이** 통과해야 한다 — draft 에서 참고로만
 * 나오는 M03 도 예제에는 없어야 한다(복사한 사람이 처음부터 경고를 받으면 예제가 아니다).
 *
 * 선언이 가리키는 파일(M02)은 이 시험의 축이 아니다: 예제는 선언 파일 한 장이고, 파일 참조는
 * 표본 코퍼스(`manifest-v0.test.ts`)가 repo 트리 모양 그대로 본다.
 */
import { artifactRepoKind, STANDARD_BUNDLES, STANDARD_DOCS } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { collectFindings } from '../src/run.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

const EXAMPLES = STANDARD_DOCS.flatMap((docs) =>
  docs.examples.map((example) => [docs.version, example.kind, example.name, example] as const),
);

/**
 * 가이드 본문의 **완성된** 선언 코드 블록 — `manifest_version` 으로 시작하고 `domain` 까지 담은 yaml
 * fence. 단계별 조각(틀 세 줄 같은)은 일부러 불완전하므로 대상이 아니다.
 */
const GUIDE_MANIFESTS = STANDARD_DOCS.flatMap((docs) =>
  docs.guides.flatMap((guide) =>
    [...guide.markdown.matchAll(/```yaml\n(manifest_version:[\s\S]*?)```/gu)]
      .map((match) => match[1] ?? '')
      .filter((source) => source.includes('\ndomain:'))
      .map((source) => [guide.slug, source] as const),
  ),
);

const kindOf = (source: string): string => /^kind: (\S+)$/mu.exec(source)?.[1] ?? '';

const findingsOf = (kind: string, source: string) => {
  const repoKind = artifactRepoKind(kind);

  if (repoKind === undefined) throw new Error(`repo 종류가 없는 kind ${kind}`);

  return collectFindings({
    files: memoryFileSource({ 'manifest.yaml': source }),
    repo: { kind: repoKind, namespace: 'demolab' },
  });
};

describe('표준 문서 예제 — 복사해 쓰는 선언이 문법과 표준을 그대로 통과한다', () => {
  it('시험할 예제가 실제로 있다 (빈 목록으로 통과하지 않는다)', () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(5);
  });

  it.each(EXAMPLES)('%s %s 예제 %s 는 M01, M03 이 pass 한 줄씩이다', (_v, kind, _name, example) => {
    const findings = findingsOf(kind, example.source);
    const lines = (ruleId: string) =>
      findings.filter((finding) => finding.ruleId === ruleId).map((finding) => finding.status);

    expect(lines('M01')).toEqual(['pass']);
    expect(lines('M03')).toEqual(['pass']);
  });

  it('가이드 본문의 완성 선언도 같은 기준으로 통과한다', () => {
    expect(GUIDE_MANIFESTS.length).toBeGreaterThanOrEqual(1);
    for (const [slug, source] of GUIDE_MANIFESTS) {
      const failed = findingsOf(kindOf(source), source).filter(
        (finding) =>
          (finding.ruleId === 'M01' || finding.ruleId === 'M03') && finding.status !== 'pass',
      );

      expect(failed.map((finding) => [slug, finding.ruleId, finding.pointer])).toEqual([]);
    }
  });

  it('예제의 domain 을 깨면 같은 경로에서 M03 이 난다 (이 시험이 M03 을 실제로 본다)', () => {
    const model = EXAMPLES.find(([, kind]) => kind === 'model')?.[3];
    const broken = (model?.source ?? '').replace(
      'process: [eddy-current-inspection]',
      'process: [eddy_current]',
    );
    const m03 = findingsOf('model', broken).filter((finding) => finding.ruleId === 'M03');

    expect(broken).not.toBe(model?.source);
    expect(m03.map((finding) => [finding.status, finding.pointer])).toEqual([
      ['fail', '/domain/process/0'],
    ]);
  });

  it('예제를 싣는 버전은 모두 검증기가 싣는 표준 버전이다', () => {
    const versions = new Set(STANDARD_BUNDLES.map((bundle) => bundle.version));

    expect(STANDARD_DOCS.every((docs) => versions.has(docs.version))).toBe(true);
  });
});
