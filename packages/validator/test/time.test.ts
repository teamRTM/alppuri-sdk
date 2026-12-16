// SPDX-License-Identifier: AGPL-3.0-only
import { loadSchemaFile } from '@alppuri/standards';
import { describe, expect, it } from 'vitest';

import { OFFSET_DATETIME_PATTERN, offsetEpochMs } from '../src/time.js';

/**
 * 이 패키지는 허브(`@alppuri/shared`)를 import 하지 않으므로(D3 단방향 의존) 시간값 판정
 * 어휘를 한 벌 더 갖는다. **사본이 조용히 갈리지 않게** 표준 봉투 스키마의 `timestamp`
 * 패턴과 기계로 대조한다 — 이 대조가 사본을 허용하는 근거다.
 */

const envelopeTimestampPattern = (): string => {
  const schema = loadSchemaFile('envelope.schema.json') as {
    $defs?: { meta?: { properties?: { timestamp?: { pattern?: string } } } };
  };
  const pattern = schema.$defs?.meta?.properties?.timestamp?.pattern;

  if (pattern === undefined) {
    throw new Error('envelope.schema.json 의 timestamp 패턴을 찾지 못했다');
  }

  return pattern;
};

describe('시간값 형식 판정', () => {
  it('표준 봉투 스키마의 timestamp 패턴과 같은 어휘다', () => {
    expect(OFFSET_DATETIME_PATTERN.source).toBe(envelopeTimestampPattern());
  });

  it.each(['2026-08-19T09:00:00Z', '2026-08-19T09:00:00.000Z', '2026-08-19T18:00:00+09:00'])(
    '%s 는 offset 이 명시된 순간이다',
    (value) => {
      expect(offsetEpochMs(value)).toBe(Date.parse('2026-08-19T09:00:00.000Z'));
    },
  );

  it('소수 자리는 그대로 살린다 (밀리초를 버리지 않는다)', () => {
    expect(offsetEpochMs('2026-08-19T09:00:00.123Z')).toBe(
      Date.parse('2026-08-19T09:00:00.000Z') + 123,
    );
  });

  it.each([
    // eslint-disable-next-line no-restricted-syntax -- 거부를 증명하는 입력이다.
    '2026-08-19T09:00:00',
    '2026-08-19',
    // eslint-disable-next-line no-restricted-syntax -- offset 표기가 어긋난 입력(거부 증명).
    '2026-08-19T09:00:00+0900',
    '어제',
    '',
  ])('%s 는 판정 불가다 (로컬 해석으로 열리지 않는다)', (value) => {
    expect(offsetEpochMs(value)).toBeUndefined();
  });

  it('문자열이 아닌 값과 존재하지 않는 날짜도 판정 불가다', () => {
    expect(offsetEpochMs(undefined)).toBeUndefined();
    expect(offsetEpochMs(0)).toBeUndefined();
    expect(offsetEpochMs('2026-13-45T00:00:00Z')).toBeUndefined();
  });
});
