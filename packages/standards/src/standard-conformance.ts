// SPDX-License-Identifier: Apache-2.0
/**
 * 표준 문서 7장(적합성) 생성기 — 순수 함수. 규칙 표는 손으로 쓰지 않고 검사기가 읽는 카탈로그
 * (`rules.ts` 의 `RULES`, `action-tests.ts` 의 ACT, DS, CP 카탈로그와 배지 조건)에서 그린다. 그래서
 * 문서와 검사가 어긋나지 않는다. 생성기(`scripts/gen-standard.ts`)가 이 결과를 문서 모듈에 싣는다.
 */
import type { ActionTest, CompositeTest, DatasetTest } from './action-tests.js';
import {
  ACTION_TESTS,
  BADGE_CONDITIONS_KO,
  COMPOSITE_TESTS,
  DATASET_TESTS,
} from './action-tests.js';
import type { Rule, RuleEvaluatedBy, RuleLevel } from './rules.js';
import { RULES, standardFitLevelOf } from './rules.js';

/** 7장이 읽는 카탈로그. 기본값은 검사기가 싣는 카탈로그 그대로다(시험만 주입한다). */
export type ConformanceCatalogs = {
  readonly rules: readonly Rule[];
  readonly actionTests: readonly ActionTest[];
  readonly datasetTests: readonly DatasetTest[];
  readonly compositeTests: readonly CompositeTest[];
  readonly badgeConditions: readonly string[];
};

const DEFAULT_CATALOGS: ConformanceCatalogs = {
  rules: RULES,
  actionTests: ACTION_TESTS,
  datasetTests: DATASET_TESTS,
  compositeTests: COMPOSITE_TESTS,
  badgeConditions: BADGE_CONDITIONS_KO,
};

const LEVEL_KO: Readonly<Record<RuleLevel, string>> = {
  reject: '차단(reject)',
  warn: '경고(warn)',
  info: '참고(info)',
};

const EVALUATED_BY_KO: Readonly<Record<RuleEvaluatedBy, string>> = {
  local: '기관 CLI 와 허브',
  server: '허브만',
  both: '기관 CLI 와 허브',
};

const EMPTY_ROW = '(항목 없음)';

const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  `| ${header.join(' | ')} |`,
  `| ${header.map(() => '---').join(' | ')} |`,
  ...(rows.length === 0
    ? [`| ${[EMPTY_ROW, ...header.slice(1).map(() => '')].join(' | ')} |`]
    : rows.map((row) => `| ${row.join(' | ')} |`)),
];

const ruleRow = (rule: Rule): readonly string[] => [
  `\`${rule.id}\``,
  `\`${rule.tc}\``,
  cell(rule.titleKo),
  cell(rule.messageKo),
  LEVEL_KO[standardFitLevelOf(rule, { draft: true, deprecatedValue: false })],
  LEVEL_KO[standardFitLevelOf(rule, { draft: false, deprecatedValue: false })],
  EVALUATED_BY_KO[rule.evaluatedBy],
];

const deprecationNotes = (rules: readonly Rule[]): string[] =>
  rules
    .filter((rule) => rule.deprecatedValueLevel !== undefined)
    .map(
      (rule) =>
        `- \`${rule.id}\`: 폐기된 값을 쓰면 표준 상태와 무관하게 ${
          LEVEL_KO[standardFitLevelOf(rule, { draft: true, deprecatedValue: true })]
        }다. 검사 결과에 대체 값을 함께 안내한다.`,
    );

const rulesSection = (rules: readonly Rule[]): string[] => [
  '## 7.2 선언과 업로드 검사 규칙',
  '',
  '선언 파일과 업로드 내용을 보는 규칙이다. 등급 칸 둘은 선언한 표준 판의 상태(draft, published)에 따른 등급이다.',
  '',
  ...table(
    ['코드', 'TC', '이름', '판정 기준', '표준 draft 일 때', '표준 published 일 때', '판정 위치'],
    rules.map(ruleRow),
  ),
  '',
  ...deprecationNotes(rules),
];

const behaviorSection = (
  heading: string,
  intro: string,
  header: readonly string[],
  rows: readonly (readonly string[])[],
): string[] => [heading, '', intro, '', ...table(header, rows)];

const PHASE_KO: Readonly<Record<CompositeTest['phase'], string>> = {
  static: '정적',
  dynamic: '동적',
};

/** 7장 본문(md). 카탈로그를 주입하지 않으면 검사기가 싣는 카탈로그로 그린다. */
export const renderConformanceChapter = (
  catalogs: ConformanceCatalogs = DEFAULT_CATALOGS,
): string =>
  [
    '# 7. 적합성',
    '',
    '이 장은 선언 파일과 산출물이 표준에 맞는지 판정하는 검사 규칙 전부를 적는다. 표는 검사기가 읽는 규칙 카탈로그에서',
    '생성하므로 검사 결과 화면과 같은 코드, 같은 문구를 쓴다.',
    '',
    '## 7.1 등급',
    '',
    ...table(
      ['등급', '뜻'],
      [
        [LEVEL_KO.reject, '판정(verdict)을 실패로 만든다. 등재와 새 commit 을 막는다'],
        [LEVEL_KO.warn, '판정에 반영하지 않고 경고로 알린다'],
        [LEVEL_KO.info, '판정에 반영하지 않고 참고로만 보인다'],
      ],
    ),
    '',
    ...rulesSection(catalogs.rules),
    '',
    ...behaviorSection(
      '## 7.3 동작 검사(모델, 함수, 생성기)',
      '검사 대상 이미지를 빌드하고 컨테이너를 띄워 선언한 대로 동작하는지 본다. 앞 단계가 실패하면 뒤 단계는 돌지 않는다.',
      ['코드', '판정 기준', '대상', '실패 코드'],
      catalogs.actionTests.map((test) => [
        `\`${test.id}\``,
        cell(test.descriptionKo),
        test.target,
        `\`${test.failureCode}\``,
      ]),
    ),
    '',
    ...behaviorSection(
      '## 7.4 데이터셋 동작 검사',
      '컨테이너 없이 선언한 데이터 파일을 선언한 형식으로 읽어 모든 레코드가 출력 선언을 지키는지 본다.',
      ['코드', '판정 기준', '대상', '실패 코드'],
      catalogs.datasetTests.map((test) => [
        `\`${test.id}\``,
        cell(test.descriptionKo),
        test.target,
        `\`${test.failureCode}\``,
      ]),
    ),
    '',
    ...behaviorSection(
      '## 7.5 묶음 검사',
      '정적 검사(선언끼리만 대조)가 하나라도 실패하면 동적 검사(부품 컨테이너를 흘려 보기)는 돌지 않는다.',
      ['코드', '판정 기준', '단계', '대상', '실패 코드'],
      catalogs.compositeTests.map((test) => [
        `\`${test.id}\``,
        cell(test.descriptionKo),
        PHASE_KO[test.phase],
        test.target,
        `\`${test.failureCode}\``,
      ]),
    ),
    '',
    '## 7.6 배지 조건',
    '',
    ...(catalogs.badgeConditions.length === 0
      ? [EMPTY_ROW]
      : catalogs.badgeConditions.map((condition) => `- ${condition}`)),
    '',
  ].join('\n');
