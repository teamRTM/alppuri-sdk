// SPDX-License-Identifier: AGPL-3.0-only
/** 테스트용 키. 벡터의 RFC 8032 시드로 만든 결정적 Ed25519 키를 PKCS8 PEM 으로 싼다. */
import { createPrivateKey } from 'node:crypto';

const ED25519_PKCS8_PREFIX = '302e020100300506032b657004220420';

export const ed25519PemFromSeed = (seedHex: string): string =>
  createPrivateKey({
    key: Buffer.from(`${ED25519_PKCS8_PREFIX}${seedHex}`, 'hex'),
    format: 'der',
    type: 'pkcs8',
  })
    .export({ format: 'pem', type: 'pkcs8' })
    .toString();
