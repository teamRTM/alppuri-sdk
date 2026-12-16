// SPDX-License-Identifier: Apache-2.0
/**
 * 태스크 유형별 허용 평가 지표 집합.
 *
 * `evaluate(model_id, model, dataset)` 의 결과가 태스크 유형과 정렬되는지 판정하는 근거다
 * (규칙 W16). 같은 지표가 여러 태스크에 들어가는 것은 의도된 것이다 — 예를 들어 roc_auc 는
 * 분류와 이상감지 모두에서 쓴다. 중복 금지는 **한 집합 안에서**만 성립한다.
 */

export type TaskKind = 'classification' | 'regression' | 'anomaly_detection';

/** 태스크 유형 목록(선언 순서). */
export const TASK_KINDS: readonly TaskKind[] = [
  'classification',
  'regression',
  'anomaly_detection',
];

export const ALLOWED_METRICS: Readonly<Record<TaskKind, readonly string[]>> = {
  classification: [
    'accuracy',
    'precision',
    'recall',
    'f1',
    'roc_auc',
    'pr_auc',
    'confusion_matrix',
  ],
  regression: ['mae', 'mse', 'rmse', 'mape', 'r2'],
  anomaly_detection: [
    'precision_at_k',
    'recall_at_k',
    'roc_auc',
    'pr_auc',
    'false_alarm_rate',
    'detection_delay',
  ],
};

/** 태스크 유형의 허용 지표 집합. */
export const allowedMetricsFor = (task: TaskKind): readonly string[] => ALLOWED_METRICS[task];

/** 지표가 그 태스크 유형에서 허용되는지. */
export const isAllowedMetric = (task: TaskKind, metric: string): boolean =>
  ALLOWED_METRICS[task].includes(metric);

/** 선언한 지표 중 태스크 유형과 정렬되지 않은 것을 모은다(W16 판정 입력). */
export const collectMisalignedMetrics = (
  task: TaskKind,
  metrics: readonly string[],
): readonly string[] => metrics.filter((metric) => !isAllowedMetric(task, metric));
