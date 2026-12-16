// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 알뿌리 검사 보고서 공통 코어 (AGPL-3.0-only) — 공개 표면.
 *
 * 허브(등록부)가 보고서를 만들고 검증하는 코드다: canonical JSON, tree 해시, DSSE, 서명 키, statement.
 * 인증은 허브 하나다 — trust bundle 과 오프라인 verify 는 폐쇄망 경로와 함께 지웠다.
 * 외부 의존은 0 이다(Node 표준 `crypto`, `fs` 만).
 */
export type { CanonicalJsonErrorCode } from './canonical.js';
export { CanonicalJsonError, canonicalBytes, canonicalize, canonicalSha256 } from './canonical.js';

export type { TreeDigest, TreeEntry, TreeErrorCode, TreeFile } from './tree-hash.js';
export {
  computeTree,
  fileDigest,
  isExcludedPath,
  LFS_POINTER_MAX_BYTES,
  LFS_POINTER_PATTERN,
  TREE_EXCLUDED_DIRECTORIES,
  TreeError,
  treeFromFiles,
} from './tree-hash.js';
export type { NodeTreeOptions } from './node-tree.js';
export { nodeTree } from './node-tree.js';

export type { DsseEnvelope, DsseSignature, Signer, VerificationKey } from './dsse.js';
export {
  decodeEnvelopePayload,
  isStrictBase64,
  pae,
  parseEnvelope,
  signEnvelope,
  STATEMENT_PAYLOAD_TYPE,
  verifyEnvelopeSignature,
  verifySignature,
} from './dsse.js';

export type { GeneratedKeyPair, KeyErrorCode, LoadedPrivateKey, SignatureAlg } from './keys.js';
export {
  generateKeyPair,
  KeyError,
  loadPrivateKey,
  privateKeySigner,
  publicKeyAlg,
  SIGNATURE_ALGS,
  spkiFingerprint,
} from './keys.js';

export type {
  AttestationVerdict,
  CheckPredicate,
  CheckResult,
  Statement,
  StatementSigner,
  Subject,
  UnsignedPredicate,
  UnsignedStatement,
} from './statement.js';
export {
  ATTESTATION_VERDICTS,
  buildStatement,
  CHECK_PREDICATE_TYPE,
  CHECK_RESULTS,
  parseOffsetInstant,
  parseSigner,
  parseStatement,
  parseUnsignedStatement,
  STATEMENT_TYPE,
  statementPayload,
  subjectTree,
  withSigner,
} from './statement.js';
