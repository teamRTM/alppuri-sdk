// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Node 파일시스템 `FileSource` 어댑터 — **`src/` 안에서 `node:fs` 를 만지는 유일한 파일이다.**
 *
 * 검사기 본문이 파일시스템을 모르게 유지하는 것이 이 격리의 목적이다(단위 런은 메모리 맵만으로
 * 전 규칙을 돈다). 그 경계가 실제로 지켜지는지는 `test/boundary.test.ts` 가 확인한다.
 *
 * 여기가 경계이므로 세 가지를 지킨다.
 * 1. **대상 밖 경로를 거부한다.** 경로는 사용자 입력에서 온다. `..`, 절대 경로, 그리고 심볼릭
 *    링크로 실제 해석 결과가 루트 밖으로 나가는 경우까지 사유 코드로 거부한다. 문자열 연산만으로는
 *    링크를 볼 수 없으므로 **실경로(`realpathSync`)로 다시 대조**하고, 정규 파일만 읽는다.
 * 2. **엔진 예외를 그대로 올리지 않는다.** Node fs 오류 메시지에는 절대 경로가 들어 있다.
 *    실패를 값으로 받아 전용 예외로 감싸고(사유 코드 + 대상 기준 상대 경로만) chain 을 끊는다.
 * 3. **제외 목록은 목록 조회뿐 아니라 읽기에도 적용한다.** 기본 제외 목록(VCS 메타, 의존성, 빌드
 *    산출물)을 데이터로 두고, `list` 가 내주지 않는 경로는 `read`, `stat` 도 거부한다 — 한쪽에만
 *    걸면 `.git/config`(자격증명이 들어 있는 파일)를 이름으로 직접 지목해 읽을 수 있다.
 * 4. **읽기 상한도 여기서 집행한다.** 검사기마다 크기 가드를 걸면 걸지 않은 검사기가 남아 상한을
 *    통째로 빠져나간다(그 자리에서 2MB 문서를 전량 읽고 판정한다). 경계 하나에서 막으면 모든
 *    reader 가 코드를 고치지 않고 상한을 받는다.
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { FileMeta, FileSource } from '../ports.js';
import { FileAccessError } from '../ports.js';

/**
 * 검사 대상에서 항상 빼는 디렉토리 이름. VCS 메타, 의존성, 빌드 산출물, 캐시.
 *
 * 이 목록은 **검사 시야**(findings)만 정한다. 보고서 tree 해시의 봉인 범위는 따로다
 * (`@alppuri/attestation-core` 의 `TREE_EXCLUDED_DIRECTORIES`, VCS 메타만) — 봉인 제외는 이 목록의
 * 부분집합이어서, 검사기가 보지 않는 디렉토리 아래도 서명 뒤 바꾸면 verify 가 잡는다.
 */
export const EXCLUDED_DIRECTORIES: readonly string[] = [
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.venv',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.next',
];

/**
 * 한 번에 읽어 문자열로 만드는 최대 바이트. 이 상한을 넘는 `read` 는 `size_limit` 으로 거부하고,
 * 앞부분만 필요한 호출자는 `readPrefix` 를 쓴다. 원문 스캔 상한과 같은 값을 기본으로 둔다.
 */
export const READ_MAX_BYTES = 8 * 1024 * 1024;

export type NodeFileSourceOptions = {
  /** 추가로 제외할 디렉토리 이름. 기본 목록에 더해진다. */
  readonly excludeDirectories?: readonly string[];
  /** 읽기 상한(바이트). 미주입이면 `READ_MAX_BYTES`. 경계 검증을 위해 주입 가능하다. */
  readonly maxReadBytes?: number;
};

/** 대상 밖을 가리키는 상대 경로 표기. */
const TRAVERSAL = /(^|\/)\.\.(\/|$)/;

const toPosix = (value: string): string => value.split(sep).join('/');

/** 실패를 예외가 아니라 값으로 받는다 — cause chain 을 잇지 않기 위한 형태다. */
const attempt = <T>(
  action: () => T,
): { readonly ok: true; readonly value: T } | { readonly ok: false } => {
  try {
    return { ok: true, value: action() };
  } catch {
    return { ok: false };
  }
};

/** 절대 경로가 루트 **안**을 가리키는가. 루트 자신(빈 상대 경로)은 파일이 아니므로 거부다. */
const isInside = (root: string, absolute: string): boolean => {
  const inside = relative(root, absolute);
  return inside.length > 0 && !isAbsolute(inside) && !TRAVERSAL.test(toPosix(inside));
};

/** 경로 세그먼트 중 하나라도 제외 목록에 있으면 검사 대상이 아니다. */
const hasExcludedSegment = (relativePath: string, excluded: ReadonlySet<string>): boolean =>
  toPosix(relativePath)
    .split('/')
    .some((segment) => excluded.has(segment));

type ResolveTarget = {
  readonly root: string;
  /** 링크를 다 푼 루트. 실경로 대조의 기준이다. */
  readonly realRoot: string;
  readonly excluded: ReadonlySet<string>;
};

/**
 * 상대 경로를 루트 안의 절대 경로로 바꾼다. 대상 밖으로 나가면 `path_rejected` 다.
 *
 * 관문이 네 개다: (1) 경로 표기(`..`, 절대 경로, 빈 문자열), (2) 제외 목록 세그먼트,
 * (3) 문자열 해석 결과가 루트 안인지, (4) **실경로**가 루트 안이고 제외 목록을 지나지 않는지.
 * (4)가 없으면 루트 안에 둔 심볼릭 링크 하나로 파일시스템 어디든 읽을 수 있다.
 * 존재하지 않는 경로는 실경로를 못 구하므로 여기서 통과시키고 뒤에서 `not_found` 로 가린다.
 */
const resolveInside = (target: ResolveTarget, relativePath: string): string => {
  const rejected = (): never => {
    throw new FileAccessError('path_rejected', relativePath);
  };
  if (
    relativePath.length === 0 ||
    isAbsolute(relativePath) ||
    TRAVERSAL.test(toPosix(relativePath)) ||
    hasExcludedSegment(relativePath, target.excluded)
  ) {
    return rejected();
  }
  const absolute = resolve(target.root, relativePath);
  if (!isInside(target.root, absolute)) {
    return rejected();
  }
  const real = attempt(() => realpathSync(absolute));
  if (
    real.ok &&
    (!isInside(target.realRoot, real.value) ||
      hasExcludedSegment(relative(target.realRoot, real.value), target.excluded))
  ) {
    return rejected();
  }
  return absolute;
};

/** 해시를 나눠 먹이는 조각 크기. 파일 크기와 무관하게 메모리 사용을 이 값으로 묶는다. */
const HASH_CHUNK_BYTES = 64 * 1024;

/**
 * 파일 크기와 SHA-256. **전량을 메모리에 올리지 않는다** — 가중치 파일(수 GB)이 있는 모델
 * 디렉토리를 그대로 검사하는 것이 약속된 UX 이므로, 해시 하나 때문에 프로세스가 죽으면 안 된다.
 *
 * `createReadStream` 대신 `readSync` 루프를 쓰는 이유: `FileSource` 는 동기 포트라 스트림 이벤트를
 * 기다릴 수 없다. 조각 단위로 읽어 해시에 먹이는 것이 같은 효과를 낸다(값은 한 번에 해시한 것과 같다).
 */
const digestFile = (
  descriptor: number,
): { readonly sizeBytes: number; readonly sha256: string } => {
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(HASH_CHUNK_BYTES);
  let sizeBytes = 0;
  let read = readSync(descriptor, buffer, 0, HASH_CHUNK_BYTES, null);
  while (read > 0) {
    hash.update(buffer.subarray(0, read));
    sizeBytes += read;
    read = readSync(descriptor, buffer, 0, HASH_CHUNK_BYTES, null);
  }
  return { sizeBytes, sha256: hash.digest('hex') };
};

/**
 * utf8 디코딩. **`attempt` 안에서 부른다** — Node 최대 문자열은 512MiB 이고 그보다 큰 파일에서
 * `RangeError` 가 난다. 그 예외를 그대로 올리면 CLI 가 스택과 함께 죽고 exit code 계약이 깨진다.
 */
export const decodeUtf8 = (bytes: Buffer, relativePath: string): string => {
  const text = attempt(() => bytes.toString('utf8'));
  if (!text.ok) {
    throw new FileAccessError('read_failed', relativePath);
  }
  return text.value;
};

/** 검사 대상 파일 목록. 제외 디렉토리 아래는 내려가지 않는다. */
const listFiles = (root: string, excluded: ReadonlySet<string>): readonly string[] => {
  const walk = (directory: string, prefix: string): readonly string[] => {
    const entries = attempt(() => readdirSync(directory, { withFileTypes: true }));
    if (!entries.ok) {
      return [];
    }
    return entries.value.flatMap((entry) => {
      // 심볼릭 링크는 목록에 넣지 않는다 — 실제 대상이 루트 밖일 수 있고, 같은 파일이 두 경로로
      // 두 번 검사되면 로그의 파일 목록이 사실과 달라진다.
      if (entry.isSymbolicLink()) {
        return [];
      }
      if (entry.isDirectory()) {
        return excluded.has(entry.name)
          ? []
          : walk(join(directory, entry.name), `${prefix}${entry.name}/`);
      }
      return entry.isFile() ? [`${prefix}${entry.name}`] : [];
    });
  };
  return [...walk(root, '')].sort();
};

/**
 * 대상 디렉토리를 읽는 `FileSource`. 루트가 없거나 디렉토리가 아니면 여기서 바로 거부한다.
 */
export const nodeFileSource = (root: string, options: NodeFileSourceOptions = {}): FileSource => {
  const absoluteRoot = resolve(root);
  // 루트도 링크를 풀어 잡는다 — 실경로 대조의 기준이 링크된 경로면 대조가 무의미해진다.
  const realRoot = attempt(() => realpathSync(absoluteRoot));
  if (!realRoot.ok) {
    throw new FileAccessError('not_found', '');
  }
  if (statSync(realRoot.value, { throwIfNoEntry: false })?.isDirectory() !== true) {
    throw new FileAccessError('not_a_file', '');
  }
  const excluded = new Set([...EXCLUDED_DIRECTORIES, ...(options.excludeDirectories ?? [])]);
  const target: ResolveTarget = { root: absoluteRoot, realRoot: realRoot.value, excluded };
  const readLimit = options.maxReadBytes ?? READ_MAX_BYTES;

  /** 관문을 다 지난 절대 경로와 크기. 정규 파일이 아니면 여기서 사유 코드로 끝난다. */
  const fileEntry = (relativePath: string): { absolute: string; sizeBytes: number } => {
    const absolute = resolveInside(target, relativePath);
    // `lstat` 이라 링크를 따라가지 않는다 — 정규 파일만 열고 링크, fifo, device 는 거부한다.
    const entry = lstatSync(absolute, { throwIfNoEntry: false });
    if (entry === undefined) {
      throw new FileAccessError('not_found', relativePath);
    }
    if (!entry.isFile()) {
      throw new FileAccessError('not_a_file', relativePath);
    }
    return { absolute, sizeBytes: entry.size };
  };

  const bytesOf = (relativePath: string): Buffer => {
    // 관문은 `attempt` **밖**에서 지난다 — 안에 넣으면 path_rejected, not_found 사유가
    // read_failed 로 뭉개져 어느 관문에서 걸렸는지 알 수 없게 된다.
    const entry = fileEntry(relativePath);
    // 크기는 **읽기 전에** 본다. 읽고 나서 자르면 상한이 메모리를 막지 못한다.
    if (entry.sizeBytes > readLimit) {
      throw new FileAccessError('size_limit', relativePath);
    }
    const contents = attempt(() => readFileSync(entry.absolute));
    if (!contents.ok) {
      throw new FileAccessError('read_failed', relativePath);
    }
    return contents.value;
  };

  /**
   * 앞부분만 읽는다. 요청한 크기와 이 어댑터의 상한 중 **작은 쪽**까지만 읽으므로, 호출자가 큰
   * 값을 넘겨도 전량 적재가 되지 않는다. utf8 경계에서 잘린 마지막 문자는 대체 문자가 되고,
   * 패턴 검사에는 영향이 없다(잘린 자리에 걸친 검출은 애초에 사각지대로 표기된다).
   */
  const prefixOf = (relativePath: string, maxBytes: number): Buffer => {
    const entry = fileEntry(relativePath);
    const wanted = Math.max(0, Math.min(maxBytes, readLimit, entry.sizeBytes));
    const read = attempt(() => {
      const buffer = Buffer.alloc(wanted);
      const descriptor = openSync(entry.absolute, 'r');
      try {
        return buffer.subarray(0, readSync(descriptor, buffer, 0, wanted, 0));
      } finally {
        closeSync(descriptor);
      }
    });
    if (!read.ok) {
      throw new FileAccessError('read_failed', relativePath);
    }
    return read.value;
  };

  /**
   * 크기와 해시. 검사 대상 파일 하나를 여러 규칙이 여러 번 물어보므로(스캔 제외 판정, 로그 조립)
   * 한 번 구한 값을 이 인스턴스에서 재사용한다 — **한 번의 검사 실행 동안 대상은 불변**이라고 본다.
   * 재사용이 없으면 가중치 파일을 규칙마다 다시 해시하게 된다.
   */
  const metaCache = new Map<string, FileMeta>();

  const metaOf = (relativePath: string): FileMeta => {
    const cached = metaCache.get(relativePath);
    if (cached !== undefined) {
      return cached;
    }
    const absolute = fileEntry(relativePath).absolute;
    const digest = attempt(() => {
      const descriptor = openSync(absolute, 'r');
      try {
        return digestFile(descriptor);
      } finally {
        closeSync(descriptor);
      }
    });
    if (!digest.ok) {
      throw new FileAccessError('read_failed', relativePath);
    }
    const meta: FileMeta = { path: relativePath, ...digest.value };
    metaCache.set(relativePath, meta);
    return meta;
  };

  return {
    list: (): readonly string[] => listFiles(realRoot.value, excluded),
    read: (path: string): string => decodeUtf8(bytesOf(path), path),
    readPrefix: (path: string, maxBytes: number): string =>
      decodeUtf8(prefixOf(path, maxBytes), path),
    stat: metaOf,
  };
};
