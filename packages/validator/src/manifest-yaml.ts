// SPDX-License-Identifier: AGPL-3.0-only
import { isScalar, parseDocument, visit } from 'yaml';
import type { Document } from 'yaml';

/**
 * 선언 파일(`manifest.yaml`, `.json`) 본문 → 값. **검사기와 카드/동작 검사(api)가 같은 함수를
 * 쓴다** — shared 의 카드 파생은 이 함수를 주입받는다(라이선스 경계상 shared 가 검사기를 직접
 * import 하지 않는다). 두 벌로 두면 한쪽만 상한이나 옵션이 바뀌어 같은 선언의 판정이 갈라진다.
 *
 * `manifest.yaml` 은 신뢰할 수 없는 업로드 본문이고 API event loop 안에서 동기로 파싱된다.
 * - **전용 바이트 상한**(`MANIFEST_V0_MAX_BYTES`)을 파싱 전에 본다. 넘으면 파싱하지 않고
 *   실패다 — 호출자는 이것을 malformed(M01)로 다루고 통과로 접지 않는다. 루트 `manifest.json` 도
 *   **같은 상수**다(없으면 읽기 상한 8MiB 까지 파싱하고 스키마 검증까지 간다).
 * - **중복 키는 map 마다 Set 으로 직접 검사한다(O(n)).** 라이브러리의 `uniqueKeys: true` 는 키마다
 *   앞의 모든 키와 비교해 O(n^2) 이다(20k 키 189KB 에 약 6초).
 * - `maxAliasCount: 0`: alias 를 아예 받지 않는다(확장 폭탄 차단). `schema: 'core'`,
 *   `merge: false`: 태그로 임의 타입을 만들지 않고 `<<` 병합도 끈다.
 * - 실패는 값이다 — 예외 문장에 원문 조각이 실려 있어 사유만 남기고 버린다.
 */

/** 루트 선언(`manifest.yaml`, `manifest.json`) 바이트 상한(UTF-8). 선언은 수 KB 이고 frontmatter 상한(64KB)의 4배다. */
export const MANIFEST_V0_MAX_BYTES = 256 * 1024;

/** v0 선언의 YAML 형태. 루트의 이 이름만 YAML 로 읽는다(다른 `.yaml` 은 선언이 아니다). */
const MANIFEST_YAML_FILE = 'manifest.yaml';

export type ManifestYamlParse =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: 'too-large' | 'malformed' };

export type DeclarationParse =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false };

const PARSE_OPTIONS = {
  uniqueKeys: false,
  schema: 'core',
  merge: false,
  prettyErrors: false,
} as const;

/** 글자 수가 이미 상한을 넘으면 바이트도 넘는다 — 큰 입력을 인코딩하지 않고 거른다. */
const exceedsLimit = (text: string): boolean =>
  text.length > MANIFEST_V0_MAX_BYTES ||
  new TextEncoder().encode(text).length > MANIFEST_V0_MAX_BYTES;

/** map 키의 동일성. 라이브러리 규약과 같게 스칼라 값으로 비교하고 타입이 다르면 다른 키다. */
const keyIdentity = (key: unknown): string | undefined =>
  isScalar(key) ? `${typeof key.value}:${String(key.value)}` : undefined;

/** 모든 map 을 한 번씩 훑어 중복 키나 스칼라가 아닌 키가 있는지 본다. 키 수에 선형이다. */
const hasInvalidKeys = (document: Document): boolean => {
  let invalid = false;

  visit(document, {
    Map: (_key, map) => {
      const seen = new Set<string>();

      for (const pair of map.items) {
        const identity = keyIdentity(pair.key);

        if (identity === undefined || seen.has(identity)) {
          invalid = true;

          return visit.BREAK;
        }
        seen.add(identity);
      }

      return undefined;
    },
  });

  return invalid;
};

const composeValue = (text: string): unknown => {
  const document = parseDocument(text, PARSE_OPTIONS);

  if (document.errors.length > 0 || hasInvalidKeys(document)) {
    throw new Error('malformed');
  }

  return document.toJS({ maxAliasCount: 0 }) as unknown;
};

export const parseManifestYaml = (text: string): ManifestYamlParse => {
  if (exceedsLimit(text)) {
    return { ok: false, reason: 'too-large' };
  }

  try {
    return { ok: true, value: composeValue(text) };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
};

/** 루트 JSON 선언. 이 이름만 선언 상한을 받는다(다른 `.json` 은 읽기 상한이 묶는다). */
const MANIFEST_JSON_FILE = 'manifest.json';

const parseJson = (path: string, text: string): DeclarationParse => {
  if (path === MANIFEST_JSON_FILE && exceedsLimit(text)) {
    return { ok: false };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
};

/** 선언 파일 본문 → 값. 루트 `manifest.yaml` 만 YAML 이고 나머지 선언 파일은 JSON 이다. */
export const parseDeclarationText = (path: string, text: string): DeclarationParse => {
  if (path !== MANIFEST_YAML_FILE) {
    return parseJson(path, text);
  }

  const parsed = parseManifestYaml(text);

  return parsed.ok ? parsed : { ok: false };
};
