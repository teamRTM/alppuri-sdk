// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 발행 절차의 순수 계획(설계 manifest-standard-v1 5절, 결정 3, 6).
 *
 * 발행은 **데이터 변경 하나**다 — `standard/<버전>/standard.yaml` 의 status 를 published 로, 발행일
 * (offset 포함 ISO 8601)을 적고 발행 예정일을 지운다. 같은 PR 에 동결 스냅샷(`frozen.json`)과 변경 이력
 * (`standard/CHANGELOG.md`) 항목이 함께 들어간다. 파일 입출력은 `scripts/publish-standard.ts` 가 하고,
 * 이 모듈은 **모든 판정을 쓰기 전에** 끝낸다(거부되면 아무 파일도 바뀌지 않는다).
 *
 * - 이미 published 인 버전은 다시 발행하지 않는다(발행일이 바뀌면 소급이다).
 * - patch(`0.1.1`)은 같은 계열의 직전 published patch 의 `frozen.json` 대비 **추가와 완화만** 허용한다.
 */
import type { StandardBundle } from './standard-bundle.js';
import { OFFSET_TIME_PATTERN, VERSION_PATTERN } from './standard-bundle.js';
import type { FrozenSnapshot } from './standard-frozen.js';
import { frozenSnapshotOf, patchViolations } from './standard-frozen.js';

export type StandardPublishErrorCode =
  | 'unknown-version'
  | 'invalid-time'
  | 'already-published'
  | 'previous-unpublished'
  | 'patch-violation'
  | 'malformed-standard-yaml';

/** 발행 거부. 메시지는 사유 코드와 표준 안의 위치만 담는다(정본은 공개 데이터다). */
export class StandardPublishError extends Error {
  readonly code: StandardPublishErrorCode;

  constructor(code: StandardPublishErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'StandardPublishError';
    this.code = code;
  }
}

/** 버전 디렉토리 하나의 현재 상태. */
export type PublishSourceEntry = {
  readonly dir: string;
  readonly bundle: StandardBundle;
  readonly frozen: FrozenSnapshot | undefined;
};

export type PublishPlan = {
  readonly bundle: StandardBundle;
  readonly standardYaml: string;
  readonly frozenJson: string;
  readonly changelogEntry: string;
};

const TOP_LEVEL_KEY = /^([a-z_]+):/u;

const topLevelKeyOf = (line: string): string | undefined => TOP_LEVEL_KEY.exec(line)?.[1];

/**
 * `standard.yaml` 본문을 발행 상태로 바꾼다(주석과 다른 줄은 그대로). 최상위 `status:` 가 정확히 한 줄이어야
 * 한다 — 그 밖의 모양은 손으로 고친 정본이라 추측하지 않고 거부한다.
 */
export const publishedStandardYaml = (text: string, at: string): string => {
  const lines = text.split('\n');
  const statusLines = lines.filter((line) => topLevelKeyOf(line) === 'status');
  if (statusLines.length !== 1) {
    throw new StandardPublishError('malformed-standard-yaml', '최상위 status 줄이 하나가 아니다');
  }
  return lines
    .filter((line) => !['published_at', 'planned_publish_at'].includes(topLevelKeyOf(line) ?? ''))
    .flatMap((line) =>
      topLevelKeyOf(line) === 'status' ? ['status: published', `published_at: '${at}'`] : [line],
    )
    .join('\n');
};

const patchOf = (version: string): number => Number(VERSION_PATTERN.exec(version)?.[3]);

/** 달력에 있는 날인가(`Date.parse` 는 2월 31일을 3월로 넘겨 받는다). */
const isCalendarDate = (at: string): boolean => {
  const [year, month, day] = at.slice(0, 10).split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
};

const isOffsetTime = (at: string): boolean =>
  OFFSET_TIME_PATTERN.test(at) && Number.isFinite(Date.parse(at)) && isCalendarDate(at);

/** 같은 계열에서 이 patch 보다 앞선 published patch 중 가장 최근 것. */
const previousPatchOf = (
  entries: readonly PublishSourceEntry[],
  bundle: StandardBundle,
): PublishSourceEntry | undefined =>
  entries
    .filter(
      (entry) =>
        entry.bundle.series === bundle.series &&
        entry.bundle.status === 'published' &&
        patchOf(entry.bundle.version) < patchOf(bundle.version),
    )
    .reduce<PublishSourceEntry | undefined>(
      (latest, entry) =>
        latest === undefined || patchOf(entry.bundle.version) > patchOf(latest.bundle.version)
          ? entry
          : latest,
      undefined,
    );

/** 이전 스냅샷에 없던 코드 목록 값(`목록/값`). 변경 이력 항목에 싣는다. */
export const addedValues = (
  previous: FrozenSnapshot | undefined,
  next: FrozenSnapshot,
): readonly string[] =>
  Object.entries(next.codelists).flatMap(([listId, values]) =>
    Object.keys(values)
      .filter((valueId) => {
        const before = previous?.codelists[listId];
        return before === undefined || !Object.hasOwn(before, valueId);
      })
      .map((valueId) => `${listId}/${valueId}`),
  );

/** patch 면 직전 patch 스냅샷과 대조하고 그 스냅샷을 돌려준다. patch 0 이면 `undefined`. */
const checkedPrevious = (
  entries: readonly PublishSourceEntry[],
  bundle: StandardBundle,
): FrozenSnapshot | undefined => {
  if (patchOf(bundle.version) === 0) {
    return undefined;
  }
  const previous = previousPatchOf(entries, bundle)?.frozen;
  if (previous === undefined) {
    throw new StandardPublishError('previous-unpublished', `${bundle.series} 의 앞선 발행이 없다`);
  }
  const violations = patchViolations(previous, bundle);
  if (violations.length > 0) {
    throw new StandardPublishError('patch-violation', violations.join(', '));
  }
  return previous;
};

const changelogEntryOf = (
  dir: string,
  bundle: StandardBundle,
  previous: FrozenSnapshot | undefined,
  frozen: FrozenSnapshot,
): string => {
  const added = previous === undefined ? [] : addedValues(previous, frozen);
  return [
    `## ${bundle.version} — ${bundle.publishedAt ?? ''}`,
    '',
    `- \`standard/${dir}/\` 을 published 로 전환했다(status, published_at, frozen.json).`,
    ...(previous === undefined
      ? []
      : [
          `- 직전 발행 ${previous.version} 대비 추가된 값: ${
            added.length === 0 ? '없음' : added.map((value) => `\`${value}\``).join(', ')
          }`,
        ]),
    '',
  ].join('\n');
};

/** 발행 계획. 판정이 전부 끝난 결과만 돌려주고, 하나라도 어긋나면 `StandardPublishError` 다. */
export const planStandardPublish = (
  entries: readonly PublishSourceEntry[],
  request: { readonly dir: string; readonly at: string; readonly standardYaml: string },
): PublishPlan => {
  const target = entries.find((entry) => entry.dir === request.dir);
  if (target === undefined) {
    throw new StandardPublishError('unknown-version', `standard/${request.dir}/ 가 없다`);
  }
  if (!isOffsetTime(request.at)) {
    throw new StandardPublishError('invalid-time', '--at 은 offset 포함 ISO 8601 이어야 한다');
  }
  if (target.bundle.status === 'published') {
    throw new StandardPublishError(
      'already-published',
      `${target.bundle.version} 은 이미 발행됐다`,
    );
  }
  const draft = Object.fromEntries(
    Object.entries(target.bundle).filter(([key]) => key !== 'plannedPublishAt'),
  ) as StandardBundle;
  const bundle: StandardBundle = { ...draft, status: 'published', publishedAt: request.at };
  const previous = checkedPrevious(entries, bundle);
  const frozen = frozenSnapshotOf(bundle);
  return {
    bundle,
    standardYaml: publishedStandardYaml(request.standardYaml, request.at),
    frozenJson: `${JSON.stringify(frozen, null, 2)}\n`,
    changelogEntry: changelogEntryOf(request.dir, bundle, previous, frozen),
  };
};

export const CHANGELOG_HEADING = '# 표준 변경 이력';

const CHANGELOG_VERSION_TITLE = /^## (\d+\.\d+\.\d+) — /u;

/**
 * 변경 이력에서 발행 CLI 가 쓴 버전 제목(`## <버전> — <발행일>`)의 버전들. 발행된 버전의 지속 기록이다 —
 * 발행 값 보호(`publishedRecordViolations`)가 이 목록의 버전이 published 로 남아 있는지 본다.
 */
export const publishedVersionsOf = (changelog: string): readonly string[] =>
  changelog
    .split('\n')
    .map((line) => CHANGELOG_VERSION_TITLE.exec(line)?.[1])
    .filter((version): version is string => version !== undefined);

/** 변경 이력 본문에 새 항목을 맨 위(제목 바로 아래)에 넣는다. 파일이 없으면 제목부터 만든다. */
export const prependChangelog = (existing: string | undefined, entry: string): string => {
  const previous = existing ?? '';
  const rest = previous.startsWith(CHANGELOG_HEADING)
    ? previous.slice(CHANGELOG_HEADING.length)
    : previous;
  return [CHANGELOG_HEADING, '', entry, rest.replace(/^\n+/u, '')]
    .join('\n')
    .replace(/\n+$/u, '\n');
};
