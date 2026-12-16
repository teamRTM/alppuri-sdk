// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 번들 — 버전별 코드 목록과 kind 별 프로필(설계 manifest-standard-v1 4절).
 *
 * 정본은 `standard/<버전>/` 의 yaml(`standard.yaml`, `codelists/*.yaml`, `profiles/*.yaml`)이다.
 * 생성기(`scripts/gen-standard.ts`)가 그 정본을 이 모듈의 `parseStandardBundle` 로 검증, 정규화해
 * `standard-bundles.generated.ts` 에 싣는다 — 그래서 런타임에는 파일도 yaml 파서도 필요 없고 번들은
 * 빌드에 그대로 들어간다(세 망이 같은 번들을 싣는다). 생성물이 정본과 어긋나면 단위 런이 실패한다.
 *
 * draft 와 published 는 `status` 한 값으로 갈린다. 이 모듈에는 버전별 분기가 없다.
 */
import type { ArtifactKind } from './paths.js';
import { ARTIFACT_KINDS } from './paths.js';
import { GENERATED_STANDARD_BUNDLES } from './standard-bundles.generated.js';

export type StandardStatus = 'draft' | 'published';

export const STANDARD_STATUSES: readonly StandardStatus[] = ['draft', 'published'];

export type StandardDeprecation = {
  readonly since?: string;
  readonly replacedBy?: string;
  readonly note?: string;
};

export type StandardCodeListValue = {
  /** 영구 id. 한 번 발행하면 뜻을 바꾸지 않는다. */
  readonly id: string;
  readonly name: string;
  /** 뜻, 판별 기준, 예(필수). 표준 문서 6장 코드 목록 표의 설명 칸이다. */
  readonly description: string;
  readonly since: string;
  readonly deprecated?: StandardDeprecation;
};

export type StandardCodeList = {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly values: readonly StandardCodeListValue[];
};

/** 프로필 필드 종류. `reserved` 는 자리만 있고 값을 검사하지 않는다(AAS semantic_id). */
export type StandardFieldType = 'codelist' | 'integer' | 'string-set' | 'reserved';

export type StandardProfileField = {
  /** `domain.` 으로 시작하는 점 경로(예: `domain.sensors.types`). */
  readonly path: string;
  readonly type: StandardFieldType;
  readonly required: boolean;
  readonly codelist?: string;
  /** 개수(codelist, string-set) 또는 값(integer)의 하한. */
  readonly min?: number;
  readonly max?: number;
  /** 무엇을 적나(필수). 표준 문서 5장 요구사항 표의 뜻 칸이다. */
  readonly description: string;
  /** 표준이 왜 이 값을 요구하나. */
  readonly why: string;
  /** 선언에 적는 모양 그대로의 예(`[eddy-current-inspection]`). */
  readonly example: string;
};

export type StandardProfile = {
  readonly kind: ArtifactKind;
  readonly fields: readonly StandardProfileField[];
  /** 입출력 `cat` 필드가 `codelist` 로 코드 목록을 가리킬 수 있는지. */
  readonly catCodelist: boolean;
};

export type StandardBundle = {
  /** 실제 버전(`0.1.0`). 판정 기록에 이 값이 남는다. */
  readonly version: string;
  /** 선언 표기(`0.1`). 작성자는 이 값만 적는다(결정 8). */
  readonly series: string;
  readonly status: StandardStatus;
  readonly title: string;
  /** 발행 시각(offset 포함 ISO 8601). published 에만 있고 반드시 있다. */
  readonly publishedAt?: string;
  /** 발행 예정 시각(offset 포함). draft 에만 있다 — 검사 탭이 "다음 commit 부터 차단" 을 예고한다. */
  readonly plannedPublishAt?: string;
  /**
   * 이 번들이 발행되면 선언 필수 org 의 선언 문법 v0 이 은퇴한다(결정 5, M01 `manifest-v0-retired`).
   * 판정은 published 일 때만 효력이 있다.
   */
  readonly retiresManifestV0?: true;
  /**
   * 시험 전용 번들(`standard/0.0-test/`). 실제 번들과 같은 코드 경로로 읽히지만 사용자 목록 화면에는
   * 싣지 않는다 — gate-dev 가 "발행 뒤 차단" 을 실측하는 데 쓴다.
   */
  readonly testOnly?: true;
  readonly codelists: readonly StandardCodeList[];
  readonly profiles: readonly StandardProfile[];
};

/** 정본 yaml 을 파싱만 한 입력(검증 전). */
export type StandardBundleSource = {
  readonly standard: unknown;
  readonly codelists: readonly unknown[];
  readonly profiles: readonly unknown[];
};

/** 정본 결함. 메시지는 위치(파일 id, 필드 경로)와 사유만 담는다. */
export class StandardBundleError extends Error {
  readonly code = 'bundle_malformed';

  constructor(message: string) {
    super(message);
    this.name = 'StandardBundleError';
  }
}

export const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;
const SERIES_PATTERN = /^\d+\.\d+$/;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;
const VALUE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/;
export const OFFSET_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const FIELD_PATH_PATTERN = /^domain(?:\.[a-z_][a-z0-9_]*)+$/;
const FIELD_TYPES: readonly string[] = ['integer', 'string-set'];

type Rec = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fail = (where: string, why: string): never => {
  throw new StandardBundleError(`${where}: ${why}`);
};

const recordAt = (value: unknown, where: string): Rec =>
  isRecord(value) ? value : fail(where, '객체가 아니다');

const textAt = (record: Rec, key: string, where: string, pattern?: RegExp): string => {
  const value = record[key];
  return typeof value === 'string' && value.length > 0 && (pattern?.test(value) ?? true)
    ? value
    : fail(`${where}.${key}`, '형식이 맞지 않는다');
};

const optionalTextAt = (record: Rec, key: string, where: string, pattern?: RegExp) =>
  record[key] === undefined || record[key] === null
    ? {}
    : { [key]: textAt(record, key, where, pattern) };

const optionalNumberAt = (record: Rec, key: string, where: string): number | undefined => {
  const value = record[key];
  if (value === undefined) {
    return undefined;
  }
  return Number.isInteger(value) && (value as number) >= 0
    ? (value as number)
    : fail(`${where}.${key}`, '0 이상의 정수가 아니다');
};

const firstDuplicate = (ids: readonly string[]): string | undefined =>
  ids.find((id, index) => ids.indexOf(id) !== index);

const parseDeprecation = (value: unknown, where: string): StandardDeprecation => {
  const record = recordAt(value, where);
  const since = optionalTextAt(record, 'since', where) as { since?: string };
  const note = optionalTextAt(record, 'note', where) as { note?: string };
  const replaced = optionalTextAt(record, 'replaced_by', where) as { replaced_by?: string };
  return {
    ...since,
    ...(replaced.replaced_by === undefined ? {} : { replacedBy: replaced.replaced_by }),
    ...note,
  };
};

const parseValue = (value: unknown, where: string): StandardCodeListValue => {
  const record = recordAt(value, where);
  const id = textAt(record, 'id', where, VALUE_ID_PATTERN);
  const at = `${where}/${id}`;
  return {
    id,
    name: textAt(record, 'name', at),
    description: textAt(record, 'description', at),
    since: textAt(record, 'since', at, SERIES_PATTERN),
    ...(record.deprecated === undefined
      ? {}
      : { deprecated: parseDeprecation(record.deprecated, at) }),
  };
};

const parseCodeList = (value: unknown, index: number): StandardCodeList => {
  const record = recordAt(value, `codelists[${index}]`);
  const id = textAt(record, 'id', `codelists[${index}]`, ID_PATTERN);
  const rawValues = Array.isArray(record.values) ? record.values : fail(id, 'values 가 없다');
  const values = rawValues.map((entry) => parseValue(entry, id));
  const ids = values.map((entry) => entry.id);
  const duplicate = firstDuplicate(ids);
  if (duplicate !== undefined) {
    fail(`${id}/${duplicate}`, '값 id 가 중복된다');
  }
  const dangling = values.find(
    (entry) =>
      entry.deprecated?.replacedBy !== undefined && !ids.includes(entry.deprecated.replacedBy),
  );
  if (dangling !== undefined) {
    fail(`${id}/${dangling.id}`, '폐기 대체 값이 목록에 없다');
  }
  return {
    id,
    title: textAt(record, 'title', id),
    ...(optionalTextAt(record, 'description', id) as { description?: string }),
    values,
  };
};

const fieldTypeOf = (record: Rec, where: string): StandardFieldType => {
  if (record.reserved === true) {
    return 'reserved';
  }
  if (record.codelist !== undefined) {
    return 'codelist';
  }
  return FIELD_TYPES.includes(record.type as string)
    ? (record.type as StandardFieldType)
    : fail(where, 'type 이 integer, string-set 이 아니고 codelist 도 없다');
};

const parseField = (path: string, value: unknown, codelistIds: readonly string[]) => {
  const where = FIELD_PATH_PATTERN.test(path)
    ? path
    : fail(path, 'domain. 으로 시작하는 경로가 아니다');
  const record = recordAt(value, where);
  const type = fieldTypeOf(record, where);
  const codelist = type === 'codelist' ? textAt(record, 'codelist', where, ID_PATTERN) : undefined;
  if (codelist !== undefined && !codelistIds.includes(codelist)) {
    fail(where, `없는 코드 목록 ${codelist}`);
  }
  const min = optionalNumberAt(record, 'min', where);
  const max = optionalNumberAt(record, 'max', where);
  if (min !== undefined && max !== undefined && min > max) {
    fail(where, 'min 이 max 보다 크다');
  }
  return {
    path,
    type,
    required: record.required === true,
    ...(codelist === undefined ? {} : { codelist }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    description: textAt(record, 'description', where),
    why: textAt(record, 'why', where),
    example: textAt(record, 'example', where),
  } satisfies StandardProfileField;
};

const parseProfile = (
  value: unknown,
  index: number,
  codelistIds: readonly string[],
): StandardProfile => {
  const where = `profiles[${index}]`;
  const record = recordAt(value, where);
  const kind =
    ARTIFACT_KINDS.find((candidate) => candidate === record.kind) ?? fail(where, '모르는 kind');
  const fields = Object.entries(recordAt(record.fields, `${kind}.fields`)).map(([path, field]) =>
    parseField(path, field, codelistIds),
  );
  const iface = isRecord(record.interface) ? record.interface : {};
  return { kind, fields, catCodelist: iface['cat.codelist'] === 'allowed' };
};

const optionalFlagAt = (record: Rec, key: string): boolean => {
  const value = record[key];
  return value === undefined || typeof value === 'boolean'
    ? value === true
    : fail(`standard.${key}`, 'boolean 이 아니다');
};

/**
 * 발행 시각 둘의 status 정합. published 는 발행일이 반드시 있고 예정일이 남지 않는다. draft 는 발행일이
 * 없다(발행 절차 `scripts/publish-standard.ts` 가 status 와 발행일을 함께 바꾸고 예정일을 지운다).
 */
const publishTimesOf = (record: Rec, status: StandardStatus) => {
  const { published_at: publishedAt } = optionalTextAt(
    record,
    'published_at',
    'standard',
    OFFSET_TIME_PATTERN,
  ) as { published_at?: string };
  const { planned_publish_at: planned } = optionalTextAt(
    record,
    'planned_publish_at',
    'standard',
    OFFSET_TIME_PATTERN,
  ) as { planned_publish_at?: string };
  if (status === 'published' && publishedAt === undefined) {
    fail('standard.published_at', 'published 인데 발행일이 없다');
  }
  if (status === 'draft' && publishedAt !== undefined) {
    fail('standard.published_at', 'draft 인데 발행일이 있다');
  }
  if (status === 'published' && planned !== undefined) {
    fail('standard.planned_publish_at', 'published 인데 발행 예정일이 남아 있다');
  }
  return {
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(planned === undefined ? {} : { plannedPublishAt: planned }),
  };
};

const parseMeta = (value: unknown) => {
  const record = recordAt(value, 'standard');
  const [, major, minor] =
    VERSION_PATTERN.exec(textAt(record, 'version', 'standard', VERSION_PATTERN)) ?? [];
  const status =
    STANDARD_STATUSES.find((candidate) => candidate === record.status) ??
    fail('standard.status', '어휘 밖');
  return {
    version: record.version as string,
    series: `${major}.${minor}`,
    status,
    title: textAt(record, 'title', 'standard'),
    ...publishTimesOf(record, status),
    ...(optionalFlagAt(record, 'retires_manifest_v0') ? { retiresManifestV0: true as const } : {}),
    ...(optionalFlagAt(record, 'test_only') ? { testOnly: true as const } : {}),
  };
};

/** 정본 한 버전을 검증하고 정규화한다(순수 함수). 결함이면 위치를 담은 `StandardBundleError`. */
export const parseStandardBundle = (source: StandardBundleSource): StandardBundle => {
  const meta = parseMeta(source.standard);
  const codelists = source.codelists.map(parseCodeList);
  const codelistIds = codelists.map((list) => list.id);
  const duplicateList = firstDuplicate(codelistIds);
  if (duplicateList !== undefined) {
    fail(duplicateList, '코드 목록 id 가 중복된다');
  }
  const profiles = source.profiles.map((profile, index) =>
    parseProfile(profile, index, codelistIds),
  );
  const duplicateKind = firstDuplicate(profiles.map((profile) => profile.kind));
  if (duplicateKind !== undefined) {
    fail(duplicateKind, '프로필 kind 가 중복된다');
  }
  return { ...meta, codelists, profiles };
};

/** 검증기가 싣는 모든 표준 버전(생성물). 옛 버전도 지우지 않는다. */
export const STANDARD_BUNDLES: readonly StandardBundle[] = GENERATED_STANDARD_BUNDLES;

const patchOf = (bundle: StandardBundle): number =>
  Number(VERSION_PATTERN.exec(bundle.version)?.[3]);

const latestPatch = (bundles: readonly StandardBundle[]): StandardBundle | undefined =>
  bundles.reduce<StandardBundle | undefined>(
    (latest, bundle) =>
      latest === undefined || patchOf(bundle) > patchOf(latest) ? bundle : latest,
    undefined,
  );

/**
 * 선언 표기(`"0.1"`)을 그 계열의 최신 patch 번들로 해석한다(결정 8). 계열에 published patch 가 있으면
 * **가장 높은 published patch** 이고 그 위의 draft patch 는 보지 않는다 — 발행 PR 전에 복사해 둔 draft
 * patch 가 published 의 차단(M03 reject)을 참고로 내리면 발행 뒤 우회다. published 가 없는 계열만 가장
 * 높은 draft 로 해석한다. 형식이 major.minor 가 아니거나 검증기에 그 계열이 없으면 `undefined` 다
 * (M01 `unknown-standard-version`).
 */
export const resolveStandardBundle = (
  declared: string,
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): StandardBundle | undefined => {
  if (!SERIES_PATTERN.test(declared)) {
    return undefined;
  }
  const series = bundles.filter((bundle) => bundle.series === declared);
  return (
    latestPatch(series.filter((bundle) => bundle.status === 'published')) ?? latestPatch(series)
  );
};

/** 실제 버전(`0.1.0`)의 번들. 판정 기록 값(`none`, `unknown` 포함)으로 status 를 찾을 때 쓴다. */
export const standardBundleOfVersion = (
  version: string,
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): StandardBundle | undefined => bundles.find((bundle) => bundle.version === version);

/**
 * 선언 필수 org 의 선언 문법 v0 을 은퇴시킨 번들 — v0 은퇴 표시가 있는 **published** 번들(결정 5).
 * 없으면 `undefined` 이고 v0 선언은 어디서든 참고(M04)로만 남는다.
 */
export const manifestV0RetiredBy = (
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): StandardBundle | undefined =>
  bundles.find((bundle) => bundle.status === 'published' && bundle.retiresManifestV0 === true);

/** 사용자 목록 화면에 싣는 번들. 시험 전용 번들(`testOnly`)은 뺀다. */
export const listedStandardBundles = (
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): readonly StandardBundle[] => bundles.filter((bundle) => bundle.testOnly !== true);

export const findCodeList = (bundle: StandardBundle, id: string): StandardCodeList | undefined =>
  bundle.codelists.find((list) => list.id === id);

export const profileOf = (bundle: StandardBundle, kind: string): StandardProfile | undefined =>
  bundle.profiles.find((profile) => profile.kind === kind);

/** 코드 목록의 값 id(정본 순서). 목록이 없으면 빈 배열. */
export const codeListValueIds = (list: StandardCodeList | undefined): readonly string[] =>
  list?.values.map((value) => value.id) ?? [];
