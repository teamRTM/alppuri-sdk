// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 서명 키 — 생성, 읽기, 공개키 지문. Node 표준 `crypto` 만 쓴다.
 *
 * 공개키 표기는 SPKI DER 의 base64 한 줄, 지문은 SPKI DER 의 sha256 hex 다(벡터가 고정한다).
 * 비밀키는 PKCS8 PEM 이다. **비밀키 본문은 어떤 오류에도 싣지 않는다** — 읽기 실패는 사유 코드만
 * 남기고 엔진 예외의 chain 을 끊는다.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import type { Signer } from './dsse.js';

export type SignatureAlg = 'ed25519' | 'ecdsa-p256';

export const SIGNATURE_ALGS: readonly SignatureAlg[] = ['ed25519', 'ecdsa-p256'];

export type KeyErrorCode = 'key-unreadable' | 'key-unsupported';

export class KeyError extends Error {
  readonly code: KeyErrorCode;

  constructor(code: KeyErrorCode) {
    super(code);
    this.name = 'KeyError';
    this.code = code;
  }
}

export type GeneratedKeyPair = {
  readonly alg: SignatureAlg;
  /** PKCS8 PEM. 파일로 쓸 때는 소유자만 읽게(0600). */
  readonly privatePem: string;
  readonly publicSpkiBase64: string;
  readonly fingerprint: string;
};

export type LoadedPrivateKey = {
  readonly alg: SignatureAlg;
  readonly key: KeyObject;
  readonly publicSpkiBase64: string;
  readonly fingerprint: string;
};

const algOf = (key: KeyObject): SignatureAlg | null => {
  if (key.asymmetricKeyType === 'ed25519') {
    return 'ed25519';
  }
  const curve = key.asymmetricKeyDetails?.namedCurve;
  return key.asymmetricKeyType === 'ec' && curve === 'prime256v1' ? 'ecdsa-p256' : null;
};

const spkiOf = (key: KeyObject): string =>
  createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');

export const spkiFingerprint = (spkiBase64: string): string =>
  createHash('sha256').update(Buffer.from(spkiBase64, 'base64')).digest('hex');

/** SPKI base64 → 알고리즘. 읽을 수 없거나 지원 밖이면 null. */
export const publicKeyAlg = (spkiBase64: string): SignatureAlg | null => {
  try {
    return algOf(
      createPublicKey({ key: Buffer.from(spkiBase64, 'base64'), format: 'der', type: 'spki' }),
    );
  } catch {
    return null;
  }
};

export const generateKeyPair = (alg: SignatureAlg): GeneratedKeyPair => {
  const pair =
    alg === 'ed25519'
      ? generateKeyPairSync('ed25519')
      : generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const publicSpkiBase64 = spkiOf(pair.privateKey);
  return {
    alg,
    privatePem: pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicSpkiBase64,
    fingerprint: spkiFingerprint(publicSpkiBase64),
  };
};

const parsePrivate = (pem: string): KeyObject => {
  try {
    return createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    throw new KeyError('key-unreadable');
  }
};

/** PEM → 비밀키. 알고리즘은 키 자체에서 추론한다(파일 이름이나 옵션을 믿지 않는다). */
export const loadPrivateKey = (pem: string): LoadedPrivateKey => {
  const key = parsePrivate(pem);
  const alg = algOf(key);
  if (alg === null) {
    throw new KeyError('key-unsupported');
  }
  const publicSpkiBase64 = spkiOf(key);
  return { alg, key, publicSpkiBase64, fingerprint: spkiFingerprint(publicSpkiBase64) };
};

/** 로컬 비밀키 서명 포트. */
export const privateKeySigner = (pem: string, keyId: string): Signer => {
  const loaded = loadPrivateKey(pem);
  return {
    keyId,
    alg: loaded.alg,
    sign: (message) =>
      loaded.alg === 'ed25519'
        ? sign(null, message, loaded.key)
        : sign('sha256', message, { key: loaded.key, dsaEncoding: 'der' }),
  };
};
