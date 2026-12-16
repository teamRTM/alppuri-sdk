// SPDX-License-Identifier: Apache-2.0
/**
 * 동작 검사 TC 카탈로그.
 *
 * 형식 검사(스키마, 규칙)와 달리 동작 검사는 컨테이너를 실제로 띄워서 확인한다. 그 실행은
 * 배지 발급 에픽 소관이고, 이 파일은 **무엇을 확인하는지와 실패 코드**만 데이터로 고정한다.
 * 실행기가 항목을 하드코딩하지 않게 하는 것이 목적이다.
 */

export type ActionTestId = 'ACT-00' | 'ACT-01' | 'ACT-02' | 'ACT-03' | 'ACT-04' | 'ACT-05';

/** 검사가 보는 대상. */
export type ActionTestTarget =
  'image' | 'container' | 'example' | 'inference' | 'output' | 'expect';

export type ActionTest = {
  readonly id: ActionTestId;
  readonly descriptionKo: string;
  readonly target: ActionTestTarget;
  /** 실패 시 리포트와 배지 사유에 실리는 코드. */
  readonly failureCode: string;
};

/**
 * TC 카탈로그 v0. "매니페스트에 적힌 대로 동작하는가" 만 본다 — 표준 봉투 모양,
 * 허용 레이블 집합, lineage 승계 같은 **스펙 항목은 빠졌다**(스펙이 동결되면 다시 들어온다).
 * 허용 레이블은 출력 선언의 `cat` 범주가 대신한다(ACT-04).
 */
export const ACTION_TESTS: readonly ActionTest[] = [
  {
    id: 'ACT-00',
    descriptionKo: 'repo 의 Dockerfile 로 검사 대상 이미지를 빌드한다.',
    target: 'image',
    failureCode: 'ACT_IMAGE_BUILD_FAILED',
  },
  {
    id: 'ACT-01',
    descriptionKo: '빌드한 컨테이너가 기동하고 준비 상태를 알린다.',
    target: 'container',
    failureCode: 'ACT_CONTAINER_START_FAILED',
  },
  {
    id: 'ACT-02',
    descriptionKo: '예제 입력이 선언한 입력 안에 있다.',
    target: 'example',
    failureCode: 'ACT_EXAMPLE_INPUT_OUT_OF_CONTRACT',
  },
  {
    id: 'ACT-03',
    descriptionKo: '예제 입력으로 호출하면 JSON 객체로 응답한다.',
    target: 'inference',
    failureCode: 'ACT_INFERENCE_REQUEST_FAILED',
  },
  {
    id: 'ACT-04',
    descriptionKo: '응답이 선언한 출력 안에 있다.',
    target: 'output',
    failureCode: 'ACT_OUTPUT_SCHEMA_VIOLATION',
  },
  {
    id: 'ACT-05',
    descriptionKo: '기대 출력(expect)을 선언했다면 응답이 그 값과 맞는다.',
    target: 'expect',
    failureCode: 'ACT_EXPECT_MISMATCH',
  },
];

/** TC id 목록(카탈로그 순서). */
export const ACTION_TEST_IDS: readonly ActionTestId[] = ACTION_TESTS.map((test) => test.id);

/** id 로 동작 검사 TC 를 찾는다. 없으면 `undefined`. */
export const findActionTestById = (id: string): ActionTest | undefined =>
  ACTION_TESTS.find((test) => test.id === id);

/**
 * **dataset 동작 검사** TC. 컨테이너 없이 `data.files` 에 잡히는 파일을 선언한 형식으로
 * 읽어 모든 레코드가 `interface.output` 을 지키는지 본다. 결과는 컨테이너 검사와 같은 저장소와
 * 배지에 남으므로 id 가 겹치지 않아야 하고, 컨테이너 실행기(`ACTION_TESTS` 순회)에 섞이지 않게
 * **카탈로그를 따로 둔다**.
 */
export type DatasetTestId = 'DS-01' | 'DS-02' | 'DS-03';

export type DatasetTestTarget = 'files' | 'format' | 'records';

export type DatasetTest = {
  readonly id: DatasetTestId;
  readonly descriptionKo: string;
  readonly target: DatasetTestTarget;
  readonly failureCode: string;
};

export const DATASET_TESTS: readonly DatasetTest[] = [
  {
    id: 'DS-01',
    descriptionKo: '`data.files` 가 repo 트리 안 파일을 1개 이상 잡는다.',
    target: 'files',
    failureCode: 'DS_FILES_UNMATCHED',
  },
  {
    id: 'DS-02',
    descriptionKo: '잡힌 파일이 선언한 형식(jsonl, csv)대로 읽힌다.',
    target: 'format',
    failureCode: 'DS_FORMAT_UNREADABLE',
  },
  {
    id: 'DS-03',
    descriptionKo: '모든 레코드가 `interface.output` 의 필드와 범위 안에 있다.',
    target: 'records',
    failureCode: 'DS_RECORD_OUT_OF_DECLARATION',
  },
];

export const DATASET_TEST_IDS: readonly DatasetTestId[] = DATASET_TESTS.map((test) => test.id);

/**
 * 묶음(composite) 검사 TC 카탈로그. 동작 검사 TC(`ACTION_TESTS`)와 **다른 목록**이다 —
 * 모듈 1개를 띄워 보는 실행기가 이 항목까지 순회하면 묶음이 아닌 repo 에 CP 줄이 생긴다.
 * 정적(CP-01~04)이 하나라도 실패하면 동적(CP-05)은 돌지 않는다.
 */
export type CompositeTestId = 'CP-01' | 'CP-02' | 'CP-03' | 'CP-04' | 'CP-05';

/** 묶음 검사가 보는 대상. */
export type CompositeTestTarget = 'resolve' | 'reference' | 'containment' | 'output' | 'end-to-end';

export type CompositeTest = {
  readonly id: CompositeTestId;
  readonly descriptionKo: string;
  readonly target: CompositeTestTarget;
  /** 선언끼리만 보는 판정(static)인가, 부품 컨테이너를 흘려 보는 판정(dynamic)인가. */
  readonly phase: 'static' | 'dynamic';
  readonly failureCode: string;
};

export const COMPOSITE_TESTS: readonly CompositeTest[] = [
  {
    id: 'CP-01',
    descriptionKo: '부품 참조가 풀리고 각 부품이 그 버전에서 동작 확인 상태다.',
    target: 'resolve',
    phase: 'static',
    failureCode: 'CP_COMPONENT_UNRESOLVED',
  },
  {
    id: 'CP-02',
    descriptionKo: '단계와 출력의 참조식이 가리키는 필드가 대상 선언에 있다.',
    target: 'reference',
    phase: 'static',
    failureCode: 'CP_REFERENCE_NOT_DECLARED',
  },
  {
    id: 'CP-03',
    descriptionKo: '넘기는 쪽 필드 선언이 받는 쪽 필드 선언 안에 든다.',
    target: 'containment',
    phase: 'static',
    failureCode: 'CP_DECLARATION_NOT_CONTAINED',
  },
  {
    id: 'CP-04',
    descriptionKo: '묶음 output 배선이 묶음 출력 선언을 빠짐없이 덮고 그 선언 안에 든다.',
    target: 'output',
    phase: 'static',
    failureCode: 'CP_OUTPUT_WIRING_MISMATCH',
  },
  {
    id: 'CP-05',
    descriptionKo: '예제를 단계 순서대로 흘려 각 단계와 최종 출력이 선언을 지킨다.',
    target: 'end-to-end',
    phase: 'dynamic',
    failureCode: 'CP_END_TO_END_FAILED',
  },
];

/** 묶음 검사 TC id 목록(카탈로그 순서). */
export const COMPOSITE_TEST_IDS: readonly CompositeTestId[] = COMPOSITE_TESTS.map(
  (test) => test.id,
);

/** id 로 묶음 검사 TC 를 찾는다. 없으면 `undefined`. */
export const findCompositeTestById = (id: string): CompositeTest | undefined =>
  COMPOSITE_TESTS.find((test) => test.id === id);

/** 동작 검사 TC 한 건(컨테이너, dataset, 묶음). 결과 리포트가 문구를 여기서 찾는다. */
export type BehaviorTest = ActionTest | DatasetTest | CompositeTest;

/** 세 카탈로그를 함께 찾는다. 없으면 `undefined`. */
export const findBehaviorTestById = (id: string): BehaviorTest | undefined =>
  findActionTestById(id) ??
  DATASET_TESTS.find((test) => test.id === id) ??
  findCompositeTestById(id);

/**
 * 배지(동작 확인) 발급 조건 — 표준 문서 7장이 목록으로 싣는 사용자 문장. 발급기(api `badge/issue-badge.ts`)의
 * 규율과 같은 뜻이어야 한다: 판정을 다시 하지 않고 동작 검사 run 의 verdict 를 옮긴다.
 */
export const BADGE_CONDITIONS_KO: readonly string[] = [
  '배지는 저장소의 revision 하나에 붙는다. 새 revision 은 배지를 이어받지 않고 다시 검사를 받는다.',
  '그 revision 의 동작 검사가 전부 pass 일 때만 발급한다. 모델, 함수, 생성기는 ACT-00~05, 데이터셋은 DS-01~03, 묶음은 CP-01~05 가 대상이다.',
  '한 건이라도 fail 이면 배지가 없고 사유는 검사 결과가 갖는다. 통과했던 revision 을 다시 검사해 실패하면 옛 배지를 회수한다.',
  '배지는 허브가 서명해 원장에 적은 보고서 한 행을 가리킨다. 서명이나 원장 기록이 막히면 배지도 발급하지 않는다.',
  '배지 문구에 적히는 표준 판은 판정에 실제로 쓴 판(예: 0.1.0)과 그때의 상태(draft 또는 published)다.',
];
