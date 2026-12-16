// SPDX-License-Identifier: AGPL-3.0-only
/**
 * CLI 와 Node 파일시스템 어댑터.
 *
 * 세 축을 본다.
 * 1. **exit code 3종** — reject 1, warn 만이거나 통과 0, 인자 누락이나 없는 경로 2.
 * 2. **문구가 카탈로그에서 온다** — 출력에 나온 사유 줄이 `RULES` 의 `messageKo` 와 일치하고,
 *    `src/cli.ts` 소스에는 어떤 규칙의 사유 문구도 리터럴로 박혀 있지 않다.
 * 3. **경로 경계** — 어댑터가 대상 밖 경로(`..`, 절대 경로)를 사유 코드로 거부하고, 예외
 *    메시지에 절대 경로나 파일 본문이 새지 않는다.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TREE_EXCLUDED_DIRECTORIES } from '@alppuri/attestation-core';
import { RULES } from '@alppuri/standards';
import { afterAll, describe, expect, it } from 'vitest';

import {
  decodeUtf8,
  EXCLUDED_DIRECTORIES,
  nodeFileSource,
} from '../src/adapters/node-file-source.js';
import {
  CLI_EXIT_CODES,
  escapeControlCharacters,
  formatSummary,
  parseArgs,
  runCli,
} from '../src/cli.js';
import type { CliDeps } from '../src/cli.js';
import { validationLogViolations } from '../src/log-format.js';
import { FileAccessError } from '../src/ports.js';
import { runValidation } from '../src/run.js';
import { readFixtureText } from './fixture-corpus.js';

const roots: string[] = [];

/** 임시 대상 디렉토리. 실제 파일시스템을 쓰는 것은 어댑터 검증에 필요한 최소 범위다. */
const makeRoot = (entries: Readonly<Record<string, string>>): string => {
  const root = mkdtempSync(join(tmpdir(), 'alppuri-validate-'));
  roots.push(root);
  for (const [relativePath, contents] of Object.entries(entries)) {
    const slash = relativePath.lastIndexOf('/');
    if (slash !== -1) {
      mkdirSync(join(root, relativePath.slice(0, slash)), { recursive: true });
    }
    writeFileSync(join(root, relativePath), contents, 'utf8');
  }
  return root;
};

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

type Capture = {
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly deps: CliDeps;
};

const capture = (): Capture => {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    deps: {
      createFileSource: (root: string) => nodeFileSource(root),
      write: (text: string) => out.push(text),
      writeError: (text: string) => err.push(text),
    },
  };
};

/** 루트 밖(또는 제외 디렉토리) 파일에만 심는 표식. 반환값이나 오류에 나타나면 유출이다. */
const OUTSIDE_SENTINEL = 'FAKE-DO-NOT-USE-OUTSIDE-ROOT-0000';

const thrownBy = (action: () => unknown): unknown => {
  try {
    action();
    return null;
  } catch (error: unknown) {
    return error;
  }
};

/** 던져진 `FileAccessError` 의 사유 코드. 다른 예외나 성공이면 그것이 드러나게 문자열로 낸다. */
const codeOf = (action: () => unknown): string => {
  const thrown = thrownBy(action);
  return thrown instanceof FileAccessError ? thrown.code : `not-rejected:${String(thrown)}`;
};

const messageOf = (action: () => unknown): string => {
  const thrown = thrownBy(action);
  return thrown instanceof Error ? thrown.message : String(thrown);
};

const CLEAN_TARGET = {
  'manifest.json': readFixtureText('valid/model-manifest.full.json'),
};

const REJECT_TARGET = {
  'manifest.json': readFixtureText('invalid/R06/model-manifest.embedded-secret.json'),
};

/** 참고(info) 실패만 있는 대상 — 강등된 표준 규칙(W13, W18)만 걸린다. */
const INFO_TARGET = {
  'manifest.json': readFixtureText('valid/model-manifest.minimal.json'),
};

describe('CLI exit code', () => {
  it('reject 가 있으면 1 이다', () => {
    const { out, deps } = capture();

    expect(runCli([makeRoot(REJECT_TARGET)], deps)).toBe(CLI_EXIT_CODES.reject);
    expect(out[0]).toContain('verdict: reject');
  });

  it('참고(info) 실패만 있으면 0 이고 요약에 참고 건수가 보인다', () => {
    const { out, deps } = capture();

    expect(runCli([makeRoot(INFO_TARGET)], deps)).toBe(CLI_EXIT_CODES.ok);
    expect(out[0]).toContain('verdict: pass ');
    expect(out[0]).toMatch(/info=[1-9]/);
  });

  it('인자 누락, 인자 과다, 모르는 옵션, 없는 경로는 2 이고 사유 코드를 낸다', () => {
    const cases: readonly (readonly [readonly string[], string])[] = [
      [[], 'missing_target'],
      [['a', 'b'], 'missing_target'],
      [['--verbose', 'a'], 'unknown_option'],
      [['--json', 'a', '--json'], 'duplicate_option'],
      // 서명 경로의 옵션은 없다 — 옛 스크립트가 넘기면 조용히 무시하지 않고 거부한다.
      [['a', '--out', 'o'], 'unknown_option'],
      [[join(tmpdir(), 'alppuri-does-not-exist-000')], 'target_unreadable'],
    ];

    for (const [argv, reason] of cases) {
      const { out, err, deps } = capture();

      expect(runCli(argv, deps), reason).toBe(CLI_EXIT_CODES.usage);
      expect(err.join('\n'), reason).toContain(`reason: ${reason}`);
      expect(out, reason).toEqual([]);
    }
  });

  it('검사 도중의 예상 못 한 실패는 2 이고 스택이 출력으로 새지 않는다', () => {
    // exit 1 은 "reject 판정"이라는 뜻이다. 예상 못 한 실패를 1 로 내면 계약이 무너지고, 예외가
    // 그대로 올라가면 스택(절대 경로 포함)이 출력에 실린다.
    const { out, err, deps } = capture();
    const exploding: CliDeps = {
      ...deps,
      createFileSource: () => ({
        list: (): readonly string[] => {
          throw new Error(`엔진 예외 ${OUTSIDE_SENTINEL}`);
        },
        read: (): string => '',
        readPrefix: (): string => '',
        stat: () => ({ path: '', sizeBytes: 0, sha256: '' }),
      }),
    };

    expect(runCli(['target'], exploding)).toBe(CLI_EXIT_CODES.usage);
    expect(err.join('\n')).toContain('reason: run_failed');
    expect(err.join('\n')).not.toContain(OUTSIDE_SENTINEL);
    expect(err.join('\n')).not.toContain('at ');
    expect(out).toEqual([]);
  });

  it('디렉토리가 아닌 경로도 거부한다', () => {
    const root = makeRoot(CLEAN_TARGET);
    const { deps, err } = capture();

    expect(runCli([join(root, 'manifest.json')], deps)).toBe(CLI_EXIT_CODES.usage);
    expect(err.join('\n')).toContain('reason: target_unreadable');
  });

  it('인자 해석이 --json 을 위치 인자와 섞어도 읽는다', () => {
    expect(parseArgs(['--json', 'target'])).toEqual({ ok: true, target: 'target', json: true });
    expect(parseArgs(['target'])).toEqual({ ok: true, target: 'target', json: false });
    expect(parseArgs([''])).toEqual({ ok: false, reason: 'missing_target' });
  });
});

describe('CLI 출력', () => {
  it('--json 은 결과 로그를 stdout 에 내고 로그 스키마를 통과한다', () => {
    const { out, deps } = capture();

    const code = runCli([makeRoot(REJECT_TARGET), '--json'], deps);
    const parsed: unknown = JSON.parse(out.join(''));

    expect(code).toBe(CLI_EXIT_CODES.reject);
    expect(out).toHaveLength(1);
    expect(validationLogViolations(parsed)).toEqual([]);
  });

  it('기본 출력은 사람이 읽는 요약이다 (JSON 이 아니다)', () => {
    const { out, deps } = capture();

    runCli([makeRoot(INFO_TARGET)], deps);

    expect(out).toHaveLength(1);
    expect(out[0]?.startsWith('{')).toBe(false);
    expect(out[0]).toContain('target: ');
    expect(out[0]).toContain('files=1');
  });

  it('사유 줄이 규칙 카탈로그의 messageKo 와 일치한다', () => {
    const log = runValidation({ files: nodeFileSource(makeRoot(REJECT_TARGET)) });
    const summary = formatSummary('t', log);
    const failing = log.findings.filter((finding) => finding.status === 'fail');

    expect(failing.length).toBeGreaterThan(0);
    for (const finding of failing) {
      const rule = RULES.find((candidate) => candidate.id === finding.ruleId);

      expect(summary).toContain(`  ${rule?.messageKo ?? ''}`);
    }
  });

  it('같은 위치에서 사유가 다른 검출을 detail 로 구분해 낸다', () => {
    const log = runValidation({ files: nodeFileSource(makeRoot(REJECT_TARGET)) });
    const lines = formatSummary('t', log).split('\n');
    const secrets = log.findings.filter((finding) => finding.ruleId === 'R06');
    const detailLines = lines.filter((line) => line.startsWith('  detail: '));

    expect(secrets.length).toBeGreaterThan(1);
    expect(new Set(detailLines).size).toBe(detailLines.length);
    expect(detailLines.some((line) => line.includes('aws-access-key-id'))).toBe(true);
  });

  it('요약에 검출된 값 자체가 실리지 않는다 (detail 은 값을 담지 않는다)', () => {
    const log = runValidation({ files: nodeFileSource(makeRoot(REJECT_TARGET)) });
    const summary = formatSummary('t', log);

    for (const token of ['AKIAEXAMPLEFAKEKEY00', 'FAKE-DO-NOT-USE']) {
      expect(summary).not.toContain(token);
    }
  });

  it('pass 인 항목은 요약에 나열되지 않는다 (사람이 읽을 분량을 지킨다)', () => {
    const log = runValidation({ files: nodeFileSource(makeRoot(CLEAN_TARGET)) });
    const summary = formatSummary('t', log);

    expect(log.findings.some((finding) => finding.status === 'pass')).toBe(true);
    expect(summary).not.toContain('/pass]');
    expect(summary).toContain('verdict: ');
  });

  it('CLI 소스에 규칙 사유 문구가 하드코딩돼 있지 않다', () => {
    const source = readFileSync(new URL('../src/cli.ts', import.meta.url), 'utf8');
    const embedded = RULES.filter(
      (rule) => source.includes(rule.messageKo) || source.includes(rule.titleKo),
    ).map((rule) => rule.id);

    expect(embedded).toEqual([]);
    expect(RULES.length).toBeGreaterThan(10);
  });
});

describe('Node 파일시스템 어댑터', () => {
  it('대상 밖 경로를 사유 코드로 거부한다', () => {
    const files = nodeFileSource(makeRoot(CLEAN_TARGET));
    // `.` 은 문자열 검사를 통과하지만 해석 결과가 루트 자신이라 두 번째 관문에서 걸린다.
    const rejected = ['../etc/passwd', '/etc/passwd', 'sub/../../outside', '', '.'];

    for (const path of rejected) {
      expect(
        codeOf(() => files.read(path)),
        path,
      ).toBe('path_rejected');
    }
  });

  it('루트 안의 심볼릭 링크로 밖을 읽으려는 경로를 거부한다 (실경로 대조)', () => {
    // 문자열 검사만으로는 링크를 볼 수 없다. `link.json` 은 `..` 도 절대 경로도 아니지만 실제
    // 해석 결과가 루트 밖이다 — 이 축이 없으면 임의 파일 읽기 primitive 가 된다.
    const outside = makeRoot({ 'secret.txt': OUTSIDE_SENTINEL });
    const root = makeRoot({ ...CLEAN_TARGET, 'sub/inner.json': '{}' });
    symlinkSync(join(outside, 'secret.txt'), join(root, 'link.json'));
    symlinkSync(outside, join(root, 'sub', 'dirlink'));
    const files = nodeFileSource(root);

    for (const path of ['link.json', 'sub/dirlink/secret.txt', 'link/../../outside']) {
      expect(
        codeOf(() => files.read(path)),
        path,
      ).toBe('path_rejected');
      expect(
        codeOf(() => files.stat(path)),
        path,
      ).toBe('path_rejected');
      expect(
        messageOf(() => files.read(path)),
        path,
      ).not.toContain(OUTSIDE_SENTINEL);
    }
    expect(files.list()).toEqual(['manifest.json', 'sub/inner.json']);
  });

  it('제외 디렉토리 아래 파일은 이름으로 지목해도 읽지 못한다', () => {
    // `list` 에만 제외를 걸면 `.git/config`(자격증명이 들어 있는 파일)를 직접 지목해 읽을 수 있다.
    const root = makeRoot({
      'manifest.json': '{}',
      '.git/config': `[credential]\n\tpassword = ${OUTSIDE_SENTINEL}\n`,
      'node_modules/dep/index.js': 'x',
      'weights/model.bin': 'x',
    });
    const files = nodeFileSource(root, { excludeDirectories: ['weights'] });

    for (const path of ['.git/config', 'node_modules/dep/index.js', 'weights/model.bin']) {
      expect(
        codeOf(() => files.read(path)),
        path,
      ).toBe('path_rejected');
      expect(
        codeOf(() => files.stat(path)),
        path,
      ).toBe('path_rejected');
      expect(
        messageOf(() => files.read(path)),
        path,
      ).not.toContain(OUTSIDE_SENTINEL);
    }
    expect(files.list()).toEqual(['manifest.json']);
  });

  it('없는 파일과 디렉토리를 사유 코드로 가른다 (메시지에 절대 경로가 없다)', () => {
    const root = makeRoot({ 'manifest.json': '{}', 'sub/inner.json': '{}' });
    const files = nodeFileSource(root);

    expect(['missing.json', 'sub'].map((path) => codeOf(() => files.read(path)))).toEqual([
      'not_found',
      'not_a_file',
    ]);
    for (const path of ['missing.json', 'sub']) {
      expect(
        messageOf(() => files.read(path)),
        path,
      ).not.toContain(root);
    }
  });

  it('제외 디렉토리는 훑지 않고 sha256 과 크기를 낸다', () => {
    const root = makeRoot({
      'manifest.json': '{}',
      'sub/inner.json': '{}',
      'node_modules/dep/index.js': 'x',
      '.git/config': 'x',
    });
    const files = nodeFileSource(root);

    expect(files.list()).toEqual(['manifest.json', 'sub/inner.json']);
    expect(files.read('sub/inner.json')).toBe('{}');
    expect(files.stat('manifest.json')).toEqual({
      path: 'manifest.json',
      sizeBytes: 2,
      sha256: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a',
    });
    expect(EXCLUDED_DIRECTORIES).toContain('node_modules');
    expect(EXCLUDED_DIRECTORIES).toContain('.git');
    expect(EXCLUDED_DIRECTORIES).toContain('dist');
    // 봉인(tree 해시)은 검사 시야보다 넓다 — 봉인 제외는 검사 제외의 진부분집합(VCS 메타만)이다.
    // 같게 두면 검사기가 안 보는 node_modules, dist 아래를 서명 뒤 바꿔도 verify 가 통과한다.
    expect(TREE_EXCLUDED_DIRECTORIES.every((name) => EXCLUDED_DIRECTORIES.includes(name))).toBe(
      true,
    );
    expect(TREE_EXCLUDED_DIRECTORIES).not.toContain('node_modules');
    expect(TREE_EXCLUDED_DIRECTORIES).not.toContain('dist');
  });

  it('조각 단위 해시가 한 번에 계산한 sha256 과 같다 (전량 적재 없이)', () => {
    // 조각 크기(64KiB)를 넘겨 여러 번 누적되게 한다 — 조각 경계에서 값이 달라지면 재검 대조가
    // 전부 어긋나므로, 이 등가성이 스트리밍 해시의 유일한 수용 기준이다.
    const big = 'a'.repeat(200_000);
    const root = makeRoot({ 'weights.bin': big, 'tiny.txt': '' });
    const files = nodeFileSource(root);

    expect(files.stat('weights.bin')).toEqual({
      path: 'weights.bin',
      sizeBytes: 200_000,
      sha256: createHash('sha256').update(big, 'utf8').digest('hex'),
    });
    expect(files.stat('tiny.txt')).toEqual({
      path: 'tiny.txt',
      sizeBytes: 0,
      sha256: createHash('sha256').update('', 'utf8').digest('hex'),
    });
  });

  it('utf8 디코딩 실패를 read_failed 로 통일한다 (512MiB 초과 문자열)', () => {
    // Node 최대 문자열(512MiB)을 넘는 버퍼에서 toString 이 RangeError 를 던진다. 실제로 그 크기
    // 파일을 만들지 않고, 같은 실패를 내는 버퍼 대역으로 경계만 확인한다.
    const exploding = {
      toString: (): string => {
        throw new RangeError('Cannot create a string longer than 0x1fffffe8 characters');
      },
    } as unknown as Buffer;

    expect(codeOf(() => decodeUtf8(exploding, 'weights.bin'))).toBe('read_failed');
    expect(messageOf(() => decodeUtf8(exploding, 'weights.bin'))).not.toContain('0x1fffffe8');
  });

  it('readPrefix 는 요청 크기와 어댑터 상한 중 작은 쪽까지만 읽는다', () => {
    // 상한을 검사기마다 걸면 걸지 않은 검사기가 그대로 남으므로 포트가 집행한다. 그 집행이
    // 실제로 되는지는 **읽어 온 길이**로만 확인할 수 있다(호출자가 큰 값을 넘겨도 전량이 아니다).
    const body = 'abcdefghij';
    const root = makeRoot({ 'notes.md': body, 'empty.md': '' });
    const files = nodeFileSource(root, { maxReadBytes: 4 });

    expect(files.readPrefix('notes.md', 2)).toBe('ab');
    expect(files.readPrefix('notes.md', 100)).toBe('abcd');
    expect(files.readPrefix('notes.md', -1)).toBe('');
    expect(files.readPrefix('empty.md', 4)).toBe('');
    // 파일보다 큰 요청은 파일 크기에서 멈춘다(0 으로 채운 꼬리가 붙지 않는다).
    expect(nodeFileSource(root).readPrefix('notes.md', 1_000)).toBe(body);
  });

  it('상한을 넘는 read 를 size_limit 으로 거부한다 (readPrefix 는 계속 준다)', () => {
    // 전량 `read` 만 막고 앞부분 읽기까지 막으면 크기를 부풀린 파일 하나가 R06, R09 를 통째로
    // 빠져나간다. 두 갈래를 함께 고정한다.
    const root = makeRoot({ 'big.json': '{"a":"aaaaaaaaaaaaaaaa"}' });
    const files = nodeFileSource(root, { maxReadBytes: 8 });

    expect(codeOf(() => files.read('big.json'))).toBe('size_limit');
    expect(files.readPrefix('big.json', 1_000)).toBe('{"a":"aa');
  });

  it('같은 파일의 stat 을 다시 물어도 값이 같다 (해시를 두 번 계산하지 않는다)', () => {
    const root = makeRoot({ 'manifest.json': '{}' });
    const files = nodeFileSource(root);

    const first = files.stat('manifest.json');

    expect(files.stat('manifest.json')).toEqual(first);
    // 재사용 값이 원본과 같은 객체여야 캐시가 실제로 걸린 것이다(값만 같으면 재계산일 수 있다).
    expect(files.stat('manifest.json')).toBe(first);
  });

  it('루트가 없거나 디렉토리가 아니면 생성 시점에 거부한다', () => {
    const root = makeRoot(CLEAN_TARGET);

    expect(
      [join(tmpdir(), 'alppuri-none-000'), join(root, 'manifest.json')].map((path) =>
        codeOf(() => nodeFileSource(path)),
      ),
    ).toEqual(['not_found', 'not_a_file']);
  });
});

describe('사람 요약의 제어 문자 escape', () => {
  it('C0 제어 문자와 DEL 은 \\xNN 으로 보이고 나머지는 그대로다 (파일명으로 판정 줄을 덮어쓰지 못한다)', () => {
    expect(escapeControlCharacters('a\u001b[2Kb\u007fc\n한')).toBe('a\\x1b[2Kb\\x7fc\\x0a한');
  });
});
