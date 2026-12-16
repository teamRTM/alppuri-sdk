// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 테스트 벡터 읽기. 벡터 파일(`vectors/attestation-vectors.json`)은 구현과 독립으로 계산한 값이고
 * 다른 에픽(허브 등록부)이 같은 값을 고정한다 — **구현이 벡터를 따라가고, 벡터는 고치지 않는다.**
 */
import { readFileSync } from 'node:fs';

type CanonicalCase = {
  readonly name: string;
  readonly input: unknown;
  readonly expected: string;
  readonly expectedSha256: string;
};

type TreeCase = {
  readonly name: string;
  readonly files: readonly { readonly path: string; readonly contentBase64: string }[];
  readonly expected: {
    readonly tree: string;
    readonly files: readonly {
      readonly path: string;
      readonly sha256: string;
      readonly lfs: boolean;
    }[];
  };
};

type PaeCase = {
  readonly name: string;
  readonly payloadType: string;
  readonly payloadBase64: string;
  readonly expectedBase64: string;
};

type SignatureCase = {
  readonly name: string;
  readonly alg: 'ed25519' | 'ecdsa-p256';
  readonly privateSeedHex?: string;
  readonly publicKeySpkiBase64: string;
  readonly publicKeyFingerprintSha256: string;
  readonly envelope: {
    readonly payloadType: string;
    readonly payload: string;
    readonly signatures: readonly { readonly keyid: string; readonly sig: string }[];
  };
};

export type AttestationVectors = {
  readonly excludedDirectories: readonly string[];
  readonly lfsPointerPattern: string;
  readonly canonicalJson: readonly CanonicalCase[];
  readonly canonicalJsonRejects: readonly string[];
  readonly treeHash: readonly TreeCase[];
  readonly dssePae: readonly PaeCase[];
  readonly signatures: readonly SignatureCase[];
};

export const VECTORS = JSON.parse(
  readFileSync(new URL('./vectors/attestation-vectors.json', import.meta.url), 'utf8'),
) as AttestationVectors;
