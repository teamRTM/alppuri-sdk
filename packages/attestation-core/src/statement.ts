// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검사 보고서 — in-toto Statement v1(설계 4.3 모양 그대로).
 *
 * - subject 첫 항목은 `tree`(폴더 전체의 tree 해시)이고 이어서 파일별 해시가 온다. LFS 포인터였던
 *   파일은 `annotations.lfs: true`.
 * - `verdict` 는 `pass`, `fail`, `incomplete` 다. **`incomplete` 는 인증이 아니다**(verify 가 not-passed).
 * - 시각은 offset 포함 ISO 8601 만 받는다.
 * - 서명 대상 바이트는 canonical JSON 의 UTF-8 이다(`statementPayload`).
 */
import { canonicalBytes } from './canonical.js';
import type { JsonRecord } from './shape.js';
import {
  isOffsetTimestamp,
  isOneOf,
  isOptionalText,
  isRecord,
  isSha256Hex,
  isText,
  optionalField,
  parseList,
} from './shape.js';
import type { TreeDigest } from './tree-hash.js';

export { parseOffsetInstant } from './shape.js';

export const STATEMENT_TYPE = 'https://in-toto.io/Statement/v1';
export const CHECK_PREDICATE_TYPE = 'https://alppuri.rtm.ai/attestation/check/v1';

export const ATTESTATION_VERDICTS = ['pass', 'fail', 'incomplete'] as const;
export type AttestationVerdict = (typeof ATTESTATION_VERDICTS)[number];

/** 규칙별 결과. `not-run` 은 이 경로에서 판정하지 못한 규칙(허브 전용)이다. */
export const CHECK_RESULTS = ['pass', 'fail', 'warn', 'not-run'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];

export const EXECUTION_PATHS = ['offline', 'hub'] as const;
export const SIGNER_KINDS = ['org', 'rtm'] as const;

/** subject 파일 수 상한. 로그의 파일 항목 상한보다 넉넉하게 둔다. */
export const SUBJECT_MAX_ITEMS = 200_000;
const SMALL_LIST_MAX = 1024;

export type Subject = {
  readonly name: string;
  readonly digest: { readonly sha256: string };
  readonly annotations?: { readonly lfs: true };
};

export type StatementSigner = {
  readonly kind: (typeof SIGNER_KINDS)[number];
  readonly keyId: string;
  readonly org?: string;
  readonly person?: string;
};

export type UnsignedPredicate = {
  readonly artifact?: Readonly<Partial<Record<'id' | 'kind' | 'version' | 'owner', string>>>;
  readonly standard: {
    readonly resolved: string;
    readonly declared?: string;
    readonly status?: string;
    readonly bundleDigest?: string;
  };
  readonly validator: {
    readonly version: string;
    readonly imageDigest: string;
    readonly baseImages: readonly string[];
  };
  readonly verdict: AttestationVerdict;
  readonly checks: readonly { readonly id: string; readonly result: CheckResult }[];
  readonly findingsDigest: { readonly sha256: string };
  readonly execution: {
    readonly path: (typeof EXECUTION_PATHS)[number];
    readonly executedAt: string;
    readonly runner: string;
    readonly host: { readonly os: string; readonly arch: string; readonly dockerVersion?: string };
  };
};

export type CheckPredicate = UnsignedPredicate & { readonly signer: StatementSigner };

type StatementOf<P> = {
  readonly _type: typeof STATEMENT_TYPE;
  readonly subject: readonly Subject[];
  readonly predicateType: typeof CHECK_PREDICATE_TYPE;
  readonly predicate: P;
};

export type UnsignedStatement = StatementOf<UnsignedPredicate>;
export type Statement = StatementOf<CheckPredicate>;

const subjectOf = (file: TreeDigest['files'][number]): Subject => ({
  name: file.path,
  digest: { sha256: file.sha256 },
  ...(file.lfs ? { annotations: { lfs: true as const } } : {}),
});

export const buildStatement = (input: {
  readonly tree: TreeDigest;
  readonly predicate: UnsignedPredicate;
}): UnsignedStatement => ({
  _type: STATEMENT_TYPE,
  subject: [
    { name: 'tree', digest: { sha256: input.tree.tree } },
    ...input.tree.files.map(subjectOf),
  ],
  predicateType: CHECK_PREDICATE_TYPE,
  predicate: input.predicate,
});

export const withSigner = (statement: UnsignedStatement, signer: StatementSigner): Statement => ({
  ...statement,
  predicate: { ...statement.predicate, signer },
});

/** statement 의 subject → tree 요약(verify 5단계의 대조 입력). */
export const subjectTree = (statement: UnsignedStatement): TreeDigest => {
  const [tree, ...files] = statement.subject;
  return {
    tree: tree?.digest.sha256 ?? '',
    files: files.map((subject) => ({
      path: subject.name,
      sha256: subject.digest.sha256,
      lfs: subject.annotations?.lfs === true,
    })),
  };
};

/** 서명 입력 바이트. */
export const statementPayload = (statement: UnsignedStatement | Statement): Uint8Array =>
  canonicalBytes(statement);

const parseSubject = (value: unknown): Subject | null => {
  if (
    !isRecord(value) ||
    !isText(value.name) ||
    !isRecord(value.digest) ||
    !isSha256Hex(value.digest.sha256)
  ) {
    return null;
  }
  const base = { name: value.name, digest: { sha256: value.digest.sha256 } };
  if (value.annotations === undefined) {
    return base;
  }
  return isRecord(value.annotations) && value.annotations.lfs === true
    ? { ...base, annotations: { lfs: true } }
    : null;
};

const parseSubjects = (value: unknown): readonly Subject[] | null => {
  const subjects = parseList(value, parseSubject, SUBJECT_MAX_ITEMS);
  const first = subjects?.[0];
  if (subjects === null || first?.name !== 'tree' || first.annotations !== undefined) {
    return null;
  }
  const names = new Set(subjects.map((subject) => subject.name));
  return names.size === subjects.length ? subjects : null;
};

const parseTextRecord = <K extends string>(
  value: unknown,
  keys: readonly K[],
): Partial<Record<K, string>> | null => {
  if (!isRecord(value) || !keys.every((key) => isOptionalText(value[key]))) {
    return null;
  }
  return Object.assign(
    {},
    ...keys.map((key) => optionalField(key, value[key] as string | undefined)),
  );
};

const parseStandard = (value: unknown): UnsignedPredicate['standard'] | null => {
  const record = parseTextRecord(value, [
    'resolved',
    'declared',
    'status',
    'bundleDigest',
  ] as const);
  return record?.resolved === undefined ? null : { ...record, resolved: record.resolved };
};

const parseValidator = (value: unknown): UnsignedPredicate['validator'] | null => {
  if (!isRecord(value) || !isText(value.version) || !isText(value.imageDigest)) {
    return null;
  }
  const baseImages = parseList(
    value.baseImages,
    (item) => (isText(item) ? item : null),
    SMALL_LIST_MAX,
  );
  return baseImages === null
    ? null
    : { version: value.version, imageDigest: value.imageDigest, baseImages };
};

const parseCheck = (value: unknown): UnsignedPredicate['checks'][number] | null =>
  isRecord(value) && isText(value.id) && isOneOf(CHECK_RESULTS, value.result)
    ? { id: value.id, result: value.result }
    : null;

const parseHost = (value: unknown): UnsignedPredicate['execution']['host'] | null => {
  const record = parseTextRecord(value, ['os', 'arch', 'dockerVersion'] as const);
  if (record?.os === undefined || record.arch === undefined) {
    return null;
  }
  return { ...record, os: record.os, arch: record.arch };
};

const parseExecution = (value: unknown): UnsignedPredicate['execution'] | null => {
  if (!isRecord(value) || !isOneOf(EXECUTION_PATHS, value.path) || !isText(value.runner)) {
    return null;
  }
  const host = parseHost(value.host);
  if (host === null || !isOffsetTimestamp(value.executedAt)) {
    return null;
  }
  return { path: value.path, executedAt: value.executedAt, runner: value.runner, host };
};

export const parseSigner = (value: unknown): StatementSigner | null => {
  if (!isRecord(value) || !isOneOf(SIGNER_KINDS, value.kind) || !isText(value.keyId)) {
    return null;
  }
  if (!isOptionalText(value.org) || !isOptionalText(value.person)) {
    return null;
  }
  return {
    kind: value.kind,
    keyId: value.keyId,
    ...optionalField('org', value.org),
    ...optionalField('person', value.person),
  };
};

type PredicateParts = Omit<UnsignedPredicate, 'artifact' | 'verdict' | 'findingsDigest'>;

const parsePredicateParts = (value: JsonRecord): PredicateParts | null => {
  const standard = parseStandard(value.standard);
  const validator = parseValidator(value.validator);
  const checks = parseList(value.checks, parseCheck, SMALL_LIST_MAX);
  const execution = parseExecution(value.execution);
  return standard === null || validator === null || checks === null || execution === null
    ? null
    : { standard, validator, checks, execution };
};

const parseUnsignedPredicate = (value: unknown): UnsignedPredicate | null => {
  if (!isRecord(value) || !isOneOf(ATTESTATION_VERDICTS, value.verdict)) {
    return null;
  }
  if (!isRecord(value.findingsDigest) || !isSha256Hex(value.findingsDigest.sha256)) {
    return null;
  }
  const artifact =
    value.artifact === undefined
      ? {}
      : parseTextRecord(value.artifact, ['id', 'kind', 'version', 'owner'] as const);
  const parts = parsePredicateParts(value);
  if (artifact === null || parts === null) {
    return null;
  }
  return {
    ...(value.artifact === undefined ? {} : { artifact }),
    ...parts,
    verdict: value.verdict,
    findingsDigest: { sha256: value.findingsDigest.sha256 },
  };
};

const parseEnvelopeShape = (value: unknown): readonly Subject[] | null =>
  isRecord(value) && value._type === STATEMENT_TYPE && value.predicateType === CHECK_PREDICATE_TYPE
    ? parseSubjects(value.subject)
    : null;

/** 서명 전 statement. 있던 `signer` 는 떨군다(서명 단계가 채운다). */
export const parseUnsignedStatement = (value: unknown): UnsignedStatement | null => {
  const subject = parseEnvelopeShape(value);
  const predicate = isRecord(value) ? parseUnsignedPredicate(value.predicate) : null;
  return subject === null || predicate === null
    ? null
    : { _type: STATEMENT_TYPE, subject, predicateType: CHECK_PREDICATE_TYPE, predicate };
};

/** 서명된 statement. `signer` 필수. */
export const parseStatement = (value: unknown): Statement | null => {
  const unsigned = parseUnsignedStatement(value);
  const signer =
    isRecord(value) && isRecord(value.predicate) ? parseSigner(value.predicate.signer) : null;
  return unsigned === null || signer === null ? null : withSigner(unsigned, signer);
};
