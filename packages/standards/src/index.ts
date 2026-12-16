// SPDX-License-Identifier: Apache-2.0
/**
 * 알뿌리 표준 (Apache-2.0, 공개 예정 경계) — 공개 표면.
 *
 * 이 패키지는 워크스페이스 내부 패키지를 import 하지 않는다 (D3 단방향 의존).
 * 담는 것은 순수 데이터(스키마, 규칙 카탈로그, TC 카탈로그)와 순수 함수뿐이다.
 */
export {
  RECORDED_STANDARD_NONE,
  RECORDED_STANDARD_UNKNOWN,
  recordedStandardVersion,
  STANDARD_VERSION,
  STANDARD_VERSION_PATTERN,
} from './version.js';
export type {
  StandardBundle,
  StandardBundleSource,
  StandardCodeList,
  StandardCodeListValue,
  StandardDeprecation,
  StandardFieldType,
  StandardProfile,
  StandardProfileField,
  StandardStatus,
} from './standard-bundle.js';
export {
  codeListValueIds,
  findCodeList,
  listedStandardBundles,
  manifestV0RetiredBy,
  parseStandardBundle,
  profileOf,
  resolveStandardBundle,
  STANDARD_BUNDLES,
  standardBundleOfVersion,
  STANDARD_STATUSES,
  StandardBundleError,
} from './standard-bundle.js';
export type {
  StandardDocPage,
  StandardDocs,
  StandardDocsSource,
  StandardExample,
} from './standard-docs.js';
export {
  parseStandardDocs,
  STANDARD_DOCS,
  standardDocsOf,
  StandardDocsError,
} from './standard-docs.js';
export type { FrozenField, FrozenSnapshot } from './standard-frozen.js';
export { frozenSnapshotOf, frozenViolations, patchViolations } from './standard-frozen.js';
export type {
  JsonSchemaDocument,
  SchemaKind,
  SchemaRegistryEntry,
  SchemaRegistryErrorCode,
} from './schemas.js';
export {
  collectSchemaIdMismatches,
  findSchemaEntry,
  loadAllSchemas,
  loadSchemaFile,
  loadSchemaMap,
  parseSchemaRegistry,
  SCHEMA_REGISTRY,
  schemasDirectory,
  SchemaRegistryError,
  STANDARD_SCHEMA_IDS,
} from './schemas.js';
export type {
  ManifestRuleId,
  RejectRuleId,
  Rule,
  RuleEvaluatedBy,
  RuleId,
  RuleLevel,
  RuleTarget,
  WarnRuleId,
} from './rules.js';
export {
  DETAIL_MESSAGES_KO,
  findRuleById,
  INFO_RULE_IDS,
  messageKoOf,
  isRejectRuleId,
  REJECT_RULE_IDS,
  RULES,
  rulesByLevel,
  rulesEvaluatedBy,
  standardFitLevelOf,
  WARN_RULE_IDS,
} from './rules.js';
export type {
  ActionTest,
  ActionTestId,
  ActionTestTarget,
  BehaviorTest,
  CompositeTest,
  CompositeTestId,
  CompositeTestTarget,
  DatasetTest,
  DatasetTestId,
  DatasetTestTarget,
} from './action-tests.js';
export {
  ACTION_TEST_IDS,
  ACTION_TESTS,
  BADGE_CONDITIONS_KO,
  COMPOSITE_TEST_IDS,
  COMPOSITE_TESTS,
  DATASET_TEST_IDS,
  DATASET_TESTS,
  findActionTestById,
  findBehaviorTestById,
  findCompositeTestById,
} from './action-tests.js';
export type { TaskKind } from './metrics.js';
export {
  ALLOWED_METRICS,
  allowedMetricsFor,
  collectMisalignedMetrics,
  isAllowedMetric,
  TASK_KINDS,
} from './metrics.js';
export type * from './types.js';
export type { ProductLevel, ProductRef } from './product-level.js';
export {
  commonProductLevel,
  isProductLevel,
  PRODUCT_LEVEL_ORDER,
  PRODUCT_LEVELS,
  ProductLevelError,
} from './product-level.js';
export type {
  ArtifactKind,
  DeclaredManifestVersion,
  ManifestGrammarVersion,
  RepoKind,
} from './paths.js';
export {
  ARTIFACT_KINDS,
  artifactRepoKind,
  declaredManifestVersion,
  isManifestV0Document,
  isManifestV0File,
  MANIFEST_FILES,
  MANIFEST_GRAMMAR_VERSIONS,
  MANIFEST_V0_FILES,
  MANIFEST_V0_VERSION_FIELD,
  MANIFEST_VERSION_FIELD,
  CANONICAL_DECLARATION_FILES,
  canonicalDeclarationFile,
  DATA_PROFILE_FILE,
  declarationRepoKind,
  FUNCTION_DECLARATION_FILE,
  MODEL_MANIFEST_FILE,
} from './paths.js';
