// SPDX-License-Identifier: AGPL-3.0-only
/**
 * CLI 의 예외 처리 도우미. 판정 코드는 파일시스템과 시계를 모른다(`src/` 의 파일시스템 격리 규율) — 실패는 **값으로
 * 받아 사유 코드만** 낸다(엔진 메시지의 절대 경로를 올리지 않는다).
 */

/** 예외를 값으로 받는다. cause chain 을 잇지 않기 위한 형태다. */
export const attempt = <T>(
  action: () => T,
): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown } => {
  try {
    return { ok: true, value: action() };
  } catch (error) {
    return { ok: false, error };
  }
};
