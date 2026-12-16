// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  publishedRecordProblems,
  readFrozenSnapshot,
  readStandardEntries,
} from '../scripts/standard-sources.js';
import type { StandardBundle } from '../src/standard-bundle.js';
import { resolveStandardBundle } from '../src/standard-bundle.js';
import {
  frozenSnapshotOf,
  frozenViolations,
  publishedRecordViolations,
} from '../src/standard-frozen.js';
import { publishedVersionsOf } from '../src/standard-publish.js';

/** 프로필 필드의 설명 칸 셋(필수). */
const FIELD_DOC = { description: '뜻', why: '왜', example: '1' } as const;

type Field = StandardBundle['profiles'][number]['fields'][number];

const published = (): StandardBundle => {
  const bundle = resolveStandardBundle('0.1');
  if (bundle === undefined) {
    throw new Error('0.1 번들이 없다');
  }
  return { ...bundle, status: 'published' };
};

const mapList = (
  bundle: StandardBundle,
  listId: string,
  change: (
    values: StandardBundle['codelists'][number]['values'],
  ) => StandardBundle['codelists'][number]['values'],
): StandardBundle => ({
  ...bundle,
  codelists: bundle.codelists.map((list) =>
    list.id === listId ? { ...list, values: change(list.values) } : list,
  ),
});

describe('발행 값 보호 — 동결 스냅샷 대조', () => {
  const bundle = published();
  const snapshot = frozenSnapshotOf(bundle);

  it('스냅샷과 같은 번들은 위반 0 이다', () => {
    expect(frozenViolations(snapshot, bundle)).toEqual([]);
  });

  it('값 id 를 지우면 실패한다', () => {
    const removed = mapList(bundle, 'process-type', (values) =>
      values.filter((value) => value.id !== 'rolling'),
    );

    expect(frozenViolations(snapshot, removed)).toEqual(['process-type/rolling: 값 삭제']);
  });

  it('뜻(name)을 바꾸면 실패한다', () => {
    const renamed = mapList(bundle, 'process-type', (values) =>
      values.map((value) => (value.id === 'rolling' ? { ...value, name: '냉간 압연' } : value)),
    );

    expect(frozenViolations(snapshot, renamed)).toEqual(['process-type/rolling: 이름 변경']);
  });

  it('코드 목록을 통째로 지우거나 버전을 바꾸면 실패한다', () => {
    const dropped = {
      ...bundle,
      codelists: bundle.codelists.filter((list) => list.id !== 'retrain-mode'),
    };

    expect(frozenViolations(snapshot, dropped)).toEqual(['retrain-mode: 코드 목록 삭제']);
    expect(frozenViolations(snapshot, { ...bundle, version: '0.1.1' })).toEqual([
      'version: 0.1.0 → 0.1.1',
    ]);
  });

  it('deprecated 추가, 설명 수정, 새 값 추가는 통과한다', () => {
    const evolved = mapList(bundle, 'process-type', (values) => [
      ...values.map((value) =>
        value.id === 'spot-welding'
          ? {
              ...value,
              description: '설명 수정',
              deprecated: { since: '0.1', replacedBy: 'rolling' },
            }
          : value,
      ),
      { id: 'forging', name: '단조', description: '단조', since: '0.1' },
    ]);

    expect(frozenViolations(snapshot, evolved)).toEqual([]);
  });
});

const mapField = (
  bundle: StandardBundle,
  path: string,
  change: (
    field: StandardBundle['profiles'][number]['fields'][number],
  ) => StandardBundle['profiles'][number]['fields'][number] | undefined,
): StandardBundle => ({
  ...bundle,
  profiles: bundle.profiles.map((profile) =>
    profile.kind === 'model'
      ? {
          ...profile,
          fields: profile.fields.flatMap((field) => {
            if (field.path !== path) {
              return [field];
            }
            const next = change(field);
            return next === undefined ? [] : [next];
          }),
        }
      : profile,
  ),
});

describe('발행 값 보호 — 개수 제약', () => {
  const bundle = published();
  const snapshot = frozenSnapshotOf(bundle);
  const addField = (field: StandardBundle['profiles'][number]['fields'][number]) => ({
    ...bundle,
    profiles: bundle.profiles.map((profile) =>
      profile.kind === 'model' ? { ...profile, fields: [...profile.fields, field] } : profile,
    ),
  });

  it('스냅샷이 kind 별 필드의 제약을 담는다', () => {
    expect(snapshot.profiles?.model?.['domain.process']).toEqual({
      type: 'codelist',
      required: true,
      codelist: 'process-type',
      min: 1,
      max: 3,
    });
  });

  it.each([
    ['max 를 낮춤', (f: Field) => ({ ...f, max: 2 }), 'model/domain.process: 개수 상한 강화'],
    ['min 을 높임', (f: Field) => ({ ...f, min: 2 }), 'model/domain.process: 개수 하한 강화'],
    [
      '코드 목록을 바꿈',
      (f: Field) => ({ ...f, codelist: 'sensor-type' }),
      'model/domain.process: 종류 변경',
    ],
    ['필드를 지움', () => undefined, 'model/domain.process: 필드 삭제'],
  ] as const)('%s 는 실패한다', (_name, change, problem) => {
    expect(frozenViolations(snapshot, mapField(bundle, 'domain.process', change))).toEqual([
      problem,
    ]);
  });

  it('선택 필드를 필수로 바꾸거나, 상한 없던 자리에 상한을 두거나, 새 필수 필드를 더하면 실패한다', () => {
    const path = 'domain.semantic_id';

    expect(
      frozenViolations(
        snapshot,
        mapField(bundle, path, (f) => ({ ...f, required: true })),
      ),
    ).toEqual([`model/${path}: 필수로 강화`]);
    expect(
      frozenViolations(
        snapshot,
        mapField(bundle, path, (f) => ({ ...f, max: 9 })),
      ),
    ).toEqual([`model/${path}: 개수 상한 강화`]);
    expect(
      frozenViolations(
        snapshot,
        addField({ path: 'domain.extra', type: 'integer', required: true, ...FIELD_DOC }),
      ),
    ).toEqual(['model/domain.extra: 새 필수 필드']);
  });

  it('상한을 올리거나 하한을 내리거나 새 선택 필드를 더하는 완화는 통과한다', () => {
    const relaxed = mapField(bundle, 'domain.process', (f) => ({ ...f, min: 0, max: 9 }));

    expect(frozenViolations(snapshot, relaxed)).toEqual([]);
    expect(
      frozenViolations(
        snapshot,
        addField({ path: 'domain.extra', type: 'integer', required: false, ...FIELD_DOC }),
      ),
    ).toEqual([]);
  });

  it('kind 프로필을 통째로 지우면 실패한다', () => {
    const dropped = {
      ...bundle,
      profiles: bundle.profiles.filter((profile) => profile.kind !== 'model'),
    };

    expect(frozenViolations(snapshot, dropped)).toEqual(['model: 프로필 삭제']);
  });

  it('제약을 담지 않은 옛 스냅샷은 값 대조만 한다', () => {
    const legacy = { version: snapshot.version, codelists: snapshot.codelists };

    expect(
      frozenViolations(
        legacy,
        mapField(bundle, 'domain.process', () => undefined),
      ),
    ).toEqual([]);
  });
});

describe('발행 값 보호 — 발행 기록(CHANGELOG)이 강등과 삭제를 막는다', () => {
  const bundle = published();
  const frozen = frozenSnapshotOf(bundle);
  const entry = { dir: '0.1', bundle, frozen };
  const demoted = (): StandardBundle => ({
    ...(Object.fromEntries(
      Object.entries(bundle).filter(([key]) => key !== 'publishedAt'),
    ) as StandardBundle),
    status: 'draft',
  });

  it('발행 기록과 published 디렉토리, frozen.json 이 맞물리면 위반 0 이다', () => {
    expect(publishedRecordViolations(['0.1.0'], [entry])).toEqual([]);
  });

  it('status 를 draft 로 되돌리고 frozen.json 을 남기면 실패한다', () => {
    expect(publishedRecordViolations(['0.1.0'], [{ ...entry, bundle: demoted() }])).toEqual([
      '0.1: frozen.json 이 있는데 status 가 draft',
      '0.1.0: 발행 기록이 있는데 published 디렉토리가 없다',
    ]);
  });

  it('status 를 draft 로 되돌리고 frozen.json 까지 지우면 발행 기록이 잡는다(값 삭제가 대조에서 빠지지 않는다)', () => {
    const weakened = mapList(demoted(), 'process-type', (values) =>
      values.filter((value) => value.id !== 'rolling'),
    );

    expect(
      publishedRecordViolations(['0.1.0'], [{ dir: '0.1', bundle: weakened, frozen: undefined }]),
    ).toEqual(['0.1.0: 발행 기록이 있는데 published 디렉토리가 없다']);
  });

  it('버전 디렉토리를 지우면 실패한다', () => {
    expect(publishedRecordViolations(['0.1.0'], [])).toEqual([
      '0.1.0: 발행 기록이 있는데 published 디렉토리가 없다',
    ]);
  });

  it('frozen.json 의 버전이 번들과 다르면 실패한다', () => {
    expect(
      publishedRecordViolations(['0.1.0'], [{ ...entry, frozen: { ...frozen, version: '0.1.1' } }]),
    ).toEqual(['0.1: version: 0.1.1 → 0.1.0']);
  });

  it('published 인데 frozen.json 이나 발행 기록이 없으면 실패한다', () => {
    expect(publishedRecordViolations(['0.1.0'], [{ ...entry, frozen: undefined }])).toEqual([
      '0.1: frozen.json 없음',
    ]);
    expect(publishedRecordViolations([], [entry])).toEqual(['0.1: 발행 기록(CHANGELOG) 없음']);
  });

  it('published 디렉토리의 값 삭제는 여전히 스냅샷 대조로 실패한다', () => {
    const removed = mapList(bundle, 'process-type', (values) =>
      values.filter((value) => value.id !== 'rolling'),
    );

    expect(publishedRecordViolations(['0.1.0'], [{ ...entry, bundle: removed }])).toEqual([
      '0.1: process-type/rolling: 값 삭제',
    ]);
  });

  it('draft 디렉토리(발행 기록 없음, frozen.json 없음)는 대상이 아니다', () => {
    expect(
      publishedRecordViolations([], [{ dir: '0.1', bundle: demoted(), frozen: undefined }]),
    ).toEqual([]);
  });

  it('변경 이력에서 발행 CLI 가 쓴 버전 제목만 읽는다', () => {
    const changelog = [
      '# 표준 변경 이력',
      '',
      '## 0.1.1 — 2027-03-01T10:00:00+09:00',
      '',
      '- 설명 속 ## 1.0.0 — 은 제목이 아니다',
      '## 0.0.0 — 2026-09-30T12:00:00+09:00',
      '## 메모',
      '',
    ].join('\n');

    expect(publishedVersionsOf(changelog)).toEqual(['0.1.1', '0.0.0']);
  });
});

describe('발행 값 보호 — 정본 디렉토리', () => {
  it('발행 기록, published 디렉토리, frozen.json 이 맞물리고 스냅샷을 어기지 않는다(시험 번들 0.0-test 포함)', () => {
    expect(publishedRecordProblems()).toEqual([]);
    expect(
      publishedVersionsOf(
        readFileSync(new URL('../standard/CHANGELOG.md', import.meta.url), 'utf8'),
      ),
    ).toContain('0.0.0');
  });

  it('0.1 은 draft 라 아직 스냅샷이 없다(발행 절차가 만든다)', () => {
    const entry = readStandardEntries().find((candidate) => candidate.dir === '0.1');

    expect(entry?.bundle.status).toBe('draft');
    expect(readFrozenSnapshot('0.1')).toBeUndefined();
  });
});
