// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 좁힘 표기 — 값을 버리고 "같은 값인가"만 남기는 자리표시자.
 *
 * 표기가 **두 단계**다. 이유는 판별자가 값에서 나오면 그 판별자 자체가 값을 되짚는 통로가 되기
 * 때문이다.
 *
 * 1. **발행 전(내부)** — `redactionMarker(value)` 가 값의 결정적 판별자를 만든다. 한 실행 안에서
 *    서로 다른 값을 구별하는 것이 유일한 목적이다(구별이 없으면 `dedupeFindings` 가 **다른 파일의
 *    검출을 1건으로 접는다**. 실측: 이름 길이가 같은 AWS 키 파일 2개의 R06 fail 이 1건이 됐다).
 * 2. **발행 시점** — `canonicalMarkers` 가 로그 안의 서로 다른 표기를 **이 로그 안의 순번**으로
 *    다시 매긴다. 발행되는 값은 좁힘 자리의 좌표(순번)이지 값의 함수가 아니다.
 *
 * 2단계가 있어야 하는 이유: 값만으로 만든 판별자는 후보 공간이 좁은 값(휴대폰 번호는 8×10^8,
 * 사번은 그보다 작다)에서 **전수 대입으로 사실상 유일하게 복원된다**. 게다가 전역 고정 함수라
 * 한 번 만든 대응표를 모든 로그에 재사용할 수 있다(rainbow table). 순번은 로그 밖에서 의미가
 * 없으므로 두 성질이 함께 사라진다 — 대입해 볼 대상 자체가 없고, 같은 값이라도 다른 로그에서는
 * 다른 순번이다.
 *
 * 남는 단서는 하나다: **같은 로그 안 좁힘들 사이의 상대 순서**. 그것으로는 후보를 하나로 좁히지
 * 못한다(가진 정보가 log2(n!) 비트이고 개별 값에 대한 검증 수단이 아니다).
 *
 * 순번 매기기는 **결정적이고 멱등**이다 — 같은 대상은 언제 어디서 돌려도 같은 로그를 내야 서버
 * 재검 대조가 diff 로 무너지지 않는다. 정렬된 서로 다른 표기에 1부터 붙이므로 (a) 같은 입력이면
 * 같은 순번이고, (b) 이미 순번인 로그를 다시 매겨도 그대로다.
 */

/** 판별자 길이(hex 자리 수). 표기 길이가 고정이라 순번 표기와 자리수가 같다. */
const MARKER_DIGEST_HEX = 8;

/**
 * FNV-1a 64비트. **암호 해시가 아니다** — 쓰임이 한 실행 안의 판별자다.
 *
 * 64비트 상태를 16비트 조각 넷(`h0` 이 최하위)으로 나눠 number 로 계산한다. BigInt 로 곱하면 코드
 * 유닛마다 BigInt 를 새로 만들어, 길이 수천의 pointer 를 수천 번 좁히는 입력(깊은 중첩 문서)에서
 * 이 함수 하나가 실행 시간 전부였다(r9: 파일당 수 초). **출력은 BigInt 구현과 비트 단위로
 * 같다** — 발행 순번이 판별자의 정렬 순서로 매겨지므로(아래 `ordinalMap`) 값이 바뀌면 같은 대상에서
 * SDK 와 서버의 순번이 갈린다(`test/redaction.test.ts` 가 BigInt 참조 구현과 대조한다).
 *
 * 곱셈: prime = 2^40 + 0x1b3 이므로 조각 곱은 `hi*0x1b3` 와 두 조각 아래(`<< 32` 후 `<< 8`)의 `*0x100`
 * 이다. 한 조각의 부분합은 `0xffff*0x1b3 + 0xffff*0x100 + 올림 < 2^26` 이라 비트 연산 범위 안이다.
 */
const FNV_PRIME_LOW = 0x1b3;
const FNV_PRIME_SHIFTED = 0x100;
const LIMB_BITS = 16;
const LIMB_MASK = 0xffff;
const LIMB_HEX = 4;

/** 코드 유닛을 바이트 둘로 나눠 섞기 위한 값. */
const LOW_BYTE = 0xff;
const BYTE_BITS = 8;

const HEX_BASE = 16;

const hexLimb = (limb: number): string => limb.toString(HEX_BASE).padStart(LIMB_HEX, '0');

/**
 * 값의 결정적 판별자. 원문은 버리고 "같은 값인가"만 남긴다. 64비트 해시의 상위 32비트(hex 8자리)다.
 *
 * 내장 해시(`node:crypto`)를 쓰지 않는 이유는 이 패키지의 검사기와 실행부가 `node:` 내장 모듈을
 * import 하지 않기 때문이다(파일시스템 격리 경계를 `test/boundary.test.ts` 가 고정한다).
 * 암호 강도가 필요 없는 것은 이 값이 **발행되지 않기** 때문이다 — 발행 경계에서 순번으로 바뀐다.
 */
const digest = (value: string): string => {
  // 조각을 지역 number 로 둔다 — 코드 유닛마다 배열이나 BigInt 를 만들지 않는다.
  // FNV-1a 64비트 offset basis 0xcbf29ce484222325 의 16비트 조각(최하위부터).
  let h0 = 0x2325;
  let h1 = 0x8422;
  let h2 = 0x9ce4;
  let h3 = 0xcbf2;
  for (let index = 0; index < value.length * 2; index += 1) {
    const code = value.charCodeAt(index >> 1);
    const x0 = h0 ^ ((index & 1) === 0 ? code & LOW_BYTE : code >> BYTE_BITS);
    const t0 = x0 * FNV_PRIME_LOW;
    const t1 = h1 * FNV_PRIME_LOW + (t0 >>> LIMB_BITS);
    const t2 = h2 * FNV_PRIME_LOW + x0 * FNV_PRIME_SHIFTED + (t1 >>> LIMB_BITS);
    const t3 = h3 * FNV_PRIME_LOW + h1 * FNV_PRIME_SHIFTED + (t2 >>> LIMB_BITS);
    h0 = t0 & LIMB_MASK;
    h1 = t1 & LIMB_MASK;
    h2 = t2 & LIMB_MASK;
    h3 = t3 & LIMB_MASK;
  }
  return `${hexLimb(h3)}${hexLimb(h2)}`.slice(0, MARKER_DIGEST_HEX);
};

const markerOf = (id: string): string => `<redacted:id=${id}>`;

/**
 * 좁힘 표기를 만든다. 값 자체는 버리고 판별자만 남긴다 — **길이도 남기지 않는다**(원문 길이는
 * 후보 공간을 좁혀 주는 단서다). 이 표기는 발행 전 형태다(파일 머리말 참조).
 */
export const redactionMarker = (value: string): string => markerOf(digest(value));

/** 이 로그 안의 순번으로 만든 발행 표기. 자리수가 판별자와 같아 정렬 순서가 보존된다. */
export const orderedMarker = (ordinal: number): string =>
  markerOf(ordinal.toString(HEX_BASE).padStart(MARKER_DIGEST_HEX, '0'));

const MARKER_BODY = `<redacted:id=[0-9a-f]{${String(MARKER_DIGEST_HEX)}}>`;

/** 문자열 **전체**가 좁힘 표기인가. 좁힘을 멱등으로 만드는 관문이다. */
const WHOLE_MARKER = new RegExp(`^${MARKER_BODY}$`);

/** 문자열 **안의** 좁힘 표기들. pointer 처럼 표기가 구조 안에 박히는 자리 때문에 필요하다. */
const EMBEDDED_MARKER = new RegExp(MARKER_BODY, 'g');

/**
 * 이미 좁혀진 값인가. 이것을 통과시켜 좁힘을 **멱등**으로 만든다 — 로그를 역직렬화할 때 findings
 * 를 다시 만들므로, 멱등이 아니면 왕복마다 표기가 달라져 서버 재검 대조가 diff 로 무너진다.
 */
export const isRedactionMarker = (value: string): boolean => WHOLE_MARKER.test(value);

/** 값 안의 모든 좁힘 표기(중복 포함). 구조를 훑으므로 새 필드가 생겨도 자동으로 걸린다. */
const markersIn = (value: unknown): readonly string[] => {
  if (typeof value === 'string') {
    return value.match(EMBEDDED_MARKER) ?? [];
  }
  if (Array.isArray(value)) {
    return value.flatMap(markersIn);
  }
  return value === null || typeof value !== 'object' ? [] : Object.values(value).flatMap(markersIn);
};

/**
 * 표기 → 순번 표기. **정렬된** 서로 다른 표기에 1부터 붙인다.
 *
 * 정렬 순서로 붙이는 것이 계약이다. 표기 길이가 모두 같고 접두사도 같으므로, 순번 표기는 원래
 * 표기들의 상대 순서를 그대로 보존한다 — 정렬된 로그가 다시 매긴 뒤에도 정렬 상태로 남고,
 * 이미 순번인 로그를 다시 매기면 항등이다(멱등).
 */
const ordinalMap = (markers: readonly string[]): ReadonlyMap<string, string> =>
  new Map(
    [...new Set(markers)]
      .sort()
      .map((marker, index) => [marker, orderedMarker(index + 1)] as const),
  );

const rewrite = (value: unknown, mapping: ReadonlyMap<string, string>): unknown => {
  if (typeof value === 'string') {
    return value.replace(EMBEDDED_MARKER, (marker) => mapping.get(marker) ?? marker);
  }
  if (Array.isArray(value)) {
    return value.map((item) => rewrite(item, mapping));
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, rewrite(child, mapping)]),
  );
};

/**
 * 발행 경계. 값에서 나온 판별자를 **이 로그 안의 순번**으로 다시 매긴 새 값을 낸다(입력을
 * 변이하지 않는다). 대응은 한 번에 적용되므로 순번과 판별자가 우연히 같아도 뒤섞이지 않는다.
 */
export const canonicalMarkers = <T>(value: T): T =>
  rewrite(value, ordinalMap(markersIn(value))) as T;
