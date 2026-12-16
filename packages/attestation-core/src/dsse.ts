// SPDX-License-Identifier: AGPL-3.0-only
/**
 * DSSE(Dead Simple Signing Envelope) — 보고서와 trust bundle 을 싸는 봉투.
 *
 * 서명 입력은 PAE(Pre-Authentication Encoding) 다: `DSSEv1 SP len(type) SP type SP len(body) SP body`.
 * type 을 서명에 묶으므로 봉투의 `payloadType` 만 바꿔 다른 종류의 문서로 읽게 하는 공격이 막힌다.
 *
 * 알고리즘은 두 가지다. `ed25519` 는 PAE 원문에 서명(64바이트), `ecdsa-p256` 은 PAE 의 SHA-256 에
 * ECDSA(DER 서명). **알고리즘은 검증하는 쪽이 신뢰 목록에서 정한다** — 봉투나 서명이 고르게 두면
 * 약한 쪽으로 내려가는 길이 열린다. 서명은 포트(`Signer`)로 받아 KMS 어댑터가 끼울 수 있다.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto';

import { publicKeyAlg } from './keys.js';
import type { SignatureAlg } from './keys.js';

export const STATEMENT_PAYLOAD_TYPE = 'application/vnd.in-toto+json';

export type DsseSignature = {
  readonly keyid: string;
  readonly sig: string;
};

export type DsseEnvelope = {
  readonly payloadType: string;
  /** payload 바이트의 base64. */
  readonly payload: string;
  readonly signatures: readonly DsseSignature[];
};

/** 서명 포트. 로컬 비밀키(`privateKeySigner`)와 KMS 가 같은 모양으로 끼운다. */
export type Signer = {
  readonly keyId: string;
  readonly alg: SignatureAlg;
  readonly sign: (message: Uint8Array) => Uint8Array;
};

/** 검증에 쓰는 공개키. `keyId` 를 주면 그 keyid 가 달린 서명만 본다. */
export type VerificationKey = {
  readonly keyId?: string;
  readonly alg: SignatureAlg;
  readonly spkiBase64: string;
};

export const pae = (payloadType: string, body: Uint8Array): Uint8Array =>
  Buffer.concat([
    Buffer.from(
      `DSSEv1 ${Buffer.byteLength(payloadType, 'utf8')} ${payloadType} ${body.length} `,
      'utf8',
    ),
    body,
  ]);

const STRICT_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** 표준 base64 이고 되돌렸을 때 같은 문자열이면 true(느슨한 디코더가 쓰레기를 받는 것을 막는다). */
export const isStrictBase64 = (value: string): boolean =>
  STRICT_BASE64.test(value) && Buffer.from(value, 'base64').toString('base64') === value;

export const signEnvelope = (
  payloadType: string,
  payload: Uint8Array,
  signer: Signer,
): DsseEnvelope => ({
  payloadType,
  payload: Buffer.from(payload).toString('base64'),
  signatures: [
    {
      keyid: signer.keyId,
      sig: Buffer.from(signer.sign(pae(payloadType, payload))).toString('base64'),
    },
  ],
});

/** 서명 바이트 검증. 키가 깨졌거나 알고리즘이 키와 다르면 예외 없이 false. */
export const verifySignature = (
  alg: SignatureAlg,
  spkiBase64: string,
  message: Uint8Array,
  signature: Uint8Array,
): boolean => {
  if (publicKeyAlg(spkiBase64) !== alg) {
    return false;
  }
  try {
    const key = createPublicKey({
      key: Buffer.from(spkiBase64, 'base64'),
      format: 'der',
      type: 'spki',
    });
    return alg === 'ed25519'
      ? cryptoVerify(null, message, key, signature)
      : cryptoVerify('sha256', message, { key, dsaEncoding: 'der' }, signature);
  } catch {
    return false;
  }
};

export const decodeEnvelopePayload = (envelope: DsseEnvelope): Uint8Array =>
  Buffer.from(envelope.payload, 'base64');

/** 봉투의 서명 중 하나라도 이 키로 맞으면 true. */
export const verifyEnvelopeSignature = (envelope: DsseEnvelope, key: VerificationKey): boolean => {
  const message = pae(envelope.payloadType, decodeEnvelopePayload(envelope));
  return envelope.signatures
    .filter((signature) => key.keyId === undefined || signature.keyid === key.keyId)
    .some((signature) =>
      verifySignature(key.alg, key.spkiBase64, message, Buffer.from(signature.sig, 'base64')),
    );
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const MAX_SIGNATURES = 16;

const parseSignature = (value: unknown): DsseSignature | null =>
  isRecord(value) &&
  typeof value.keyid === 'string' &&
  typeof value.sig === 'string' &&
  value.sig.length > 0 &&
  isStrictBase64(value.sig)
    ? { keyid: value.keyid, sig: value.sig }
    : null;

/** 경계 입력 → envelope. 모양이 틀리면 null. 모르는 필드는 떨군다. */
export const parseEnvelope = (value: unknown): DsseEnvelope | null => {
  if (
    !isRecord(value) ||
    typeof value.payloadType !== 'string' ||
    typeof value.payload !== 'string'
  ) {
    return null;
  }
  if (!isStrictBase64(value.payload) || !Array.isArray(value.signatures)) {
    return null;
  }
  const raw: readonly unknown[] = value.signatures;
  if (raw.length === 0 || raw.length > MAX_SIGNATURES) {
    return null;
  }
  const signatures = raw.map(parseSignature);
  if (signatures.some((signature) => signature === null)) {
    return null;
  }
  return {
    payloadType: value.payloadType,
    payload: value.payload,
    signatures: signatures.filter((signature): signature is DsseSignature => signature !== null),
  };
};
