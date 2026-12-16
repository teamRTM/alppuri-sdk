// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 알뿌리 표준 검증기 (AGPL-3.0-only, 공개 예정 경계) — 공개 표면.
 *
 * 허용된 의존 방향은 `@alppuri/standards` → 이 패키지 하나뿐이다 (D3 단방향 의존).
 * 서버 게이트와 CLI 가 여기서 import 한다. **로컬 실행이 서버 게이트와 같은 결과를
 * 낸다**는 것이 계약이므로, 규칙을 여기서 새로 정의하지 않고 전부 표준 패키지에서 읽는다.
 *
 * 파일 접근과 외부 스캐너는 포트 주입이다(`FileSource`, `ScannerPort`). Node 파일시스템
 * 어댑터도 함께 내보내지만, 서버는 자기 저장소에 맞는 어댑터를 직접 만들어 넣을 수 있다.
 */
export {
  RECORDED_STANDARD_NONE,
  recordedStandardVersion,
  STANDARD_SCHEMA_IDS,
  STANDARD_VERSION,
} from '@alppuri/standards';

export { VALIDATOR_VERSION } from './version.js';
export { recordedStandardVersionOf, signedStandardOf } from './standard-version.js';
export type { SignedStandard, SignedStandardStatus } from './standard-version.js';

export type {
  FileAccessErrorCode,
  FileMeta,
  FileSource,
  ScanFinding,
  ScannerPort,
  ScanSeverity,
  ScanSkipReason,
} from './ports.js';
export { FileAccessError, SCAN_SEVERITIES, SCAN_SKIP_REASONS } from './ports.js';

export type {
  Finding,
  FindingDetail,
  FindingInput,
  FindingStatus,
  FindingSummary,
  LabelReason,
  MetaInvariantReason,
  ProcessingMismatchReason,
  SignatureReason,
  StandardFitDetail,
  StandardFitReason,
  Verdict,
} from './findings.js';
export {
  compareFindings,
  compareStrings,
  computeVerdict,
  dedupeFindings,
  DETAIL_LIST_MAX_ITEMS,
  DETAIL_VALUE_MAX_LENGTH,
  failingRuleIds,
  FINDING_DETAIL_KINDS,
  LABEL_REASONS,
  makeFinding,
  META_INVARIANT_REASONS,
  PROCESSING_MISMATCH_REASONS,
  redactDetailValue,
  redactRevision,
  REVISION_MAX_LENGTH,
  SIGNATURE_REASONS,
  sortFindings,
  STANDARD_FIT_REASONS,
  summarize,
  UnknownRuleError,
} from './findings.js';

// 좁힘 표기는 **발행된 형태**(로그 안의 순번)만 공개한다 — 값에서 판별자를 만드는 함수를
// 내보내면 "값 → 표기" 대응표를 만들어 로그와 대조하는 길이 다시 열린다.
export { isRedactionMarker, orderedMarker } from './marker.js';

export { checkStandardFit, suggestCodeListValue } from './checks/standard-fit.js';

export type { ManifestV0Input } from './checks/manifest-v0.js';
export {
  checkManifestV0,
  checkStandardDeclared,
  manifestDocuments,
  manifestV0Documents,
  validManifestV0,
} from './checks/manifest-v0.js';
export { checkManifestRefs, manifestReferences } from './checks/manifest-refs.js';
// R10 pickle opcode 검사. 서버 스캐너와 오프라인 셀프 검사가 같은 코드를 쓴다.
export {
  isLfsPointer,
  isPickleScanTarget,
  PICKLE_FINDING_CODES,
  PICKLE_SAFE_GLOBALS,
  PICKLE_SCAN_MAX_BYTES,
  scanPickleFile,
} from './checks/pickle-scan.js';
export type { PickleScanOptions } from './checks/pickle-scan.js';
export type { InflateRaw } from './checks/zip-entries.js';
export { nodeInflateRaw } from './adapters/node-inflate.js';
export type { DeclarationParse, ManifestYamlParse } from './manifest-yaml.js';
export { MANIFEST_V0_MAX_BYTES, parseDeclarationText, parseManifestYaml } from './manifest-yaml.js';

export type { DocumentKind, ParsedTarget, TargetDocument } from './documents.js';
export {
  classifyDocument,
  DOCUMENT_SCHEMA_IDS,
  escapePointerSegment,
  isManifestDocument,
  joinPointer,
  MANIFEST_DOCUMENT_KINDS,
  parseTargetDocuments,
  pointerValue,
} from './documents.js';

export type {
  LogFileEntry,
  LogRepoType,
  LogTarget,
  ValidationLog,
  ValidationLogErrorCode,
} from './log-format.js';
export {
  logFindings,
  parseValidationLog,
  parseValidationLogText,
  serializeLog,
  ValidationLogError,
  validationLogViolations,
} from './log-format.js';
export {
  LOG_FILES_MAX_ITEMS,
  LOG_FINDINGS_MAX_ITEMS,
  LOG_REPO_TYPES,
  LOG_VERSION,
  VALIDATION_LOG_SCHEMA,
} from './log-schema.js';

export type { RepoContext, RuleContext, RuleEvaluator, RunInput } from './run.js';
export {
  collectFindings,
  detectRepoType,
  evaluatedRules,
  RULE_EVALUATORS,
  runValidation,
  serverOnlyRules,
} from './run.js';

export type {
  PackageGraph,
  PackageNode,
  PackageVisibility,
} from './checks/dependency-direction.js';
export { checkDependencyDirection } from './checks/dependency-direction.js';

export type { ScanOptions, ScanPattern, ScanSkip, PatternHit } from './checks/text-scan.js';
export {
  matchPatterns,
  patternCheck,
  SCAN_MAX_BYTES,
  scanSkips,
  scanTarget,
} from './checks/text-scan.js';
export { checkSecrets } from './checks/secrets.js';
export { checkPii } from './checks/pii.js';
// 패턴 데이터는 검사기 밖의 잎 모듈이 정본이다(노출 규약도 같은 집합을 읽어야 해서 순환을 피한다).
export type { Detector } from './scan-patterns.js';
export {
  DETECTABLE_PATTERNS,
  isDetectable,
  isJudgedDetectable,
  isPersonName,
  isValidResidentNumberChecksum,
  NAME_STOPWORDS,
  PII_PATTERNS,
  residentNumberWeight,
  SECRET_PATTERNS,
} from './scan-patterns.js';
export { checkLicense, SOURCE_EXTENSIONS, spdxIdentifier } from './checks/license.js';
export {
  checkWarnings,
  COVERAGE_BOUNDARY_FIELDS,
  DQCV_DIMENSIONS,
  FORBIDDEN_DOC_TERMS,
  ISA95_VOCABULARY,
  REQUIRED_FRONTMATTER_KEYS,
} from './checks/warnings.js';

export type { SchemaValidator, SchemaViolation } from './checks/schema-check.js';
export {
  attributeSchemaViolation,
  checkSchema,
  createSchemaValidator,
  standardSchemaValidator,
} from './checks/schema-check.js';
export { checkMetaInvariant, META_INVARIANT_FIELDS } from './checks/meta-invariant.js';
export { checkLabels, LABEL_FIELD_NAMES, LABEL_PATTERN } from './checks/labels.js';
export {
  checkMandatoryInterfaces,
  MANDATORY_INTERFACE_COUNT,
  MANDATORY_SIGNATURES,
} from './checks/mandatory-interfaces.js';
export type { NodeFileSourceOptions } from './adapters/node-file-source.js';
export { EXCLUDED_DIRECTORIES, nodeFileSource } from './adapters/node-file-source.js';

export type {
  CheckArgs,
  CliDeps,
  CliExitCode,
  CliUsageReason,
  ParsedArgs,
  ParsedCheckArgs,
} from './cli.js';
export {
  CLI_EXIT_CODES,
  CLI_USAGE,
  formatSummary,
  parseArgs,
  parseCheckArgs,
  runCli,
} from './cli.js';

export type { ChainingEdge, ChainingGraph, ChainingNode } from './checks/chaining/index.js';
export {
  buildChainingGraph,
  checkChaining,
  checkCycles,
  checkDeclaredPaths,
  checkLineageInheritance,
  checkProcessingMatch,
  checkProductDowngrade,
  findCycles,
} from './checks/chaining/index.js';
