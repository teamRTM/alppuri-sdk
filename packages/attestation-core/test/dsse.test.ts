// SPDX-License-Identifier: AGPL-3.0-only
import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  decodeEnvelopePayload,
  parseEnvelope,
  pae,
  signEnvelope,
  STATEMENT_PAYLOAD_TYPE,
  verifyEnvelopeSignature,
  verifySignature,
} from '../src/dsse.js';
import { generateKeyPair, privateKeySigner } from '../src/keys.js';
import { ed25519PemFromSeed } from './key-fixtures.js';
import { VECTORS } from './vectors.js';

const ed25519Vector = VECTORS.signatures.find((vector) => vector.alg === 'ed25519');
const ecdsaVector = VECTORS.signatures.find((vector) => vector.alg === 'ecdsa-p256');
if (ed25519Vector === undefined || ecdsaVector === undefined) {
  throw new Error('signature vectors missing');
}

/** base64 문자열의 한 글자를 다른 유효 글자로 바꾼다(디코딩은 되지만 바이트가 달라진다). */
const flipBase64 = (value: string, index: number): string => {
  const current = value[index];
  const replacement = current === 'A' ? 'B' : 'A';
  return `${value.slice(0, index)}${replacement}${value.slice(index + 1)}`;
};

describe('DSSE PAE — 벡터', () => {
  it.each(VECTORS.dssePae.map((vector) => [vector.name, vector] as const))(
    '%s',
    (_name, vector) => {
      const encoded = pae(vector.payloadType, Buffer.from(vector.payloadBase64, 'base64'));

      expect(Buffer.from(encoded).toString('base64')).toBe(vector.expectedBase64);
    },
  );
});

describe('서명 — 벡터', () => {
  it('Ed25519 시드 키로 서명하면 벡터 envelope 과 바이트까지 같다 (결정적)', () => {
    const signer = privateKeySigner(
      ed25519PemFromSeed(ed25519Vector.privateSeedHex ?? ''),
      'org:test:2026-01',
    );
    const envelope = signEnvelope(
      ed25519Vector.envelope.payloadType,
      Buffer.from(ed25519Vector.envelope.payload, 'base64'),
      signer,
    );

    expect(envelope).toEqual(ed25519Vector.envelope);
    expect(signer.alg).toBe('ed25519');
  });

  it.each([ed25519Vector, ecdsaVector].map((vector) => [vector.alg, vector] as const))(
    '%s 벡터 서명이 공개키로 검증된다',
    (alg, vector) => {
      const key = { alg, spkiBase64: vector.publicKeySpkiBase64 };

      expect(verifyEnvelopeSignature(vector.envelope, key)).toBe(true);
      expect(
        verifyEnvelopeSignature(vector.envelope, {
          ...key,
          keyId: vector.envelope.signatures[0]?.keyid ?? '',
        }),
      ).toBe(true);
    },
  );

  it('payload 한 글자가 바뀌면 검증이 실패한다', () => {
    const envelope = {
      ...ed25519Vector.envelope,
      payload: flipBase64(ed25519Vector.envelope.payload, 20),
    };

    expect(
      verifyEnvelopeSignature(envelope, {
        alg: 'ed25519',
        spkiBase64: ed25519Vector.publicKeySpkiBase64,
      }),
    ).toBe(false);
  });

  it('payloadType 이 바뀌면 검증이 실패한다 (PAE 가 type 을 묶는다)', () => {
    const envelope = { ...ed25519Vector.envelope, payloadType: 'application/json' };

    expect(
      verifyEnvelopeSignature(envelope, {
        alg: 'ed25519',
        spkiBase64: ed25519Vector.publicKeySpkiBase64,
      }),
    ).toBe(false);
  });

  it('keyid 가 다르면 그 키의 서명으로 치지 않는다', () => {
    expect(
      verifyEnvelopeSignature(ed25519Vector.envelope, {
        keyId: 'org:other:2026-01',
        alg: 'ed25519',
        spkiBase64: ed25519Vector.publicKeySpkiBase64,
      }),
    ).toBe(false);
  });

  it('알고리즘 메타가 키와 다르면 실패한다 (다운그레이드 불가)', () => {
    expect(
      verifyEnvelopeSignature(ecdsaVector.envelope, {
        alg: 'ed25519',
        spkiBase64: ecdsaVector.publicKeySpkiBase64,
      }),
    ).toBe(false);
    expect(
      verifyEnvelopeSignature(ed25519Vector.envelope, {
        alg: 'ecdsa-p256',
        spkiBase64: ed25519Vector.publicKeySpkiBase64,
      }),
    ).toBe(false);
  });

  it('P-256 이 아닌 EC 곡선 키는 ecdsa-p256 으로 받지 않는다', () => {
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    const spki = p384.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

    expect(verifySignature('ecdsa-p256', spki, new Uint8Array([1]), new Uint8Array(64))).toBe(
      false,
    );
  });

  it('깨진 공개키와 서명은 예외 없이 false 다', () => {
    expect(verifySignature('ed25519', 'not-a-key', new Uint8Array([1]), new Uint8Array(64))).toBe(
      false,
    );
  });
});

describe('서명과 검증 왕복', () => {
  it.each(['ed25519', 'ecdsa-p256'] as const)('%s 로 만든 키로 서명하고 검증한다', (alg) => {
    const pair = generateKeyPair(alg);
    const envelope = signEnvelope(
      STATEMENT_PAYLOAD_TYPE,
      Buffer.from('{"a":1}', 'utf8'),
      privateKeySigner(pair.privatePem, 'org:x:2026-01'),
    );

    expect(verifyEnvelopeSignature(envelope, { alg, spkiBase64: pair.publicSpkiBase64 })).toBe(
      true,
    );
    expect(Buffer.from(decodeEnvelopePayload(envelope)).toString('utf8')).toBe('{"a":1}');
  });
});

describe('parseEnvelope — 형식 관문', () => {
  const valid = ed25519Vector.envelope;

  it('정상 envelope 을 그대로 받는다', () => {
    expect(parseEnvelope(valid)).toEqual(valid);
  });

  it.each([
    ['null', null],
    ['배열', []],
    ['payloadType 누락', { payload: valid.payload, signatures: valid.signatures }],
    ['payload 가 base64 아님', { ...valid, payload: '*not base64*' }],
    ['payload 패딩 오류', { ...valid, payload: 'abc' }],
    ['signatures 비어 있음', { ...valid, signatures: [] }],
    ['서명 항목 형식 오류', { ...valid, signatures: [{ keyid: 1, sig: 'AA==' }] }],
    ['서명이 base64 아님', { ...valid, signatures: [{ keyid: 'k', sig: '%%' }] }],
    ['signatures 가 배열 아님', { ...valid, signatures: 'x' }],
    ['서명 항목이 null', { ...valid, signatures: [null] }],
  ])('%s 는 거부한다', (_name, value) => {
    expect(parseEnvelope(value)).toBeNull();
  });

  it('모르는 필드는 떨군다 (서명 밖 값이 흘러 다니지 않게)', () => {
    expect(parseEnvelope({ ...valid, extra: 'x' })).toEqual(valid);
  });
});
