// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 시간값 형식 판정.
 *
 * 규율은 레포 전체와 같다 — **형식을 먼저 강제하고 그 다음에 파싱한다**. `Date.parse` 는
 * offset 없는 문자열을 실행 환경 TZ 로 해석해 **유효한 수**를 돌려주므로, "파싱 불가는
 * 판정하지 않는다" 는 가드만으로는 offset 없는 값이 그대로 판정에 도달한다.
 *
 * 이 패키지는 공개 예정이라 워크스페이스 허브(`@alppuri/shared`)를 import 하지 않는다
 * (D3 단방향 의존, eslint 가 강제). 그래서 판정 어휘를 여기 한 번 더 적되, **표준 봉투
 * 스키마의 `timestamp` 패턴과 같은 어휘임을 테스트가 기계로 대조한다** — 두 벌이 조용히
 * 갈리는 것을 막는 장치가 사본보다 중요하다.
 */

/** offset 이 명시된 RFC3339 순간. `Z` 또는 `±HH:MM` 을 요구한다. */
export const OFFSET_DATETIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/u;

/**
 * offset 이 명시된 값만 epoch 밀리초로 옮긴다. 그 밖은 `undefined` 이고, 호출부는 그것을
 * **판정 불가**로 다룬다(로컬 해석으로 시각을 지어내지 않는다).
 */
export const offsetEpochMs = (value: unknown): number | undefined => {
  if (typeof value !== 'string' || !OFFSET_DATETIME_PATTERN.test(value)) {
    return undefined;
  }

  const epochMs = Date.parse(value);

  return Number.isFinite(epochMs) ? epochMs : undefined;
};
