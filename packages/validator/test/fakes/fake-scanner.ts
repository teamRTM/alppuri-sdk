// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 결과를 고정하는 `ScannerPort` fake.
 *
 * 호출 인자를 기록한다 — "스캐너를 주입했는데 실제로 부르지 않았다"를 테스트가 잡을 수 있어야
 * 보호를 걷어냈을 때 RED 가 된다(우연한 통과 방지).
 */
import type { ScanFinding, ScannerPort } from '../../src/ports.js';

export type FakeScanner = ScannerPort & {
  /** 호출마다 넘어온 경로 목록. */
  readonly calls: readonly (readonly string[])[];
};

export const fakeScanner = (findings: readonly ScanFinding[] = []): FakeScanner => {
  const calls: (readonly string[])[] = [];
  return {
    calls,
    scan: (paths: readonly string[]): readonly ScanFinding[] => {
      calls.push([...paths]);
      return findings;
    },
  };
};
