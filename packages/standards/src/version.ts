// SPDX-License-Identifier: Apache-2.0
/**
 * 규격 버전 — 두 축이다.
 *
 * 1. **스키마 문서 버전**(`STANDARD_VERSION`). `schemas/` 의 선언 스키마 `$id` 에 박힌 판 표기다
 *    (`schemas/index.json` 의 `baseUri`). 올리면 스키마 `$id`, 레지스트리, 생성 타입, fixture 를
 *    **한 커밋에서** 함께 갱신한다. 에픽이 임의로 올리지 않는다.
 * 2. **판정 기록의 표준 버전**(`recordedStandardVersion`). 판정 기록(검증 run, 동작 검사 run)의
 *    `standard_version` 은 상수가 아니라 **이 함수 하나**가 정한다 — 선언 문법 v1 이 밝힌
 *    표준(`"0.1"`)을 검증기가 싣은 번들로 해석한 실제 버전(`0.1.0`)이다. 배지 문구("표준 0.1 적합")가
 *    이 값을 읽는다.
 *
 * 둘 다 리포 루트 `VERSION`(제품 버전)과 다른 축이다.
 */
import { declaredManifestVersion } from './paths.js';
import type { StandardBundle } from './standard-bundle.js';
import { resolveStandardBundle, STANDARD_BUNDLES } from './standard-bundle.js';

export const STANDARD_VERSION = 'v0.1-draft';

/** 스키마 문서 버전 형식(`v<major>.<minor>` + 선택 접미사). */
export const STANDARD_VERSION_PATTERN = /^v\d+\.\d+(?:-[a-z0-9.]+)?$/;

/** 표준을 밝히지 않은 선언(v0, v0.1, 선언 없음)의 판정 기록 값. */
export const RECORDED_STANDARD_NONE = 'none';

/** v1 선언이 밝힌 표준을 검증기가 해석하지 못했을 때의 판정 기록 값(그 commit 은 M01 로 거부된다). */
export const RECORDED_STANDARD_UNKNOWN = 'unknown';

/**
 * 판정 기록의 `standard_version`. 입력은 파싱된 루트 선언(없으면 `undefined`)이다. 네 기록 지점(검증
 * run, 동작 검사, dataset 검사, 이미지 빌드 실패)이 모두 이 함수의 값을 싣는다.
 */
export const recordedStandardVersion = (
  declaration: unknown,
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): string => {
  if (declaredManifestVersion(declaration) !== '1') {
    return RECORDED_STANDARD_NONE;
  }
  const standard = (declaration as Readonly<Record<string, unknown>>).standard;
  const bundle =
    typeof standard === 'string' ? resolveStandardBundle(standard, bundles) : undefined;
  return bundle?.version ?? RECORDED_STANDARD_UNKNOWN;
};
