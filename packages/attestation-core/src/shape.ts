// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 경계 입력의 손 검증 조각. 이 패키지는 외부 의존이 0 이라(검사기 이미지와 허브가 같은 코드를
 * 쓰고, 폐쇄망 반입물의 공급망을 좁힌다) 스키마 라이브러리 대신 작은 술어를 쓴다.
 *
 * 규칙: 파서는 **알려진 필드만 새 객체로 옮긴다**(모르는 필드는 떨군다). 실패는 null.
 */

export type JsonRecord = Readonly<Record<string, unknown>>;

/** 서명된 문서 안 문자열 한 개의 상한. 이름, 버전, 식별자에 넉넉하고 남용은 막는다. */
export const MAX_TEXT_LENGTH = 1024;

export const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT_LENGTH;

export const isOptionalText = (value: unknown): value is string | undefined =>
  value === undefined || isText(value);

export const SHA256_HEX = /^[0-9a-f]{64}$/;

export const isSha256Hex = (value: unknown): value is string =>
  typeof value === 'string' && SHA256_HEX.test(value);

export const isOneOf = <T extends string>(vocabulary: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (vocabulary as readonly string[]).includes(value);

/** 선택 문자열 필드를 있을 때만 옮긴다(exactOptionalPropertyTypes 아래에서 undefined 를 싣지 않게). */
export const optionalField = <K extends string>(
  key: K,
  value: string | undefined,
): Partial<Record<K, string>> =>
  value === undefined ? {} : ({ [key]: value } as Record<K, string>);

/** 배열의 각 항목을 파싱한다. 하나라도 실패하거나 상한을 넘으면 null. */
export const parseList = <T>(
  value: unknown,
  parseItem: (item: unknown) => T | null,
  maxItems: number,
): readonly T[] | null => {
  if (!Array.isArray(value) || value.length > maxItems) {
    return null;
  }
  const items: readonly unknown[] = value;
  const parsed = items.map(parseItem);
  return parsed.every((item): item is T => item !== null) ? parsed : null;
};

const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/;

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

type TimestampParts = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly millis: number;
  readonly offsetMinutes: number;
};

const partsOf = (match: RegExpExecArray): TimestampParts => {
  const number = (index: number): number => Number(match[index] ?? '0');
  const sign = match[9] === '-' ? -1 : 1;
  const fraction = match[7] === undefined ? 0 : Math.floor(Number(`0${match[7]}`) * 1000);
  return {
    year: number(1),
    month: number(2),
    day: number(3),
    hour: number(4),
    minute: number(5),
    second: number(6),
    millis: fraction,
    offsetMinutes: match[8] === 'Z' ? 0 : sign * (number(10) * 60 + number(11)),
  };
};

const inRange = (parts: TimestampParts, offsetHour: number, offsetMinute: number): boolean =>
  parts.month >= 1 &&
  parts.month <= 12 &&
  parts.day >= 1 &&
  parts.day <= daysInMonth(parts.year, parts.month) &&
  parts.hour < 24 &&
  parts.minute < 60 &&
  parts.second < 60 &&
  offsetHour < 24 &&
  offsetMinute < 60;

/**
 * offset 이 명시된 ISO 8601 시각 → epoch 밀리초. offset 없는 문자열, 달력 밖 날짜는 null.
 * `Date.parse` 를 쓰지 않는다 — 그것은 offset 없는 문자열을 실행 환경 TZ 로 해석해 통과시킨다.
 */
export const parseOffsetInstant = (text: string): number | null => {
  const match = TIMESTAMP.exec(text);
  if (match === null) {
    return null;
  }
  const parts = partsOf(match);
  if (!inRange(parts, Number(match[10] ?? '0'), Number(match[11] ?? '0'))) {
    return null;
  }
  const utc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millis,
  );
  return utc - parts.offsetMinutes * 60_000;
};

export const isOffsetTimestamp = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && parseOffsetInstant(value) !== null;
