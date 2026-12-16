// SPDX-License-Identifier: Apache-2.0
/**
 * 업로드 전 검증 규칙 카탈로그 — 선언 문법 4(M01, M02, M03, M04) + 표준 조사 문서 출신 18.
 *
 * **등급 재배치(설계 manifest-behavior-verification-v1 8절).** 차단(`reject`, verdict 에
 * 반영)은 선언 문법 M01, M02 와 허브 안전 R06, R09, R10 뿐이다. 나머지 R 규칙과 W 규칙은 미확정
 * 표준(v0.1-draft) 기준이라 `info`(참고)로 내렸다 — 지우지 않고 "표준 v0.1-draft 기준 참고"로
 * 보이다가 스펙이 동결되면 재승격한다.
 *
 * 규칙을 산문이 아니라 레코드로 둔다. SDK 시험기, 서버 게이트, 동작 검사 잡 세 지점이 이 배열
 * 하나를 읽는다(각자 하드코딩하지 않는다). id 번호는 표준 조사 문서 5절의 나열 번호를 그대로
 * 승계한다(reject 1~12 → R01~R12, warn 13~18 → W13~W18).
 *
 * `evaluatedBy` 가 분기 축이다. 로컬 SDK 는 `local` 과 `both` 만 실행하고 `server` 는
 * `server_only` 로 로그에 남긴다. 허브 게이트는 전부 실행한다.
 * 리포트는 "조항 위반"이 아니라 "TC 실패"로 표현한다(표준 최소주의 3원칙) — 그 근거가 `tc` 다.
 */

/** 선언 문법(v0, v1)과 표준 적합(M03) 규칙 id. */
export type ManifestRuleId = 'M01' | 'M02' | 'M03' | 'M04';

/**
 * 표준 shall 조항 출신(R 계열)과 선언 문법(M 계열) 규칙 id — fixture 폴더(`invalid/<id>/`)의 축이다.
 * 이름은 역사적이다: 등급은 id 가 아니라 카탈로그의 `level` 이 정한다(R 계열 일부는 `info`).
 */
export type RejectRuleId =
  | ManifestRuleId
  | 'R01'
  | 'R02'
  | 'R03'
  | 'R04'
  | 'R05'
  | 'R06'
  | 'R07'
  | 'R08'
  | 'R09'
  | 'R10'
  | 'R11'
  | 'R12';

/** 표준 조사 문서의 권고(warn 13~18) 출신 id. 지금 등급은 `info` 다. */
export type WarnRuleId = 'W13' | 'W14' | 'W15' | 'W16' | 'W17' | 'W18';

export type RuleId = RejectRuleId | WarnRuleId;

/** 판정 등급. `reject` 만 verdict 에 반영되고 `warn` 은 경고, `info` 는 참고(표시 전용)다. */
export type RuleLevel = 'reject' | 'warn' | 'info';

/** 어디서 판정 가능한가. `server` 는 허브 컨텍스트(승인 기록, 외부 스캐너, CLA 대장)가 필요하다. */
export type RuleEvaluatedBy = 'local' | 'server' | 'both';

/** 규칙이 보는 대상. */
export type RuleTarget = 'manifest' | 'envelope' | 'function' | 'files' | 'repo';

export type Rule = {
  readonly id: RuleId;
  readonly level: RuleLevel;
  /** 적합성 TC 식별자. 표준 문서 7절과 1:1 이다. */
  readonly tc: string;
  readonly titleKo: string;
  /** 사용자에게 보이는 사유 문구. UI 와 CLI 가 이 문구를 쓴다(문구 하드코딩 금지). */
  readonly messageKo: string;
  readonly evaluatedBy: RuleEvaluatedBy;
  readonly target: RuleTarget;
  /**
   * 선언한 표준 버전이 draft 일 때의 등급. 없으면 표준 상태와 무관하게 `level` 이다. 검증기의 등급
   * 판정(`findings.ts`)과 표준 문서 7장(적합성)이 이 값 하나를 읽는다.
   */
  readonly draftLevel?: RuleLevel;
  /** 폐기(deprecated)된 코드 목록 값을 쓴 위반의 등급. 표준 상태와 무관하다. */
  readonly deprecatedValueLevel?: RuleLevel;
};

export const RULES: readonly Rule[] = [
  {
    id: 'M01',
    level: 'reject',
    tc: 'TC-MAN-001',
    titleKo: '선언 문법 위반',
    messageKo:
      'repo 루트 manifest 가 선언 문법(v0 또는 v1)을 지키지 않았습니다. v1 은 standard(예: "0.1") 선언이 필수이고 확장은 x- 로 시작하는 키만 받습니다. 첫 오류 위치(pointer)의 필드를 확인하세요.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'M02',
    level: 'reject',
    tc: 'TC-MAN-002',
    titleKo: '선언이 가리키는 파일 없음',
    messageKo:
      '선언이 가리키는 파일(examples, data.files, run.build)이 repo 에 없습니다. 경로를 확인하세요.',
    evaluatedBy: 'local',
    target: 'files',
  },
  {
    // 카탈로그 등급은 reject 다. 실제 등급은 선언한 표준 버전의 status 가 정한다 — draft 면 판정
    // 함수(검증기 findings)가 draftLevel(info)로 내리고, 폐기 값은 status 와 무관하게 warn 이다(설계 5절).
    id: 'M03',
    level: 'reject',
    draftLevel: 'info',
    deprecatedValueLevel: 'warn',
    tc: 'TC-MAN-003',
    titleKo: '표준 적합',
    messageKo:
      'domain 의 값이나 개수가 선언한 표준 버전의 코드 목록과 프로필에 맞지 않습니다. 표준이 draft 인 동안은 참고로만 보이고, 발행되면 새 commit 을 막습니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'M04',
    level: 'info',
    tc: 'TC-MAN-004',
    titleKo: '표준 미선언',
    messageKo:
      '선언 문법 v0 은 따르는 표준 버전을 밝히지 않습니다. manifest_version "1" 과 standard(예: "0.1")로 옮기면 선언한 표준 버전으로 검사됩니다. 지금 판정에는 영향이 없습니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'R01',
    level: 'info',
    tc: 'TC-DECL-001',
    titleKo: '선언 스키마 검증 실패',
    messageKo:
      '매니페스트 또는 봉투가 JSON Schema 검증을 통과하지 못했습니다. 실패한 필드 경로를 확인하세요.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'R02',
    level: 'info',
    tc: 'TC-ENV-001',
    titleKo: 'meta 결합 불변식 위반',
    messageKo:
      '봉투 meta 에 공정 산출물 식별자, 레시피, 생산품 식별(랏 또는 시간창), 시각 중 빠진 값이 있습니다. 가장 강한 조건입니다.',
    evaluatedBy: 'local',
    target: 'envelope',
  },
  {
    id: 'R03',
    level: 'info',
    tc: 'TC-LABEL-001',
    titleKo: '허용 레이블 집합 위반',
    messageKo:
      '허용 레이블 집합이 선언되지 않았거나(9 의무 중 6번) 규약 밖 레이블 값이 들어 있습니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'R04',
    level: 'info',
    tc: 'TC-IFACE-001',
    titleKo: '의무 인터페이스 시그니처 불일치',
    messageKo:
      '선언한 의무 인터페이스 시그니처가 규격과 다릅니다. 동결(v1.0) 이후의 호환 깨는 변경도 여기에 걸립니다.',
    evaluatedBy: 'both',
    target: 'function',
  },
  {
    id: 'R05',
    level: 'info',
    tc: 'TC-CHAIN-001',
    titleKo: 'chaining 계약 위반',
    messageKo:
      'chaining 선언에 순환 참조, 미선언 경로, 또는 생산품 식별 수준 강등 규칙 위반이 있습니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'R06',
    level: 'reject',
    tc: 'TC-SEC-001',
    titleKo: '시크릿 검출',
    messageKo:
      '업로드에 자격증명, API 키, 라이선스 키로 보이는 문자열이 있습니다. 값을 지우고 환경변수로 옮기세요.',
    evaluatedBy: 'local',
    target: 'files',
  },
  {
    id: 'R07',
    level: 'info',
    tc: 'TC-BND-001',
    titleKo: '비공개 코드 혼입 또는 의존성 방향 위반',
    messageKo:
      '다중 테넌시, 재학습 큐, heartbeat 관제, 정책 엔진, 과금, 라이선스 활성화에 해당하는 코드가 섞였거나 공개물이 비공개 코드를 import 합니다.',
    evaluatedBy: 'server',
    target: 'repo',
  },
  {
    id: 'R08',
    level: 'info',
    tc: 'TC-GOV-001',
    titleKo: '권리자 승인 증빙 없음',
    messageKo:
      '원천 데이터 또는 모델 업로드에 권리자 승인 증빙이 없습니다. 데이터 주권은 과제 3대 보장입니다.',
    evaluatedBy: 'server',
    target: 'repo',
  },
  {
    id: 'R09',
    level: 'reject',
    tc: 'TC-PRIV-001',
    titleKo: '개인정보 혼입',
    messageKo: '작업자 정보 등 개인정보로 보이는 값이 섞였습니다. 비식별 처리 후 다시 올리세요.',
    evaluatedBy: 'local',
    target: 'files',
  },
  {
    id: 'R10',
    level: 'reject',
    tc: 'TC-SEC-002',
    titleKo: '보안 스캔 실패',
    messageKo:
      'malware, 위험한 pickle 역직렬화, 또는 끝까지 검사할 수 없는 가중치 저장물이 검출되었습니다.',
    evaluatedBy: 'server',
    target: 'files',
  },
  {
    id: 'R11',
    level: 'info',
    tc: 'TC-CLA-001',
    titleKo: 'CLA 미서명 기여',
    messageKo: '외부 기여자가 CLA(Contributor License Agreement)에 서명하지 않았습니다.',
    evaluatedBy: 'server',
    target: 'repo',
  },
  {
    id: 'R12',
    level: 'info',
    tc: 'TC-LIC-001',
    titleKo: '라이선스 미선언 또는 헤더 불일치',
    messageKo:
      '라이선스 선언이 없거나 파일 헤더와 다릅니다. 한 업로드는 한 라이선스 영역이어야 합니다.',
    evaluatedBy: 'both',
    target: 'repo',
  },
  {
    id: 'W13',
    level: 'info',
    tc: 'TC-DECL-101',
    titleKo: 'semanticId 예약 필드 부재',
    messageKo:
      'semanticId 필드가 없습니다. AAS(Asset Administration Shell) 장기 정합을 위해 비워서라도 두는 것을 권고합니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'W14',
    level: 'info',
    tc: 'TC-ENV-101',
    titleKo: 'ISA-95 어휘 비정렬',
    messageKo: 'meta 필드명이 ISA-95 어휘(lot, sublot, equipment 등)와 정렬되지 않았습니다.',
    evaluatedBy: 'local',
    target: 'envelope',
  },
  {
    id: 'W15',
    level: 'info',
    tc: 'TC-DQ-101',
    titleKo: 'DQC-V 판정 기록 누락',
    messageKo:
      'DQC-V 6차원(완전성, 유효성, 고유성, 적시성, 일관성, 정확성) 판정 기록이나 탈락 사유의 표준 분류가 없습니다.',
    evaluatedBy: 'local',
    target: 'envelope',
  },
  {
    id: 'W16',
    level: 'info',
    tc: 'TC-EVAL-101',
    titleKo: '평가 지표와 태스크 유형 비정렬',
    messageKo:
      '선언한 태스크 유형(분류, 회귀, 이상감지)의 허용 평가 지표 집합에 없는 지표를 씁니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
  {
    id: 'W17',
    level: 'info',
    tc: 'TC-DOC-101',
    titleKo: '문서형 산출물 양식 이탈',
    messageKo:
      'frontmatter(doc, version, updated, supersedes) 누락, 구버전 링크, 헤딩 위계 이탈, 금지 용어 중 하나가 있습니다.',
    evaluatedBy: 'local',
    target: 'files',
  },
  {
    id: 'W18',
    level: 'info',
    tc: 'TC-DECL-102',
    titleKo: '공통 수준 경계 미선언',
    messageKo:
      '공통 수준 경계(커버하는 공정 유형, 센서 구성, 소재 조건)가 선언되지 않았습니다. 스키마 필수는 아닙니다.',
    evaluatedBy: 'local',
    target: 'manifest',
  },
];

const idsAt = (level: RuleLevel): readonly RuleId[] =>
  RULES.filter((rule) => rule.level === level).map((rule) => rule.id);

/** 차단(`reject`) 규칙 id 목록(카탈로그 순서). verdict 에 반영되는 것은 이 규칙들뿐이다. */
export const REJECT_RULE_IDS: readonly RuleId[] = idsAt('reject');

/** 경고(`warn`) 규칙 id 목록(카탈로그 순서). */
export const WARN_RULE_IDS: readonly RuleId[] = idsAt('warn');

/** 참고(`info`) 규칙 id 목록(카탈로그 순서). 표준 v0.1-draft 기준이라 표시만 한다. */
export const INFO_RULE_IDS: readonly RuleId[] = idsAt('info');

/**
 * 표준 적합 위반의 등급(표준 상태와 폐기 여부에 따라). 폐기 값이면 `deprecatedValueLevel`, 표준이 draft 면
 * `draftLevel`, 그 밖이거나 칸이 없으면 카탈로그 `level` 이다. 검증기와 표준 문서가 같이 쓴다.
 */
export const standardFitLevelOf = (
  rule: Rule,
  context: { readonly draft: boolean; readonly deprecatedValue: boolean },
): RuleLevel => {
  if (context.deprecatedValue) {
    return rule.deprecatedValueLevel ?? rule.level;
  }
  return context.draft ? (rule.draftLevel ?? rule.level) : rule.level;
};

/** id 로 규칙을 찾는다. 없으면 `undefined`. */
export const findRuleById = (id: string): Rule | undefined => RULES.find((rule) => rule.id === id);

/** 등급으로 규칙을 고른다. */
export const rulesByLevel = (level: RuleLevel): readonly Rule[] =>
  RULES.filter((rule) => rule.level === level);

/**
 * 판정 지점이 실행할 규칙 목록. 로컬 SDK 는 `local` 을, 허브 게이트는 `server` 를 넣어 부른다.
 * `both` 는 두 지점 모두에 들어간다 — 어느 쪽도 규칙을 놓치지 않게 하는 것이 이 함수의 존재 이유다.
 */
export const rulesEvaluatedBy = (scope: 'local' | 'server'): readonly Rule[] =>
  RULES.filter((rule) => rule.evaluatedBy === scope || rule.evaluatedBy === 'both');

/** 문자열이 차단(`reject`) 규칙 id 인지. */
export const isRejectRuleId = (value: string): value is RuleId =>
  REJECT_RULE_IDS.some((id) => id === value);

/**
 * 규칙 하나가 사유 갈래(`detail.kind`)마다 다른 문장을 말해야 할 때의 문구표. 기본 문구는 규칙의
 * `messageKo` 이고, 여기 있는 갈래만 덮는다(문구의 출처를 카탈로그 한 곳에 둔다).
 */
export const DETAIL_MESSAGES_KO: Readonly<Record<string, string>> = {
  'manifest-required':
    '이 org 는 선언이 필요합니다. repo 루트에 선언 문법 v1(manifest_version "1", standard "0.1")의 manifest.yaml(또는 manifest.json)을 함께 올리세요.',
  'manifest-v0-retired':
    '이 org 는 선언 필수이고 표준이 발행되어 선언 문법 v0 을 더 받지 않습니다. manifest_version "1" 과 standard 를 적은 선언 문법 v1 으로 옮기세요.',
  'unknown-manifest-version':
    'manifest_version 은 "0" 또는 "1" 이어야 합니다. 이 검증기가 모르는 선언 문법 버전입니다.',
  'unknown-standard-version':
    'standard 에 적은 표준 버전을 이 검증기가 알지 못합니다. 발행된 표준 버전(예: "0.1")을 적으세요.',
  'unknown-codelist':
    '입출력 cat 필드의 codelist 가 선언한 표준 버전에 없는 코드 목록을 가리킵니다. 코드 목록 id 를 확인하세요.',
};

/** finding 의 사유 문구 — 갈래 문구가 있으면 그것, 없으면 규칙 문구. 모르는 규칙이면 빈 문자열. */
export const messageKoOf = (ruleId: string, detailKind: string | undefined): string =>
  (detailKind !== undefined && Object.hasOwn(DETAIL_MESSAGES_KO, detailKind)
    ? DETAIL_MESSAGES_KO[detailKind]
    : findRuleById(ruleId)?.messageKo) ?? '';
