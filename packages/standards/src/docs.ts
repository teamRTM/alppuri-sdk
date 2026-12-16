// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 표면(`@alppuri/standards/docs`) — 허브의 표준 문서 화면이 읽는 번들과 문서만 싣는다.
 *
 * 루트 진입점(`index.ts`)은 스키마 파일을 디스크에서 읽는 모듈(`schemas.ts`, `node:fs`)을 함께
 * 싣는다. 화면은 그것이 필요 없고 브라우저 번들이나 jsdom 에서 그 모듈이 평가되면 깨지므로,
 * 순수 데이터와 순수 함수만 담은 이 진입점을 따로 둔다.
 */
export type { ArtifactKind } from './paths.js';
export { ARTIFACT_KINDS } from './paths.js';
export type {
  StandardBundle,
  StandardCodeList,
  StandardCodeListValue,
  StandardDeprecation,
  StandardFieldType,
  StandardProfile,
  StandardProfileField,
  StandardStatus,
} from './standard-bundle.js';
export {
  findCodeList,
  listedStandardBundles,
  profileOf,
  resolveStandardBundle,
  STANDARD_BUNDLES,
  standardBundleOfVersion,
} from './standard-bundle.js';
export type {
  StandardChapter,
  StandardChapterKind,
  StandardDocPage,
  StandardDocs,
  StandardExample,
  StandardSubPage,
} from './standard-docs.js';
export {
  chapterHeading,
  STANDARD_DOCS,
  standardChapterOf,
  standardDocsOf,
} from './standard-docs.js';
