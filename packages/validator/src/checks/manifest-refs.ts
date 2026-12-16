// SPDX-License-Identifier: AGPL-3.0-only
/**
 * M02 — 선언이 가리키는 파일이 트리에 있는가.
 *
 * 대상은 **문법(M01)을 통과한 v0 선언 1건**이다. 문법이 깨진 선언의 경로 필드는 믿을 수 없어
 * 보지 않는다(같은 원인을 두 규칙이 말하지 않게 한다).
 *
 * - `examples[].input`, `examples[].expect`, `run.build` 는 정확한 경로다.
 * - `data.files` 는 경로 또는 glob 이고 **1개 이상** 잡혀야 한다. glob 은 세그먼트 안의 `*` 와
 *   `?` 만 받는다(`**` 는 한 세그먼트의 `*` 와 같다). 정규식으로 옮기지 않고 선형 대조기로 본다 —
 *   업로더가 쓴 패턴이 정규식 역추적으로 게이트를 붙잡지 못하게 한다.
 * - **glob 대조의 총 작업량에 예산이 있다**(`GLOB_STEP_BUDGET`). 비용은 (패턴 수) x (트리 경로 수)
 *   x (세그먼트 대조)이고 업로더가 셋 다 고른다. 문법(M01)이 패턴을 128자, `*` 4개로 묶고, 같은
 *   패턴은 한 번만 대조하며, 세그먼트 수가 같은 경로만 본다. 그래도 예산을 넘으면 남은 glob 참조는
 *   **`server_only`** 다 — 통과(pass)로도 부재(fail)로도 접지 않는다(판정하지 못한 것이다).
 *
 * 실패 finding 의 `path` 는 **없는 경로(또는 패턴)** 이고 `pointer` 는 선언 안의 그 필드 위치다.
 */
import type { TargetDocument } from '../documents.js';
import { isRecord, joinPointer } from '../documents.js';
import type { Finding } from '../findings.js';
import { makeFinding } from '../findings.js';

/** 선언 안 참조 1건. */
type Reference = {
  readonly pointer: string;
  readonly field: string;
  readonly path: string;
  readonly glob: boolean;
};

/** `./a/b` 와 `a/b` 는 같은 경로다. */
const normalize = (path: string): string => (path.startsWith('./') ? path.slice(2) : path);

const exampleReferences = (examples: unknown): readonly Reference[] =>
  Array.isArray(examples)
    ? examples.flatMap((example, index) =>
        isRecord(example)
          ? (['input', 'expect'] as const).flatMap((key) => {
              const value = example[key];
              return typeof value === 'string'
                ? [
                    {
                      pointer: joinPointer('', 'examples', index, key),
                      field: `examples.${key}`,
                      path: value,
                      glob: false,
                    },
                  ]
                : [];
            })
          : [],
      )
    : [];

const dataReferences = (data: unknown): readonly Reference[] => {
  const files = isRecord(data) ? data.files : undefined;
  if (typeof files === 'string') {
    return [{ pointer: '/data/files', field: 'data.files', path: files, glob: true }];
  }
  return Array.isArray(files)
    ? files.flatMap((file, index) =>
        typeof file === 'string'
          ? [
              {
                pointer: joinPointer('', 'data', 'files', index),
                field: 'data.files',
                path: file,
                glob: true,
              },
            ]
          : [],
      )
    : [];
};

const runReferences = (run: unknown): readonly Reference[] => {
  const build = isRecord(run) ? run.build : undefined;
  return typeof build === 'string'
    ? [{ pointer: '/run/build', field: 'run.build', path: build, glob: false }]
    : [];
};

/** 선언 1건이 가리키는 파일 참조 전부(선언 순서). */
export const manifestReferences = (value: unknown): readonly Reference[] => {
  if (!isRecord(value)) {
    return [];
  }
  return [
    ...exampleReferences(value.examples),
    ...dataReferences(value.data),
    ...runReferences(value.run),
  ];
};

/** glob 대조 한 번의 총 비교 step 상한(요청당). 넘으면 남은 glob 참조는 `server_only` 다. */
export const GLOB_STEP_BUDGET = 10_000_000;

/** 대조 결과와 쓴 step. `undefined` 는 허용량을 다 썼다는 뜻이다(결과를 모른다). */
type Metered = { readonly matched: boolean; readonly steps: number } | undefined;

/**
 * 세그먼트 1칸의 wildcard 대조(`*` = 0자 이상, `?` = 1자). 고전 two-pointer 대조라
 * 최악 O(패턴 × 이름)이고 역추적이 폭발하지 않는다. 비교 1회를 step 1 로 세고 허용량을 넘으면 멈춘다.
 */
const matchSegmentMetered = (pattern: string, name: string, allowance: number): Metered => {
  let p = 0;
  let n = 0;
  let star = -1;
  let resume = 0;
  let steps = 1;
  while (n < name.length) {
    steps += 1;
    if (steps > allowance) {
      return undefined;
    }
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === name[n])) {
      p += 1;
      n += 1;
    } else if (p < pattern.length && pattern[p] === '*') {
      star = p;
      resume = n;
      p += 1;
    } else if (star >= 0) {
      p = star + 1;
      resume += 1;
      n = resume;
    } else {
      return { matched: false, steps };
    }
  }
  while (p < pattern.length && pattern[p] === '*') {
    p += 1;
  }
  return steps > allowance ? undefined : { matched: p === pattern.length, steps };
};

export const matchSegment = (pattern: string, name: string): boolean =>
  matchSegmentMetered(pattern, name, Number.POSITIVE_INFINITY)?.matched === true;

/** 패턴 세그먼트(`**` 는 `*` 로 접었다)와 경로 세그먼트를 칸마다 대조한다. 길이는 같아야 한다. */
const matchSegmentsMetered = (
  patternSegments: readonly string[],
  pathSegments: readonly string[],
  allowance: number,
): Metered => {
  let steps = 0;
  for (const [index, segment] of patternSegments.entries()) {
    const result = matchSegmentMetered(segment, pathSegments[index] ?? '', allowance - steps);
    if (result === undefined) {
      return undefined;
    }
    steps += result.steps;
    if (!result.matched) {
      return { matched: false, steps };
    }
  }
  return { matched: true, steps };
};

const patternSegmentsOf = (pattern: string): readonly string[] =>
  normalize(pattern)
    .split('/')
    .map((segment) => segment.replaceAll('**', '*'));

/** 경로 glob 대조. 세그먼트 수가 같아야 하고(`*` 는 `/` 를 넘지 않는다) 칸마다 대조한다. */
export const matchGlob = (pattern: string, path: string): boolean => {
  const patternSegments = patternSegmentsOf(pattern);
  const pathSegments = path.split('/');
  return (
    patternSegments.length === pathSegments.length &&
    matchSegmentsMetered(patternSegments, pathSegments, Number.POSITIVE_INFINITY)?.matched === true
  );
};

/** 트리 경로를 세그먼트 수로 묶는다 — glob 은 세그먼트 수가 같은 경로만 잡을 수 있다. */
const bucketBySegments = (paths: ReadonlySet<string>): ReadonlyMap<number, readonly string[][]> => {
  // 지역에서 만드는 표라 push 로 채운다 — 경로마다 배열을 복사하면 한 칸에 몰린 트리에서 이차다.
  const buckets = new Map<number, string[][]>();
  for (const path of paths) {
    const segments = path.split('/');
    const bucket = buckets.get(segments.length);
    if (bucket === undefined) {
      buckets.set(segments.length, [segments]);
    } else {
      bucket.push(segments);
    }
  }
  return buckets;
};

/** glob 1개가 트리에서 하나라도 잡는가. `undefined` 는 허용량 안에서 답하지 못했다는 뜻이다. */
const globResolvesMetered = (
  pattern: string,
  buckets: ReadonlyMap<number, readonly string[][]>,
  allowance: number,
): Metered => {
  const patternSegments = patternSegmentsOf(pattern);
  let steps = 0;
  for (const pathSegments of buckets.get(patternSegments.length) ?? []) {
    const result = matchSegmentsMetered(patternSegments, pathSegments, allowance - steps);
    if (result === undefined) {
      return undefined;
    }
    steps += result.steps;
    if (result.matched) {
      return { matched: true, steps };
    }
  }
  return { matched: false, steps };
};

type Resolution = 'found' | 'missing' | 'unjudged';

/**
 * glob 패턴들을 한 번씩(dedupe) 예산 안에서 해석한다. 예산을 다 쓰면 그 뒤 패턴은 전부 `unjudged` 다.
 */
const resolveGlobs = (
  patterns: readonly string[],
  tree: ReadonlySet<string>,
  budget: number,
): ReadonlyMap<string, Resolution> => {
  const buckets = bucketBySegments(tree);
  const resolved = new Map<string, Resolution>();
  let remaining = budget;
  for (const pattern of new Set(patterns)) {
    const result = remaining > 0 ? globResolvesMetered(pattern, buckets, remaining) : undefined;
    remaining = result === undefined ? 0 : remaining - result.steps;
    resolved.set(pattern, result === undefined ? 'unjudged' : result.matched ? 'found' : 'missing');
  }
  return resolved;
};

/** wildcard 가 있는 glob 인가. 없으면 정확한 경로와 같다 — 트리를 훑지 않는다. */
const isWildcard = (reference: Reference): boolean =>
  reference.glob && (reference.path.includes('*') || reference.path.includes('?'));

const resolutionOf = (
  reference: Reference,
  tree: ReadonlySet<string>,
  globs: ReadonlyMap<string, Resolution>,
): Resolution => {
  const target = normalize(reference.path);
  if (tree.has(target)) {
    return 'found';
  }
  return isWildcard(reference) ? (globs.get(target) ?? 'unjudged') : 'missing';
};

const findingOf = (reference: Reference, resolution: Resolution): readonly Finding[] => {
  if (resolution === 'found') {
    return [];
  }
  return resolution === 'missing'
    ? [
        makeFinding('M02', 'fail', {
          path: reference.path,
          pointer: reference.pointer,
          detail: { kind: 'referenced-file-missing', field: reference.field },
        }),
      ]
    : [makeFinding('M02', 'server_only', { path: reference.path, pointer: reference.pointer })];
};

/**
 * M02 판정. `document` 는 문법을 통과한 v0 선언이어야 한다(없으면 빈 배열). `budget` 은 glob 대조의
 * 총 step 상한이고 테스트만 바꾼다.
 */
export const checkManifestRefs = (
  document: TargetDocument | undefined,
  paths: readonly string[],
  budget: number = GLOB_STEP_BUDGET,
): readonly Finding[] => {
  if (document === undefined) {
    return [];
  }
  const tree = new Set(paths);
  const references = manifestReferences(document.value);
  const globs = resolveGlobs(
    references
      .filter((reference) => isWildcard(reference) && !tree.has(normalize(reference.path)))
      .map((reference) => normalize(reference.path)),
    tree,
    budget,
  );
  return references.flatMap((reference) =>
    findingOf(reference, resolutionOf(reference, tree, globs)),
  );
};
