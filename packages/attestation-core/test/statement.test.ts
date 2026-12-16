// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';

import {
  buildStatement,
  CHECK_PREDICATE_TYPE,
  parseOffsetInstant,
  parseStatement,
  parseUnsignedStatement,
  STATEMENT_TYPE,
  statementPayload,
  subjectTree,
} from '../src/statement.js';
import { basePredicate, baseStatement, folderTree } from './attestation-fixtures.js';

describe('buildStatement', () => {
  it('첫 subject 가 tree 이고 파일마다 subject 가 붙는다 (LFS 는 annotation)', () => {
    const tree = {
      tree: 'a'.repeat(64),
      files: [
        { path: 'a.txt', sha256: 'b'.repeat(64), lfs: false },
        { path: 'w.bin', sha256: 'c'.repeat(64), lfs: true },
      ],
    };
    const statement = buildStatement({ tree, predicate: basePredicate() });

    expect(statement._type).toBe(STATEMENT_TYPE);
    expect(statement.predicateType).toBe(CHECK_PREDICATE_TYPE);
    expect(statement.subject).toEqual([
      { name: 'tree', digest: { sha256: 'a'.repeat(64) } },
      { name: 'a.txt', digest: { sha256: 'b'.repeat(64) } },
      { name: 'w.bin', digest: { sha256: 'c'.repeat(64) }, annotations: { lfs: true } },
    ]);
    expect(subjectTree(statement)).toEqual(tree);
  });

  it('payload 는 canonical JSON 의 UTF-8 이다', () => {
    const statement = baseStatement();
    const text = Buffer.from(statementPayload(statement)).toString('utf8');

    expect(JSON.parse(text)).toEqual(statement);
    expect(text).not.toContain(' ');
  });
});

describe('parseStatement — 형식 관문', () => {
  const valid = baseStatement();
  const withPredicate = (patch: Record<string, unknown>): unknown => ({
    ...valid,
    predicate: { ...valid.predicate, ...patch },
  });

  it('정상 statement 를 같은 값으로 돌려준다', () => {
    expect(parseStatement(JSON.parse(JSON.stringify(valid)))).toEqual(valid);
    expect(subjectTree(valid)).toEqual(folderTree());
  });

  it('모르는 필드는 떨군다', () => {
    expect(parseStatement({ ...valid, extra: 1 })).toEqual(valid);
  });

  it.each([
    ['null', null],
    ['_type 다름', { ...valid, _type: 'x' }],
    ['predicateType 다름', { ...valid, predicateType: 'x' }],
    ['subject 비어 있음', { ...valid, subject: [] }],
    ['첫 subject 가 tree 아님', { ...valid, subject: valid.subject.slice(1) }],
    ['subject 이름 중복', { ...valid, subject: [...valid.subject, valid.subject[1]] }],
    ['digest 가 hex 아님', { ...valid, subject: [{ name: 'tree', digest: { sha256: 'xyz' } }] }],
    [
      'annotations 모양 오류',
      {
        ...valid,
        subject: [valid.subject[0], { ...valid.subject[1], annotations: { lfs: 'yes' } }],
      },
    ],
    [
      'tree 에 annotation',
      { ...valid, subject: [{ ...valid.subject[0], annotations: { lfs: true } }] },
    ],
    ['verdict 어휘 밖', withPredicate({ verdict: 'passed' })],
    ['check 결과 어휘 밖', withPredicate({ checks: [{ id: 'M01', result: 'ok' }] })],
    ['checks 가 배열 아님', withPredicate({ checks: {} })],
    [
      'execution.path 어휘 밖',
      withPredicate({ execution: { ...valid.predicate.execution, path: 'cloud' } }),
    ],
    ['host 누락', withPredicate({ execution: { ...valid.predicate.execution, host: null } })],
    ['signer 누락', withPredicate({ signer: undefined })],
    ['signer.kind 어휘 밖', withPredicate({ signer: { kind: 'user', keyId: 'k' } })],
    [
      'validator.baseImages 가 문자열 배열 아님',
      withPredicate({ validator: { ...valid.predicate.validator, baseImages: [1] } }),
    ],
    ['standard.resolved 빈 값', withPredicate({ standard: { resolved: '' } })],
    ['findingsDigest 누락', withPredicate({ findingsDigest: {} })],
    ['artifact 가 객체 아님', withPredicate({ artifact: 'x' })],
    ['너무 긴 문자열', withPredicate({ standard: { resolved: 'x'.repeat(2000) } })],
  ])('%s 는 거부한다', (_name, value) => {
    expect(parseStatement(value)).toBeNull();
  });

  it('서명 전 statement 는 signer 없이 받고, 있던 signer 는 떨군다', () => {
    const { signer, ...predicate } = valid.predicate;
    const unsigned = { ...valid, predicate };

    expect(signer.kind).toBe('rtm');
    expect(parseUnsignedStatement(unsigned)).toEqual(unsigned);
    expect(parseUnsignedStatement(valid)).toEqual(unsigned);
    expect(parseUnsignedStatement({ ...valid, _type: 'x' })).toBeNull();
  });
});

describe('parseOffsetInstant — offset 필수 시각', () => {
  it.each([
    ['2026-10-02T14:03:11+09:00', Date.UTC(2026, 9, 2, 5, 3, 11)],
    ['2026-10-02T05:03:11Z', Date.UTC(2026, 9, 2, 5, 3, 11)],
    ['2026-10-02T05:03:11.250Z', Date.UTC(2026, 9, 2, 5, 3, 11, 250)],
    ['2026-10-02T00:30:00-05:45', Date.UTC(2026, 9, 2, 6, 15, 0)],
    ['2024-02-29T00:00:00Z', Date.UTC(2024, 1, 29)],
  ])('%s', (text, expected) => {
    expect(parseOffsetInstant(text)).toBe(expected);
  });

  it.each([
    // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력
    '2026-10-02T14:03:11',
    '2026-10-02',
    '2026-13-01T00:00:00Z',
    '2026-02-29T00:00:00Z',
    '2026-10-02T24:00:00Z',
    '2026-10-02T00:00:00+24:00',
    '2026-10-02T00:00:00+09:60',
    ' 2026-10-02T00:00:00Z',
    'x',
  ])('%s 는 거부한다', (text) => {
    expect(parseOffsetInstant(text)).toBeNull();
  });
});
