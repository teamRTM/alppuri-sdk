#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `alppuri-validate` 진입 파일 — 프로세스 배선만 한다.
 *
 * 판정 로직은 전부 `src/cli.ts` 의 `runCli(argv, deps)` 에 있고 그것은 프로세스를 모른다.
 * 이 파일이 하는 일은 argv 전달, 출력 싱크 연결, exit code 반영뿐이다 —
 * 그래서 CLI 전체가 프로세스 없이 단위 테스트된다.
 */
/* global process */
import { nodeFileSource, runCli } from '../dist/index.js';

const exitCode = runCli(process.argv.slice(2), {
  createFileSource: (root) => nodeFileSource(root),
  write: (text) => process.stdout.write(`${text}\n`),
  writeError: (text) => process.stderr.write(`${text}\n`),
});

process.exit(exitCode);
