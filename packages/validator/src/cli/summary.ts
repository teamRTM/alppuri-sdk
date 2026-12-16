// SPDX-License-Identifier: AGPL-3.0-only
/**
 * `check` 의 사람이 읽는 요약.
 *
 * 사유 문구를 이 파일에 적지 않는다. 사유 줄은 전부 finding 의 `messageKo` 이고, 그 값은 규칙
 * 카탈로그에서만 온다(`makeFinding` 이 유일 경로). 나머지 출력은 구조 라벨과 기계 판독 코드
 * (`verdict`, `ruleId`, `tc`)뿐이다.
 */
import type { Finding } from '../findings.js';
import type { ValidationLog } from '../log-format.js';
import { escapeControlCharacters } from './common.js';

const location = (finding: Finding): string =>
  `${finding.path}${finding.pointer.length > 0 ? `#${finding.pointer}` : ''}`;

/**
 * finding 1건의 두 줄. `detail` 을 함께 싣는 이유: 같은 규칙이 같은 위치에서 다른 사유로 여러 번
 * 걸릴 수 있어 detail 없이는 같은 줄이 두 번 나온다. `detail` 에는 설계상 검사 대상 본문이나
 * 검출된 값이 들어가지 않으므로 그대로 실어도 안전하다.
 */
const findingLines = (finding: Finding): readonly string[] => [
  escapeControlCharacters(
    `[${finding.level}/${finding.status}] ${finding.ruleId} ${finding.tc} ${location(finding)}`.trimEnd(),
  ),
  ...(finding.detail.kind === 'none'
    ? []
    : [escapeControlCharacters(`  detail: ${JSON.stringify(finding.detail)}`)]),
  `  ${finding.messageKo}`,
];

/** 사람이 읽는 요약. 판정과 건수는 로그의 파생 summary 를 그대로 쓴다. */
export const formatSummary = (target: string, log: ValidationLog): string => {
  const reported = log.findings.filter((finding) => finding.status !== 'pass');
  return [
    `target: ${escapeControlCharacters(target)} (files=${log.target.files.length})`,
    `verdict: ${log.summary.verdict} (reject=${log.summary.rejectCount} warn=${log.summary.warnCount} info=${log.summary.infoCount} server_only=${log.summary.serverOnlyCount})`,
    `standard: ${log.standardVersion} validator: ${log.validatorVersion}`,
    ...reported.flatMap(findingLines),
  ].join('\n');
};
