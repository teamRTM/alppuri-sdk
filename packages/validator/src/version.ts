// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검증기 버전 상수.
 *
 * 결과 로그의 `validatorVersion` 이 이 값을 쓴다. 파일시스템을 만지지 않는 것이 이 패키지의
 * 계약이라 `package.json` 을 읽어 오지 않고 상수로 둔다 — 두 값이 어긋나지 않는다는 것은
 * `test/boundary.test.ts` 가 매니페스트와 대조해 강제한다(리포 루트 `VERSION` 이 원천이다).
 */
export const VALIDATOR_VERSION = '0.1.0';
