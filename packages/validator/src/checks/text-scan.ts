// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 패턴 검사 엔진 — R06(시크릿)과 R09(개인정보)가 공유한다.
 *
 * 두 규칙의 차이는 **패턴 집합뿐**이므로 순회는 한 곳에 둔다(패턴 데이터는 `../scan-patterns.ts`).
 *
 * 세 가지가 설계 결정이다.
 * 1. **검출된 값을 절대 밖으로 내지 않는다.** 결과는 (경로, JSON Pointer, 패턴 id, 건수)뿐이다.
 *    시크릿이나 개인정보를 리포트에 옮겨 적으면 리포트 자체가 유출 경로가 된다.
 * 2. **JSON 은 문자열 잎을 본다.** 다만 검사 문자열은 `키=값` 형태로 만든다 —
 *    `{"api_key": "..."}` 처럼 키가 단서인 경우를 놓치지 않기 위한 것이다.
 * 3. **사각지대를 조용히 두지 않는다.** 읽을 수 없거나 상한을 넘거나 바이너리로 보이는 파일은
 *    사유 코드로 남고, 그 사유가 있으면 `run.ts` 가 R06, R09 를 `pass` 로 주장하지 않는다.
 *    상한을 넘는 파일도 **앞부분까지는 읽어** 스캔한다 — 전량 회피보다 앞부분 스캔이 낫다.
 */
import type { RuleId } from '@alppuri/standards';

import type { TargetDocument } from '../documents.js';
import { escapePointerSegment, isRecord } from '../documents.js';
import type { Finding } from '../findings.js';
import { compareStrings, makeFinding } from '../findings.js';
import type { FileSource, ScanSkip, ScanSkipReason } from '../ports.js';
import { attemptFileAccess } from '../ports.js';
import type { ScanPattern } from '../scan-patterns.js';
import { countMatches } from '../scan-patterns.js';

export type { ScanPattern } from '../scan-patterns.js';
export type { ScanSkip } from '../ports.js';

export type PatternHit = {
  readonly path: string;
  readonly pointer: string;
  readonly patternId: string;
  readonly occurrences: number;
};

/**
 * 원문 스캔 상한. 이 크기를 넘는 파일은 **앞부분(이 크기)까지만** 읽어 스캔하고, 그 사실을
 * 사유 코드로 남긴다.
 *
 * 상한이 필요한 이유가 두 개다. (1) Node 최대 문자열은 512MiB 라 가중치 파일을 문자열로 만들면
 * `RangeError` 가 난다. (2) 상한이 없으면 GB 단위 파일이 전량 메모리에 올라간다. 약속된 UX 가
 * "모델 디렉토리를 그대로 검사"이므로 이 경로는 실제로 열린다.
 *
 * **전량 회피가 아니라 앞부분 스캔**인 이유: 크기만 부풀린 파일 하나로 R06, R09 를 완전히
 * 무력화할 수 있으면 상한 자체가 우회 통로가 된다. 앞부분이라도 보고, 못 본 뒤쪽은 사유 코드로
 * 드러낸다.
 */
export const SCAN_MAX_BYTES = 8 * 1024 * 1024;

/** 바이너리 판정에 들여다보는 앞부분 길이. 파일 전체를 훑지 않는다. */
const BINARY_PEEK_CHARS = 8 * 1024;

/**
 * 바이너리 판정 문턱(앞부분 중 NUL 비율).
 *
 * **NUL 유무가 아니라 비율**로 보는 이유: 유무로 판정하면 텍스트 파일 앞에 NUL 1바이트를 붙이는
 * 것만으로 R06, R09 를 통째로 빠져나간다. 진짜 가중치, 이미지 파일은 NUL 이 촘촘해 1% 문턱으로도
 * 걸러지지만, 1바이트 우회는 여기서 막힌다.
 */
const BINARY_NUL_RATIO = 0.01;

/**
 * 바이너리 판정의 **절대 개수 하한**. 비율만 두면 회피 통로가 그대로 남는다 —
 * 1% 는 NUL 1개당 100바이트를 요구하므로 **100바이트 미만 파일은 NUL 1개로 스킵**이고,
 * 20자 AWS 액세스 키와 14자 주민등록번호는 그 안에 여유롭게 들어간다. 시크릿을 잔파일로
 * 쪼개면 전량 회피다.
 *
 * 진짜 바이너리(가중치, 이미지)는 앞부분에만 NUL 이 수천 개라 이 하한에 영향받지 않는다.
 */
const BINARY_NUL_MIN = 8;

export type ScanOptions = {
  /** 원문 스캔 상한(바이트). 기본값은 `SCAN_MAX_BYTES`. */
  readonly maxBytes?: number;
};

/** NUL 문자. 소스에 제어 문자를 리터럴로 박지 않으려고 코드 값으로 만든다. */
const NUL = String.fromCharCode(0);

/**
 * 바이너리로 보이는 내용은 텍스트 패턴 검사 대상이 아니다. 앞부분만 보고 가르되 **비율과 절대
 * 개수를 함께** 요구한다 — 유무로 가르면 NUL 1바이트가 곧 검사 우회이고, 비율만 보면 소형 파일이
 * 같은 우회를 그대로 쓴다.
 */
export const looksBinary = (text: string): boolean => {
  const peek = text.slice(0, BINARY_PEEK_CHARS);
  const nuls = peek.split(NUL).length - 1;
  return nuls >= Math.max(BINARY_NUL_MIN, peek.length * BINARY_NUL_RATIO);
};

/** 문자열 하나에서 걸린 패턴들. */
export const matchPatterns = (
  patterns: readonly ScanPattern[],
  text: string,
): readonly { readonly patternId: string; readonly occurrences: number }[] =>
  patterns.flatMap((pattern) => {
    const occurrences = countMatches(pattern, text);
    return occurrences === 0 ? [] : [{ patternId: pattern.id, occurrences }];
  });

type Leaf = {
  readonly pointer: string;
  /** 검사 문자열. 키가 단서인 경우를 위해 `키=값` 으로 만든다. */
  readonly probe: string;
};

/** JSON 값에서 문자열 잎을 전부 모은다(키를 앞에 붙인 검사 문자열과 함께). */
export const stringLeaves = (value: unknown, pointer = '', key = ''): readonly Leaf[] => {
  if (typeof value === 'string') {
    return [{ pointer, probe: key === '' ? value : `${key}=${value}` }];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => stringLeaves(item, `${pointer}/${index}`, key));
  }
  if (!isRecord(value)) {
    return [];
  }
  return Object.keys(value)
    .sort()
    .flatMap((childKey) =>
      stringLeaves(value[childKey], `${pointer}/${escapePointerSegment(childKey)}`, childKey),
    );
};

const scanDocument = (
  document: TargetDocument,
  patterns: readonly ScanPattern[],
): readonly PatternHit[] =>
  stringLeaves(document.value).flatMap((leaf) =>
    matchPatterns(patterns, leaf.probe).map((hit) => ({
      path: document.path,
      pointer: leaf.pointer,
      patternId: hit.patternId,
      occurrences: hit.occurrences,
    })),
  );

/**
 * 원문 파일 1건의 스캔 입력. 두 축이 **독립**이다.
 * - `text`: 스캔한 내용(없으면 이 파일은 스캔하지 못했다).
 * - `reason`: 온전히 스캔하지 못한 사유(없으면 전량 스캔했다).
 *
 * 상한을 넘은 파일은 두 축이 **함께** 채워진다 — 앞부분은 스캔했고(`text`), 뒤쪽은 못 봤다
 * (`size_limit`). 그래야 앞부분의 검출은 fail 로 나오고 사각지대는 로그에 남는다.
 */
type RawSource = { readonly text: string | null; readonly reason: ScanSkipReason | null };

/**
 * 원문 파일 하나를 스캔 입력으로 바꾼다. **크기는 읽기 전에 본다** — read 이후에 판정하면
 * 건너뛸 파일도 일단 전량 문자열이 되므로 상한이 의미를 잃는다. 읽기는 언제나 `readPrefix` 로
 * 상한을 걸고, 실패(권한, 디코딩)는 그 파일의 사유가 된다(런은 계속 진행한다).
 */
const rawSource = (files: FileSource, path: string, maxBytes: number): RawSource => {
  const size = attemptFileAccess(() => files.stat(path).sizeBytes);
  if (!size.ok) {
    return { text: null, reason: size.reason };
  }
  const read = attemptFileAccess(() => files.readPrefix(path, maxBytes));
  if (!read.ok) {
    return { text: null, reason: read.reason };
  }
  if (looksBinary(read.value)) {
    return { text: null, reason: 'binary' };
  }
  return { text: read.value, reason: size.value > maxBytes ? 'size_limit' : null };
};

type RawEntry = {
  readonly path: string;
  readonly source: RawSource;
};

/** JSON 으로 읽히지 않은 파일(파싱 실패한 `.json` 포함) 전부. 경로 순이다. */
const rawEntries = (
  files: FileSource,
  documents: readonly TargetDocument[],
  options: ScanOptions,
): readonly RawEntry[] => {
  const parsedPaths = new Set(documents.map((document) => document.path));
  const maxBytes = options.maxBytes ?? SCAN_MAX_BYTES;
  return [...files.list()]
    .filter((path) => !parsedPaths.has(path))
    .sort(compareStrings)
    .map((path) => ({ path, source: rawSource(files, path, maxBytes) }));
};

/**
 * 원문 스캔에서 제외된 파일 목록(경로 순). 로그가 이것을 파일별 사유 코드로 싣는다 —
 * 해시는 남기고 "스캔하지 않았다"는 사실만 표기해 사각지대가 드러나게 한다.
 */
export const scanSkips = (
  files: FileSource,
  documents: readonly TargetDocument[],
  options: ScanOptions = {},
): readonly ScanSkip[] =>
  rawEntries(files, documents, options).flatMap((entry) => {
    const reason = entry.source.reason;
    return reason === null ? [] : [{ path: entry.path, reason }];
  });

/**
 * **파일 이름도 스캔 축이다.** 본문만 보면 `검사결과_900101-1234567.txt` 나
 * `AKIAIOSFODNN7EXAMPLE.md` 만 둔 대상이 `verdict: pass` 를 받는다. 한국 제조 현장에서 파일명에
 * 개인 식별 정보를 넣는 것은 오타가 아니라 흔한 관행이고, 그 값은 로그와 터미널에 영구 저장된다.
 *
 * 본문 읽기 성공 여부와 **무관**하다 — 이름은 목록만으로 얻으므로 크기 초과, 바이너리, 권한
 * 실패인 파일도 이 축은 빠져나가지 못한다.
 */
const scanPaths = (files: FileSource, patterns: readonly ScanPattern[]): readonly PatternHit[] =>
  [...files.list()].sort(compareStrings).flatMap((path) =>
    matchPatterns(patterns, path).map((hit) => ({
      path,
      pointer: '',
      patternId: hit.patternId,
      occurrences: hit.occurrences,
    })),
  );

/**
 * 같은 (path, pointer, patternId) 검출을 1건으로 합친다. 파일 **이름**과 **본문**에서 같은 패턴이
 * 걸리면 축이 둘일 뿐 검출은 하나다 — 나누어 두면 같은 자리에 건수만 다른 finding 2건이 남는다.
 */
const mergeHits = (hits: readonly PatternHit[]): readonly PatternHit[] => {
  const totals = new Map<string, PatternHit>();
  for (const hit of hits) {
    const key = `${hit.path}\u0000${hit.pointer}\u0000${hit.patternId}`;
    const found = totals.get(key);
    totals.set(
      key,
      found === undefined ? hit : { ...found, occurrences: found.occurrences + hit.occurrences },
    );
  }
  return [...totals.values()];
};

/**
 * 대상 전체를 훑는다. 축이 셋이다 — 파싱된 JSON 은 문자열 잎으로, 나머지 파일(파싱 실패한 `.json`
 * 포함)은 원문으로, 그리고 **모든 파일의 이름**을 본다. 어느 쪽으로도 검사를 빠져나가는 값이
 * 없어야 한다. 결과는 (path, pointer, patternId) 순으로 정렬되어 있다.
 */
export const scanTarget = (
  files: FileSource,
  documents: readonly TargetDocument[],
  patterns: readonly ScanPattern[],
  options: ScanOptions = {},
): readonly PatternHit[] => {
  const hits = [
    ...scanPaths(files, patterns),
    ...[...documents]
      .sort((left, right) => compareStrings(left.path, right.path))
      .flatMap((document) => scanDocument(document, patterns)),
    ...rawEntries(files, documents, options).flatMap((entry) => {
      const text = entry.source.text;
      return text === null
        ? []
        : matchPatterns(patterns, text).map((hit) => ({
            path: entry.path,
            pointer: '',
            patternId: hit.patternId,
            occurrences: hit.occurrences,
          }));
    }),
  ];
  return [...mergeHits(hits)].sort(
    (left, right) =>
      compareStrings(left.path, right.path) ||
      compareStrings(left.pointer, right.pointer) ||
      compareStrings(left.patternId, right.patternId),
  );
};

/**
 * 패턴 집합 하나를 규칙 하나에 묶어 검사기를 만든다. R06 과 R09 의 차이가 이 인자 두 개뿐이다.
 * finding 에 실리는 것은 (경로, pointer, 패턴 id, 건수)이고 **검출된 값은 실리지 않는다**.
 */
export const patternCheck =
  (ruleId: RuleId, patterns: readonly ScanPattern[]) =>
  (
    files: FileSource,
    documents: readonly TargetDocument[],
    options: ScanOptions = {},
  ): readonly Finding[] =>
    scanTarget(files, documents, patterns, options).map((hit) =>
      makeFinding(ruleId, 'fail', {
        path: hit.path,
        pointer: hit.pointer,
        detail: { kind: 'pattern-match', patternId: hit.patternId, occurrences: hit.occurrences },
      }),
    );
