// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 판정 기록의 표준 버전을 **검사 대상 트리**에서 구한다. 해석 규칙은 `@alppuri/standards` 의
 * `recordedStandardVersion` 하나이고, 이 함수는 루트 선언 하나를 찾아 읽어 그 함수에 넘길 뿐이다.
 *
 * 루트의 정확한 이름(`manifest.yaml`, `manifest.json`) 중 정확히 하나만 선언이다(M01 과 같은 규약).
 * 읽지 못하거나 파싱되지 않은 선언은 "밝힌 표준이 없다"(`none`)로 적는다 — 그 commit 은 M01 이 막는다.
 */
import { canonicalSha256 } from '@alppuri/attestation-core';
import {
  declaredManifestVersion,
  isManifestV0File,
  recordedStandardVersion,
  STANDARD_BUNDLES,
  standardBundleOfVersion,
} from '@alppuri/standards';
import type { StandardBundle, StandardStatus } from '@alppuri/standards';

import { parseDeclarationText } from './manifest-yaml.js';
import type { FileSource } from './ports.js';

const readText = (files: FileSource, path: string): string | undefined => {
  try {
    return files.read(path);
  } catch {
    return undefined;
  }
};

const rootDeclaration = (files: FileSource): unknown => {
  const present = files.list().filter(isManifestV0File);
  const [path] = present;
  if (present.length !== 1 || path === undefined) {
    return undefined;
  }
  const text = readText(files, path);
  const parsed = text === undefined ? undefined : parseDeclarationText(path, text);
  return parsed?.ok === true ? parsed.value : undefined;
};

/** 트리의 루트 선언이 밝힌 표준을 판정 기록 값으로(`0.1.0`, `none`, `unknown`). */
export const recordedStandardVersionOf = (files: FileSource): string =>
  recordedStandardVersion(rootDeclaration(files));

/** 선언 문법의 표준 표기(`major.minor`). */
const DECLARED_STANDARD = /^\d{1,4}\.\d{1,4}$/u;

/**
 * 루트 v1 선언이 밝힌 표준 문자열 그대로(`"0.1"`). 서명 보고서의 `standard.declared` 에 싣는다 —
 * 해석 결과(`resolved`)와 함께 두어야 "무엇을 선언했고 무엇으로 검사했는가" 가 둘 다 남는다.
 * v1 이 아니거나 문법의 표기(`major.minor`)가 아니면 `undefined` 다 — 사용자 문자열이 길이나 제어
 * 문자 제한 없이 서명 대상에 들어가 보고서가 검증 불가해지지 않게(그런 선언은 M01 이 막는다).
 */

export const declaredStandardOf = (files: FileSource): string | undefined => {
  const declaration = rootDeclaration(files);
  if (declaredManifestVersion(declaration) !== '1') {
    return undefined;
  }
  const standard = (declaration as Readonly<Record<string, unknown>>).standard;
  return typeof standard === 'string' && DECLARED_STANDARD.test(standard) ? standard : undefined;
};

/**
 * 서명 보고서의 `standard.status`. 번들이 있으면 그 status, 없으면(`none`, `unknown`, 모르는 판) `unknown` 이다
 * — `unknown` 은 표준 주장이 없다는 뜻이고 인증 문구에서 표준을 말하지 않는다.
 */
export type SignedStandardStatus = StandardStatus | 'unknown';

export type SignedStandard = {
  readonly status: SignedStandardStatus;
  /** 판정에 쓴 번들 내용의 canonical sha256. draft 는 판 번호가 같아도 내용이 바뀌므로 내용으로 결속한다. */
  readonly bundleDigest?: string;
};

/** 번들 → JSON 값. 선택 칸의 `undefined` 는 canonical 이 거부하므로 JSON 으로 한 번 접는다. */
const bundleDigestOf = (bundle: StandardBundle): string =>
  `sha256:${canonicalSha256(JSON.parse(JSON.stringify(bundle)) as unknown)}`;

/**
 * 판정 기록 값(`0.1.0`, `none`, `unknown`)의 **서명 시점** status 와 번들 digest. 기관 CLI 와 허브 서명이
 * 같은 함수를 쓴다 — 보고서는 append-only 원장에 남으므로 draft 시기의 판정이 발행 뒤 published 로 읽히지 않게
 * 그때의 status 를 서명 안에 결속한다(이 validation_run 에 status 를 스냅샷한 것과 같은 이유).
 */
export const signedStandardOf = (
  resolved: string,
  bundles: readonly StandardBundle[] = STANDARD_BUNDLES,
): SignedStandard => {
  const bundle = standardBundleOfVersion(resolved, bundles);

  return bundle === undefined
    ? { status: 'unknown' }
    : { status: bundle.status, bundleDigest: bundleDigestOf(bundle) };
};
