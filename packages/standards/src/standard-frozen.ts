// SPDX-License-Identifier: Apache-2.0
/**
 * 발행 값 보호 — 이미 발행된 코드 목록 값은 지우지도, 뜻(`name`)을 바꾸지도 않고, kind 별 필드의 개수
 * 제약을 강화하지 않는다(설계 5절).
 *
 * 대조 기준은 git 이전 커밋이 아니라 **동결 스냅샷 파일**(`standard/<버전>/frozen.json`)이다. 발행 절차
 * (`scripts/publish-standard.ts`)가 status 를 published 로 바꿀 때 `frozenSnapshotOf` 로 스냅샷을
 * 만들어 함께 커밋한다. 폐기(`deprecated`) 추가, 설명 수정, 새 값 추가, 제약 완화는 허용한다.
 */
import type { StandardBundle, StandardProfileField } from './standard-bundle.js';

/** 필드 하나의 동결 제약. 코드 목록 필드는 `codelist` 까지 같아야 같은 종류다. */
export type FrozenField = {
  readonly type: StandardProfileField['type'];
  readonly required: boolean;
  readonly codelist?: string;
  readonly min?: number;
  readonly max?: number;
};

/** 동결 스냅샷: 코드 목록 id → 값 id → 이름, 그리고 kind → 필드 경로 → 제약. */
export type FrozenSnapshot = {
  readonly version: string;
  readonly codelists: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** 옛 형식의 스냅샷에는 없다 — 없으면 값만 대조한다. */
  readonly profiles?: Readonly<Record<string, Readonly<Record<string, FrozenField>>>>;
};

const frozenFieldOf = (field: StandardProfileField): FrozenField => ({
  type: field.type,
  required: field.required,
  ...(field.codelist === undefined ? {} : { codelist: field.codelist }),
  ...(field.min === undefined ? {} : { min: field.min }),
  ...(field.max === undefined ? {} : { max: field.max }),
});

/** 번들의 현재 값과 제약으로 동결 스냅샷을 만든다(발행 절차가 쓴다). */
export const frozenSnapshotOf = (bundle: StandardBundle): FrozenSnapshot => ({
  version: bundle.version,
  codelists: Object.fromEntries(
    bundle.codelists.map((list) => [
      list.id,
      Object.fromEntries(list.values.map((value) => [value.id, value.name])),
    ]),
  ),
  profiles: Object.fromEntries(
    bundle.profiles.map((profile) => [
      profile.kind,
      Object.fromEntries(profile.fields.map((field) => [field.path, frozenFieldOf(field)])),
    ]),
  ),
});

const codelistViolations = (
  snapshot: FrozenSnapshot,
  current: FrozenSnapshot['codelists'],
): readonly string[] =>
  Object.entries(snapshot.codelists).flatMap(([listId, values]) => {
    if (!Object.hasOwn(current, listId)) {
      return [`${listId}: 코드 목록 삭제`];
    }
    const now = current[listId] as Readonly<Record<string, string>>;
    return Object.entries(values).flatMap(([valueId, name]) => {
      if (!Object.hasOwn(now, valueId)) {
        return [`${listId}/${valueId}: 값 삭제`];
      }
      return now[valueId] === name ? [] : [`${listId}/${valueId}: 이름 변경`];
    });
  });

/** 필드 하나의 강화 사유(없으면 빈 배열). 상한이 없던 자리에 상한을 두는 것도 강화다. */
const fieldTightenings = (before: FrozenField, after: FrozenField): readonly string[] => [
  ...(before.type !== after.type || before.codelist !== after.codelist ? ['종류 변경'] : []),
  ...(!before.required && after.required ? ['필수로 강화'] : []),
  ...(after.min !== undefined && (before.min === undefined || after.min > before.min)
    ? ['개수 하한 강화']
    : []),
  ...(after.max !== undefined && (before.max === undefined || after.max < before.max)
    ? ['개수 상한 강화']
    : []),
];

const kindViolations = (
  kind: string,
  before: Readonly<Record<string, FrozenField>>,
  after: Readonly<Record<string, FrozenField>>,
): readonly string[] => [
  ...Object.entries(before).flatMap(([path, field]) => {
    const now = Object.hasOwn(after, path) ? after[path] : undefined;
    return now === undefined
      ? [`${kind}/${path}: 필드 삭제`]
      : fieldTightenings(field, now).map((why) => `${kind}/${path}: ${why}`);
  }),
  ...Object.entries(after)
    .filter(([path, field]) => !Object.hasOwn(before, path) && field.required)
    .map(([path]) => `${kind}/${path}: 새 필수 필드`),
];

const profileViolations = (snapshot: FrozenSnapshot, current: FrozenSnapshot): readonly string[] =>
  Object.entries(snapshot.profiles ?? {}).flatMap(([kind, fields]) => {
    const now = current.profiles ?? {};
    return Object.hasOwn(now, kind)
      ? kindViolations(kind, fields, now[kind] as Readonly<Record<string, FrozenField>>)
      : [`${kind}: 프로필 삭제`];
  });

/**
 * 스냅샷 대비 금지된 변경(목록 삭제, 값 삭제, 이름 변경, 필드 삭제, 제약 강화)을 위치 문자열로 모은다.
 * 비면 통과. `version` 이 다르면 그것도 위반이다 — patch 대조는 `patchViolations` 를 쓴다.
 */
export const frozenViolations = (
  snapshot: FrozenSnapshot,
  bundle: StandardBundle,
): readonly string[] => {
  const current = frozenSnapshotOf(bundle);
  const versionMismatch =
    snapshot.version === bundle.version ? [] : [`version: ${snapshot.version} → ${bundle.version}`];
  return [
    ...versionMismatch,
    ...codelistViolations(snapshot, current.codelists),
    ...profileViolations(snapshot, current),
  ];
};

/** patch 발행의 대조 — 이전 patch 의 스냅샷 대비 추가와 완화만 허용한다(버전 차이는 당연하다). */
export const patchViolations = (
  previous: FrozenSnapshot,
  bundle: StandardBundle,
): readonly string[] => frozenViolations({ ...previous, version: bundle.version }, bundle);

/** 버전 디렉토리 하나와 그 동결 스냅샷(없으면 `undefined`). */
export type PublishedRecordEntry = {
  readonly dir: string;
  readonly bundle: StandardBundle;
  readonly frozen: FrozenSnapshot | undefined;
};

const entryRecordViolations = (
  registry: readonly string[],
  { dir, bundle, frozen }: PublishedRecordEntry,
): readonly string[] => {
  if (bundle.status !== 'published') {
    return frozen === undefined ? [] : [`${dir}: frozen.json 이 있는데 status 가 ${bundle.status}`];
  }
  return [
    ...(registry.includes(bundle.version) ? [] : [`${dir}: 발행 기록(CHANGELOG) 없음`]),
    ...(frozen === undefined
      ? [`${dir}: frozen.json 없음`]
      : frozenViolations(frozen, bundle).map((problem) => `${dir}: ${problem}`)),
  ];
};

/**
 * 발행 값 보호의 입구. status 가 published 인 디렉토리만 대조하면 같은 PR 이 status 를 draft 로 되돌리거나
 * 디렉토리를 지워 대조에서 빠진다. 그래서 발행 기록(`registry`, 발행 CLI 가 쓰는 `CHANGELOG.md` 의 버전
 * 제목)에 오른 버전은 **반드시 published 디렉토리로 남아 있어야** 하고, `frozen.json` 이 있는 디렉토리는
 * published 여야 하며, published 디렉토리는 `frozen.json` 과 발행 기록을 갖고 그 스냅샷을 어기지 않아야 한다.
 */
export const publishedRecordViolations = (
  registry: readonly string[],
  entries: readonly PublishedRecordEntry[],
): readonly string[] => [
  ...entries.flatMap((entry) => entryRecordViolations(registry, entry)),
  ...registry
    .filter(
      (version) =>
        !entries.some(
          (entry) => entry.bundle.version === version && entry.bundle.status === 'published',
        ),
    )
    .map((version) => `${version}: 발행 기록이 있는데 published 디렉토리가 없다`),
];
