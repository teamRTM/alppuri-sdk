// SPDX-License-Identifier: AGPL-3.0-only
/**
 * statement 형식 테스트의 재료. **통과하는 한 벌**의 폴더와 predicate 다.
 */
import { canonicalSha256 } from '../src/canonical.js';
import type { Statement, UnsignedPredicate } from '../src/statement.js';
import { buildStatement, withSigner } from '../src/statement.js';
import type { TreeDigest, TreeEntry } from '../src/tree-hash.js';
import { computeTree } from '../src/tree-hash.js';

export const IMAGE_DIGEST = `sha256:${'9d3c'.repeat(16)}`;
export const EXECUTED_AT = '2026-10-02T14:03:11+09:00';

const text = (value: string): Uint8Array => Buffer.from(value, 'utf8');

export const FOLDER_FILES = [
  { path: 'manifest.yaml', bytes: text('id: pass-fail-judge\n') },
  { path: 'Dockerfile', bytes: text('FROM scratch\n') },
  { path: 'examples/coil-078.input.json', bytes: text('{"a":1}') },
] as const;

const FINDINGS = {
  findings: [{ ruleId: 'M01', status: 'pass' }],
  summary: { verdict: 'pass' },
};

export const folderTree = (): TreeDigest => computeTree(FOLDER_FILES);

export const basePredicate = (): UnsignedPredicate => ({
  artifact: { id: 'pass-fail-judge', kind: 'model', version: '0.1.0', owner: 'demolab' },
  standard: { declared: '0.1', resolved: '0.1.2' },
  validator: { version: '0.1.0', imageDigest: IMAGE_DIGEST, baseImages: [] },
  verdict: 'pass',
  checks: [
    { id: 'M01', result: 'pass' },
    { id: 'R06', result: 'warn' },
  ],
  findingsDigest: { sha256: canonicalSha256(FINDINGS) },
  execution: {
    path: 'hub',
    executedAt: EXECUTED_AT,
    runner: 'alppuri-hub',
    host: { os: 'linux', arch: 'x64' },
  },
});

/** 주어진 폴더를 봉인한 statement. 통과 한 벌(`baseStatement`)은 `FOLDER_FILES` 위의 이것이다. */
const statementOver = (files: readonly TreeEntry[]): Statement =>
  withSigner(buildStatement({ tree: computeTree(files), predicate: basePredicate() }), {
    kind: 'rtm',
    keyId: 'rtm:hub:0123456789abcdef',
  });

export const baseStatement = (): Statement => statementOver(FOLDER_FILES);
