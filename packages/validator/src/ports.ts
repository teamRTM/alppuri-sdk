// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 외부 접근 포트 — 이 패키지가 바깥과 닿는 지점 전부.
 *
 * 검사기 본문은 파일시스템도 네트워크도 모른다. 검사 대상 파일은 `FileSource` 로,
 * 외부 보안 스캐너는 `ScannerPort` 로 **주입**받는다. 그래서 단위 테스트는 메모리 맵만으로
 * 전 규칙을 돌릴 수 있고, 오프라인 단위 런에 skip 이 생기지 않는다.
 *
 * 포트를 실제 자원에 잇는 구현은 `src/adapters/**` 하나뿐이다(그것만 `node:fs` 를 만진다).
 */

/** 검사 대상 파일 1건의 메타데이터. **본문은 담지 않는다**(로그에 원문이 새지 않게 한다). */
export type FileMeta = {
  /** 검사 대상 루트 기준 상대 경로(POSIX 구분자). */
  readonly path: string;
  readonly sizeBytes: number;
  /** 소문자 hex SHA-256. 결과 로그의 재현성 좌표다. */
  readonly sha256: string;
};

/**
 * 검사 대상 파일 접근 포트.
 *
 * `read` 는 utf8 문자열을 준다. 대상 밖 경로(`..`, 절대 경로)는 구현이 거부해야 한다 —
 * 경로는 사용자 입력에서 오므로 여기가 경계다.
 *
 * **읽기 상한은 이 포트가 집행한다.** 상한을 검사기마다 걸면 걸지 않은 검사기가 그대로 남아
 * (W17, R12 처럼) 크기 가드를 통째로 빠져나간다. 구현은 상한을 넘는 `read` 를
 * `FileAccessError('size_limit')` 으로 거부하고, 앞부분만 필요한 호출자에게 `readPrefix` 를 준다.
 */
export type FileSource = {
  /** 검사 대상 파일의 상대 경로 목록. 정렬은 호출자가 보장하지 않는다. */
  readonly list: () => readonly string[];
  readonly read: (path: string) => string;
  /** 앞부분 `maxBytes` 바이트만 읽는다. 구현은 자기 읽기 상한으로 한 번 더 조인다. */
  readonly readPrefix: (path: string, maxBytes: number) => string;
  readonly stat: (path: string) => FileMeta;
};

/**
 * 원문 스캔에서 파일이 제외(또는 부분 스캔)된 사유. 세 갈래다.
 * - `size_limit`: 상한을 넘어 앞부분까지만 봤다.
 * - `binary`: 바이너리로 보여 텍스트 패턴 검사 대상이 아니다.
 * - `read_failed`: 읽지 못했다(권한, 디코딩 실패 등).
 *
 * 로그의 파일 항목이 이 코드를 싣는다 — 해시는 남기고 "온전히 스캔하지 않았다"는 사실을 드러낸다.
 * 그리고 이 사유가 하나라도 있으면 원문 스캔에 의존하는 규칙(R06, R09)은 `pass` 를 주장하지 않는다.
 */
export const SCAN_SKIP_REASONS = ['size_limit', 'binary', 'read_failed'] as const;

export type ScanSkipReason = (typeof SCAN_SKIP_REASONS)[number];

/** 파일 1건의 스캔 제외(또는 부분 스캔) 사유. 로그와 판정이 같은 값을 본다. */
export type ScanSkip = {
  readonly path: string;
  readonly reason: ScanSkipReason;
};

/** 스캐너 심각도. 로그 스키마의 `enum` 이 이 배열에서 나온다(두 벌이 어긋나지 않게 한다). */
export const SCAN_SEVERITIES = ['low', 'medium', 'high'] as const;

export type ScanSeverity = (typeof SCAN_SEVERITIES)[number];

/** 외부 스캐너가 낸 검출 1건. 검출된 값이 아니라 코드와 경로만 담는다. */
export type ScanFinding = {
  readonly path: string;
  /** 스캐너 고유 사유 코드(예: `PICKLE_REDUCE_CALL`). */
  readonly code: string;
  readonly severity: ScanSeverity;
};

/**
 * malware, pickle 스캔 포트(R10).
 *
 * 주입되지 않으면 R10 은 판정하지 않고 `server_only` 로 로그에 남는다 — 로컬 SDK 가
 * "스캔했다"고 위장하지 않게 하는 것이 이 포트의 존재 이유다.
 */
export type ScannerPort = {
  readonly scan: (paths: readonly string[]) => readonly ScanFinding[];
};

/** 파일 접근 실패 사유. 메시지에 파일 본문을 담지 않고 사유와 경로만 남긴다. */
export type FileAccessErrorCode =
  'path_rejected' | 'not_found' | 'not_a_file' | 'read_failed' | 'size_limit';

export class FileAccessError extends Error {
  readonly code: FileAccessErrorCode;

  constructor(code: FileAccessErrorCode, relativePath: string) {
    super(`${code}: ${relativePath}`);
    this.name = 'FileAccessError';
    this.code = code;
  }
}

/** 파일 접근 실패를 스캔 스킵 사유로 옮긴다. 크기 상한만 따로 남기고 나머지는 `read_failed` 다. */
export const scanSkipReasonOf = (error: unknown): ScanSkipReason =>
  error instanceof FileAccessError && error.code === 'size_limit' ? 'size_limit' : 'read_failed';

export type FileAttempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: ScanSkipReason };

/**
 * 파일 접근을 **값으로** 받는다. 실패는 예외가 아니라 그 파일의 스킵 사유가 된다.
 *
 * 계약이 둘이다. (1) 파일 1건의 실패로 런 전체를 죽이지 않는다 — 권한 없는 파일 하나 때문에
 * 로그가 아예 생성되지 않으면 사용자는 아무 판정도 못 받는다. (2) 실패를 조용히 삼키지도 않는다 —
 * 사유는 로그의 파일 항목에 남고, 그 파일은 R06, R09 의 `server_only` 승격 대상이 된다.
 * 원 예외의 메시지는 버린다(엔진 메시지에는 절대 경로가 들어 있다).
 */
export const attemptFileAccess = <T>(action: () => T): FileAttempt<T> => {
  try {
    return { ok: true, value: action() };
  } catch (error: unknown) {
    return { ok: false, reason: scanSkipReasonOf(error) };
  }
};
