// SPDX-License-Identifier: AGPL-3.0-only
import { generateKeyPairSync } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  generateKeyPair,
  KeyError,
  loadPrivateKey,
  publicKeyAlg,
  spkiFingerprint,
} from '../src/keys.js';
import { ed25519PemFromSeed } from './key-fixtures.js';
import { VECTORS } from './vectors.js';

const codeOf = (action: () => unknown): string => {
  try {
    action();
    return 'no-throw';
  } catch (error) {
    return error instanceof KeyError ? error.code : 'other';
  }
};

describe('키', () => {
  it.each(VECTORS.signatures.map((vector) => [vector.name, vector] as const))(
    '%s 의 공개키 지문이 벡터와 같다',
    (_name, vector) => {
      expect(spkiFingerprint(vector.publicKeySpkiBase64)).toBe(vector.publicKeyFingerprintSha256);
      expect(publicKeyAlg(vector.publicKeySpkiBase64)).toBe(vector.alg);
    },
  );

  it('시드 PEM 에서 공개키와 지문을 복원한다', () => {
    const vector = VECTORS.signatures.find((entry) => entry.alg === 'ed25519');
    const loaded = loadPrivateKey(ed25519PemFromSeed(vector?.privateSeedHex ?? ''));

    expect(loaded.alg).toBe('ed25519');
    expect(loaded.publicSpkiBase64).toBe(vector?.publicKeySpkiBase64);
    expect(loaded.fingerprint).toBe(vector?.publicKeyFingerprintSha256);
  });

  it.each(['ed25519', 'ecdsa-p256'] as const)('%s 키 쌍을 만들면 다시 읽어도 같은 키다', (alg) => {
    const pair = generateKeyPair(alg);
    const loaded = loadPrivateKey(pair.privatePem);

    expect(pair.alg).toBe(alg);
    expect(pair.privatePem).toContain('BEGIN PRIVATE KEY');
    expect(loaded).toMatchObject({
      alg,
      publicSpkiBase64: pair.publicSpkiBase64,
      fingerprint: pair.fingerprint,
    });
    expect(pair.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('지원하지 않는 키 종류는 사유 코드로 거부한다', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 });
    const pem = rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const rsaSpki = rsa.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    const p384Pem = p384.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();

    expect(codeOf(() => loadPrivateKey(pem))).toBe('key-unsupported');
    expect(codeOf(() => loadPrivateKey(p384Pem))).toBe('key-unsupported');
    expect(publicKeyAlg(rsaSpki)).toBeNull();
  });

  it('읽을 수 없는 비밀키는 본문 없이 사유 코드로 거부한다', () => {
    const sentinel = 'FAKE-PRIVATE-KEY-SENTINEL-0002';
    const thrown = ((): unknown => {
      try {
        return loadPrivateKey(
          `-----BEGIN PRIVATE KEY-----\n${sentinel}\n-----END PRIVATE KEY-----`,
        );
      } catch (error) {
        return error;
      }
    })();

    expect((thrown as KeyError).code).toBe('key-unreadable');
    expect((thrown as Error).message).not.toContain(sentinel);
    expect((thrown as Error).cause).toBeUndefined();
  });

  it('공개키가 아닌 값은 알고리즘을 추론하지 않는다', () => {
    expect(publicKeyAlg('%%%')).toBeNull();
  });
});
