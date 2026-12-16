// SPDX-License-Identifier: AGPL-3.0-only
/**
 * fixture 코퍼스 어댑터 (테스트 전용).
 *
 * 코퍼스는 `packages/standards/fixtures/` **디렉토리 구조 자체**가 정본이다 —
 * `invalid/<ruleId>/<이름>.json` 이라는 배치가 기대 규칙을 말해 준다. 그래서 별도 카탈로그를
 * import 하지 않고 디렉토리를 훑는다. 새 fixture 가 들어오면 테스트가 자동으로 그것도 순회한다.
 *
 * `case.*.json` 은 서버 컨텍스트(승인 기록, 외부 스캐너, CLA 대장)가 필요해 인스턴스로 표현할 수
 * 없는 규칙의 케이스 기술서다.
 */
import { readdirSync, readFileSync } from 'node:fs';

import type { RejectRuleId } from '@alppuri/standards';

const FIXTURE_ROOT = new URL('../../standards/fixtures/', import.meta.url);

const CASE_PREFIX = 'case.';

/** fixture 1건을 읽는다(파싱된 값). */
export const loadFixture = (relativePath: string): unknown =>
  JSON.parse(readFileSync(new URL(relativePath, FIXTURE_ROOT), 'utf8'));

/** fixture 1건의 원문. 검사기에 넣을 메모리 `FileSource` 를 만들 때 쓴다. */
export const readFixtureText = (relativePath: string): string =>
  readFileSync(new URL(relativePath, FIXTURE_ROOT), 'utf8');

const jsonNames = (directory: string): readonly string[] =>
  readdirSync(new URL(directory, FIXTURE_ROOT), { encoding: 'utf8' })
    .filter((name) => name.endsWith('.json'))
    .sort();

/** 정상 fixture 경로 목록(`valid/...`). */
export const validFixturePaths = (): readonly string[] =>
  jsonNames('valid/').map((name) => `valid/${name}`);

export type InvalidFixtureEntry = {
  readonly ruleId: RejectRuleId;
  readonly path: string;
  /** 서버 컨텍스트가 필요한 케이스 기술서인가. */
  readonly isCase: boolean;
};

/** 위반 fixture 목록. 디렉토리 이름이 기대 규칙 id 다. */
export const invalidFixtureEntries = (): readonly InvalidFixtureEntry[] =>
  readdirSync(new URL('invalid/', FIXTURE_ROOT), { encoding: 'utf8' })
    .sort()
    .flatMap((ruleDirectory) =>
      jsonNames(`invalid/${ruleDirectory}/`).map((name) => ({
        ruleId: ruleDirectory as RejectRuleId,
        path: `invalid/${ruleDirectory}/${name}`,
        isCase: name.startsWith(CASE_PREFIX),
      })),
    );

/** fixture 파일 이름만(메모리 `FileSource` 의 경로로 쓴다). */
export const fixtureFileName = (relativePath: string): string =>
  relativePath.slice(relativePath.lastIndexOf('/') + 1);
