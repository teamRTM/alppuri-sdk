// SPDX-License-Identifier: AGPL-3.0-only
/**
 * W13~W18 — 권고 6건. 등재를 막지 않고 `level: warn` 으로만 나온다.
 *
 * 어휘 사전과 문서 양식 규칙을 **데이터로** 둔다. 권고는 시간이 가면 늘어나므로 표를 고치는
 * 일이 코드를 고치는 일이 되지 않게 한다. W16 의 허용 지표 집합은 이 파일이 다시 적지 않고
 * 표준 패키지(`collectMisalignedMetrics`)에서 끌어온다 — 두 곳에 적으면 어긋난다.
 */
import type { TaskKind } from '@alppuri/standards';
import { collectMisalignedMetrics, TASK_KINDS } from '@alppuri/standards';

import type { TargetDocument } from '../documents.js';
import { envelopeViews, isRecord, joinPointer, modelBodies } from '../documents.js';
import type { Finding } from '../findings.js';
import { makeFinding } from '../findings.js';
import type { FileSource } from '../ports.js';
import { attemptFileAccess } from '../ports.js';

/** W13. AAS(Asset Administration Shell) 장기 정합용 예약 필드. 비어 있어도 두는 것이 권고다. */
const SEMANTIC_ID_KEY = 'semanticId';

/** W14. 비권장 어휘 → ISA-95 권장 어휘. */
export const ISA95_VOCABULARY: Readonly<Record<string, string>> = {
  batch: 'lot',
  run: 'lot',
  sub_batch: 'sublot',
  subbatch: 'sublot',
  machine: 'equipment',
  device: 'equipment',
  tool: 'equipment',
  line: 'work_center',
  cell: 'work_center',
  part: 'material',
  item: 'material',
  job: 'work_order',
};

/** W15. DQC-V 6차원. */
export const DQCV_DIMENSIONS: readonly string[] = [
  'completeness',
  'validity',
  'uniqueness',
  'timeliness',
  'consistency',
  'accuracy',
];

/** W15. 판정 기록이 놓일 수 있는 meta 키(어느 이름으로 와도 인정한다). */
const QUALITY_KEYS: readonly string[] = ['quality', 'data_quality', 'dqcv'];

/** W17. 문서형 산출물 frontmatter 필수 키. */
export const REQUIRED_FRONTMATTER_KEYS: readonly string[] = ['doc', 'version', 'updated'];

/** W17. 금지 용어. */
export const FORBIDDEN_DOC_TERMS: readonly string[] = ['§', 'TBD', 'TODO', 'FIXME'];

/** W18. 공통 수준 경계가 담아야 하는 필드. */
export const COVERAGE_BOUNDARY_FIELDS: readonly string[] = [
  'process_types',
  'sensor_config',
  'material_conditions',
];

const COVERAGE_BOUNDARY_KEY = 'coverage_boundary';

const missingRecord = (
  ruleId: 'W13' | 'W15' | 'W18',
  path: string,
  pointer: string,
  missing: readonly string[],
): Finding =>
  makeFinding(ruleId, 'fail', {
    path,
    pointer,
    detail: { kind: 'missing-record', missing },
  });

/** W13 — `semanticId` 예약 필드 부재. 빈 문자열은 "두었다"로 본다. */
export const checkSemanticId = (document: TargetDocument): readonly Finding[] =>
  modelBodies(document).flatMap((model) =>
    SEMANTIC_ID_KEY in model.body
      ? []
      : [
          missingRecord('W13', document.path, joinPointer(model.pointer, SEMANTIC_ID_KEY), [
            SEMANTIC_ID_KEY,
          ]),
        ],
  );

/** meta 와 `meta.product` 의 키를 모은다(어휘 대조 범위). */
const vocabularyKeys = (meta: Record<string, unknown>): readonly (readonly [string, string])[] => {
  const product = meta.product;
  return [
    ...Object.keys(meta).map((key) => [key, joinPointer('', 'meta', key)] as const),
    ...(isRecord(product)
      ? Object.keys(product).map((key) => [key, joinPointer('', 'meta', 'product', key)] as const)
      : []),
  ];
};

/**
 * 표에서 권장 어휘를 찾는다. **자기 속성만 본다** — 일반 객체 인덱싱이면 `constructor`,
 * `toString`, `__proto__` 같은 meta 키가 프로토타입 멤버(함수, 객체)를 끌어오고, 그 값이
 * detail 에 실려 우리 로그가 자기 발행 스키마를 어긴다(함수는 `JSON.stringify` 가 키째로 지운다).
 */
const preferredTerm = (key: string): string | undefined =>
  Object.hasOwn(ISA95_VOCABULARY, key) ? ISA95_VOCABULARY[key] : undefined;

/** W14 — ISA-95 어휘 비정렬. 권장 어휘를 함께 낸다. */
export const checkVocabulary = (documents: readonly TargetDocument[]): readonly Finding[] =>
  envelopeViews(documents).flatMap((view) =>
    vocabularyKeys(view.meta).flatMap(([key, pointer]) => {
      const preferred = preferredTerm(key);
      return preferred === undefined
        ? []
        : [
            makeFinding('W14', 'fail', {
              path: view.path,
              pointer,
              detail: { kind: 'vocabulary', found: key, preferred },
            }),
          ];
    }),
  );

/** W15 — DQC-V 판정 기록 누락. 어느 키로 왔든 6차원이 다 있으면 침묵한다. */
export const checkDataQualityRecord = (documents: readonly TargetDocument[]): readonly Finding[] =>
  envelopeViews(documents).flatMap((view) => {
    const record = QUALITY_KEYS.map((key) => view.meta[key]).find(isRecord);
    const missing = DQCV_DIMENSIONS.filter(
      (dimension) => !(record !== undefined && dimension in record),
    );
    return missing.length === 0
      ? []
      : [missingRecord('W15', view.path, joinPointer('', 'meta'), missing)];
  });

const isTaskKind = (value: unknown): value is TaskKind => TASK_KINDS.some((kind) => kind === value);

/** 지표 항목에서 이름을 뽑는다(문자열 또는 `{name}` 객체). */
const metricNames = (metrics: unknown): readonly string[] =>
  Array.isArray(metrics)
    ? metrics.flatMap((metric) => {
        if (typeof metric === 'string') {
          return [metric];
        }
        return isRecord(metric) && typeof metric.name === 'string' ? [metric.name] : [];
      })
    : [];

/** W16 — 평가 지표와 태스크 유형 비정렬. 허용 집합은 표준 패키지가 정본이다. */
export const checkMetricAlignment = (document: TargetDocument): readonly Finding[] => {
  if (document.kind !== 'evaluation-report' || !isRecord(document.value)) {
    return [];
  }
  const task = document.value.task;
  if (!isTaskKind(task)) {
    return [];
  }
  const misaligned = collectMisalignedMetrics(task, metricNames(document.value.metrics));
  return misaligned.length === 0
    ? []
    : [
        makeFinding('W16', 'fail', {
          path: document.path,
          pointer: joinPointer('', 'metrics'),
          detail: { kind: 'metrics-misaligned', task, misaligned },
        }),
      ];
};

const FRONTMATTER_FENCE = '---';

/** frontmatter 블록의 키 목록. 블록이 없으면 `null`. */
const frontmatterKeys = (lines: readonly string[]): readonly string[] | null => {
  if (lines[0] !== FRONTMATTER_FENCE) {
    return null;
  }
  const end = lines.indexOf(FRONTMATTER_FENCE, 1);
  return end === -1
    ? null
    : lines.slice(1, end).flatMap((line) => /^([A-Za-z_][A-Za-z0-9_-]*):/.exec(line)?.[1] ?? []);
};

/** 헤딩 위계가 한 단계 넘게 뛰는지. */
const hasHeadingJump = (lines: readonly string[]): boolean =>
  lines
    .flatMap((line) => /^(#{1,6})\s/.exec(line)?.[1]?.length ?? [])
    .some((level, index, levels) => level > (levels[index - 1] ?? 0) + 1);

/** 문서 1건의 양식 이탈 목록(정렬됨). */
export const documentFormatIssues = (text: string): readonly string[] => {
  const lines = text.split('\n');
  const keys = frontmatterKeys(lines);
  return [
    ...FORBIDDEN_DOC_TERMS.filter((term) => text.includes(term)).map(
      (term) => `forbidden_term:${term}`,
    ),
    ...(keys === null
      ? ['frontmatter_missing']
      : REQUIRED_FRONTMATTER_KEYS.filter((key) => !keys.includes(key)).map(
          (key) => `frontmatter_key_missing:${key}`,
        )),
    ...(hasHeadingJump(lines) ? ['heading_hierarchy'] : []),
  ].sort();
};

const MARKDOWN_EXTENSION = '.md';

/**
 * W17 — 문서형 산출물 양식 이탈.
 *
 * 읽기는 파일별로 실패를 값으로 받는다 — 권한 없는 파일이나 상한을 넘는 파일 **하나** 때문에
 * 런 전체가 죽으면 사용자는 아무 판정도 못 받는다. 읽지 못한 파일은 판정하지 않고, 그 사실은
 * 로그의 파일 항목이 사유 코드로 싣는다(사각지대를 조용히 두지 않는다).
 */
export const checkDocumentFormat = (files: FileSource): readonly Finding[] =>
  [...files.list()]
    .filter((path) => path.endsWith(MARKDOWN_EXTENSION))
    .sort()
    .flatMap((path) => {
      const text = attemptFileAccess(() => files.read(path));
      if (!text.ok) {
        return [];
      }
      const issues = documentFormatIssues(text.value);
      return issues.length === 0
        ? []
        : [makeFinding('W17', 'fail', { path, detail: { kind: 'doc-format', issues } })];
    });

/** W18 — 공통 수준 경계 미선언. 부분 선언은 빠진 필드만 짚는다. */
export const checkCoverageBoundary = (document: TargetDocument): readonly Finding[] =>
  modelBodies(document).flatMap((model) => {
    const boundary = model.body[COVERAGE_BOUNDARY_KEY];
    const pointer = joinPointer(model.pointer, COVERAGE_BOUNDARY_KEY);
    if (!isRecord(boundary)) {
      return [missingRecord('W18', document.path, pointer, [COVERAGE_BOUNDARY_KEY])];
    }
    const missing = COVERAGE_BOUNDARY_FIELDS.filter((field) => !(field in boundary)).sort();
    return missing.length === 0 ? [] : [missingRecord('W18', document.path, pointer, missing)];
  });

/** warn 6건을 한 번에 판정한다. */
export const checkWarnings = (
  files: FileSource,
  documents: readonly TargetDocument[],
): readonly Finding[] => [
  ...documents.flatMap(checkSemanticId),
  ...checkVocabulary(documents),
  ...checkDataQualityRecord(documents),
  ...documents.flatMap(checkMetricAlignment),
  ...checkDocumentFormat(files),
  ...documents.flatMap(checkCoverageBoundary),
];
