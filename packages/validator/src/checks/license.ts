// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R12 — 라이선스 선언과 파일 헤더 일치.
 *
 * 두 갈래를 **각각 다른 detail** 로 낸다. 하나로 뭉개면 사용자가 무엇을 고쳐야 하는지 모른다.
 * - `license-undeclared`: 선언에 라이선스가 없다.
 * - `license-header-mismatch`: 선언과 파일 헤더(또는 다른 선언)가 다르다.
 *
 * "한 업로드는 한 라이선스 영역"이 규칙 본문이므로 정본 라이선스는 **선언 중 사전순 첫 값**
 * 하나로 잡고, 나머지 선언과 소스 헤더를 그것과 대조한다. 선언이 하나도 없으면 헤더는 보지
 * 않는다 — 대조할 기준이 없는데 헤더를 지적하면 사유가 두 번 나온다.
 */
import type { TargetDocument } from '../documents.js';
import { isRecord, joinPointer, modelBodies } from '../documents.js';
import type { Finding } from '../findings.js';
import { makeFinding } from '../findings.js';
import type { FileSource } from '../ports.js';
import { attemptFileAccess } from '../ports.js';

const LICENSE_KEY = 'license';

/** SPDX 헤더를 갖춰야 하는 소스 확장자. 데이터로 둔다. */
export const SOURCE_EXTENSIONS: readonly string[] = [
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.py',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.sh',
];

/**
 * SPDX 표기를 찾는 범위. **정규식 탐색만** 이 범위로 묶는다(파일 읽기는 `FileSource` 몫이라 여기서
 * 줄일 수 없다). 헤더는 파일 머리에 있으므로 뒤쪽을 훑는 것은 비용만 늘린다.
 */
const HEADER_WINDOW = 2_000;

const SPDX_PATTERN = /SPDX-License-Identifier:[ \t]*([A-Za-z0-9.+-]+)/;

/** 파일 머리에서 SPDX 식별자를 뽑는다. 없으면 `null`. 본문은 어디에도 남기지 않는다. */
export const spdxIdentifier = (text: string): string | null =>
  SPDX_PATTERN.exec(text.slice(0, HEADER_WINDOW))?.[1] ?? null;

type LicenseSite = {
  readonly path: string;
  readonly pointer: string;
  readonly declared: string | null;
};

const siteOf = (path: string, pointer: string, body: Record<string, unknown>): LicenseSite => {
  const declared = body[LICENSE_KEY];
  return {
    path,
    pointer: joinPointer(pointer, LICENSE_KEY),
    declared: typeof declared === 'string' && declared.length > 0 ? declared : null,
  };
};

/** 라이선스를 선언해야 하는 지점: 모델 본문(매니페스트, 모듈의 각 모델)과 function 선언. */
export const licenseSites = (documents: readonly TargetDocument[]): readonly LicenseSite[] =>
  documents.flatMap((document) => {
    if (document.kind === 'function-declaration' && isRecord(document.value)) {
      return [siteOf(document.path, '', document.value)];
    }
    return modelBodies(document).map((model) => siteOf(document.path, model.pointer, model.body));
  });

const undeclared = (site: LicenseSite): Finding =>
  makeFinding('R12', 'fail', {
    path: site.path,
    pointer: site.pointer,
    detail: { kind: 'license-undeclared' },
  });

const mismatch = (path: string, pointer: string, declared: string, found: string | null): Finding =>
  makeFinding('R12', 'fail', {
    path,
    pointer,
    detail: { kind: 'license-header-mismatch', declared, found },
  });

const isSourceFile = (path: string): boolean =>
  SOURCE_EXTENSIONS.some((extension) => path.endsWith(extension));

/**
 * 선언 유무와 헤더 일치를 판정한다.
 * 정본 라이선스는 선언 중 사전순 첫 값이고, 다른 선언과 소스 헤더를 그것과 대조한다.
 */
export const checkLicense = (
  files: FileSource,
  documents: readonly TargetDocument[],
): readonly Finding[] => {
  const sites = licenseSites(documents);
  const declared = [...sites].filter((site) => site.declared !== null);
  const primary = [...declared.map((site) => site.declared ?? '')].sort()[0];
  if (primary === undefined) {
    return sites.map(undeclared);
  }
  return [
    ...sites.filter((site) => site.declared === null).map(undeclared),
    ...declared
      .filter((site) => site.declared !== primary)
      .map((site) => mismatch(site.path, site.pointer, primary, site.declared)),
    // 읽기 실패는 그 파일만 건너뛴다 — 권한 없는 파일 하나로 런 전체를 죽이지 않는다.
    // 못 읽은 사실은 로그의 파일 항목이 사유 코드로 싣는다.
    ...[...files.list()]
      .filter(isSourceFile)
      .sort()
      .flatMap((path) => {
        const text = attemptFileAccess(() => files.read(path));
        if (!text.ok) {
          return [];
        }
        const found = spdxIdentifier(text.value);
        return found === primary ? [] : [mismatch(path, '', primary, found)];
      }),
  ];
};
