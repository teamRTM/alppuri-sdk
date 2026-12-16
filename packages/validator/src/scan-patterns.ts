// SPDX-License-Identifier: AGPL-3.0-only
/**
 * 검출 패턴 데이터 — R06(시크릿)과 R09(개인정보)의 패턴 집합, 그리고 그 위의 판정 도구.
 *
 * **이 모듈은 잎이다**(같은 패키지의 어떤 모듈도 import 하지 않는다). 이유가 있다: 순회 엔진
 * (`checks/text-scan.ts`)뿐 아니라 **노출 규약**(`findings.ts` 의 `isDetectable`)도 같은 패턴
 * 집합을 읽어야 하는데, 패턴을 `checks/` 안에 두면 `findings → checks → findings` 순환 import 가
 * 된다. 데이터를 검사기 밖으로 올려 양쪽이 같은 정본을 읽게 한다.
 *
 * 세 가지가 설계 결정이다.
 * 1. **패턴은 데이터다.** 새 패턴을 넣는 일이 코드 변경이 아니라 배열 한 줄 추가가 되게 한다.
 * 2. **정규식은 선형에 가깝게 돈다.** 중첩 수량자(`(a+)+`)뿐 아니라 **인접 모호 수량자**
 *    (`\s*X?\s*` 처럼 상한 없는 수량자 둘 사이에 optional 구분자)도 금지다 — 후자는 중첩이 없어도
 *    분할 가지가 O(n) 이라 매칭이 이차식이 된다(polynomial ReDoS). 상한을 닫아 분할 가지를
 *    **입력과 무관한 상수**로 묶는다. 형태가 아니라 **실측 증가율**로 확인한다
 *    (`test/secrets-pii.test.ts` 의 스케일링 가드).
 * 3. **검출된 값은 밖으로 나가지 않는다.** 판정 결과는 (패턴 id, 건수)뿐이다.
 */

export type ScanPattern = {
  /** 리포트에 실리는 패턴 식별자. 값이 아니라 이 id 만 남는다. */
  readonly id: string;
  readonly descriptionKo: string;
  /** `g` 플래그가 붙은 정규식. 중첩 수량자와 인접 모호 수량자(`\s*X?\s*`) 금지. */
  readonly regex: RegExp;
  /** 형식 위에 추가 검증(예: 체크섬)이 필요할 때. 없으면 형식 일치가 곧 검출이다. */
  readonly verify?: (match: string) => boolean;
};

/** 자격증명 값에 쓰일 수 있는 문자. 환경변수 참조(`${X}`)와 마스킹(`<REDACTED>`)을 배제한다. */
const VALUE = '[A-Za-z0-9/+=._-]';

/** 자격증명을 담는 흔한 키 이름. */
const CREDENTIAL_KEYS =
  'api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password|passwd';

export const SECRET_PATTERNS: readonly ScanPattern[] = [
  {
    id: 'aws-access-key-id',
    descriptionKo: 'AWS 형식 액세스 키 식별자(AKIA + 대문자, 숫자 16자).',
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    id: 'aws-secret-access-key',
    descriptionKo: 'AWS 형식 비밀 액세스 키 대입.',
    regex: new RegExp(`\\baws_secret_access_key\\s*[:=]\\s*${VALUE}{20,}`, 'gi'),
  },
  {
    id: 'pem-private-key-block',
    descriptionKo: 'PEM private key 블록 머리글.',
    regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
  },
  {
    id: 'license-key-assignment',
    descriptionKo: '라이선스 키 대입.',
    regex: new RegExp(`\\blicen[cs]e[_-]?key\\s*[:=]\\s*${VALUE}{8,}`, 'gi'),
  },
  {
    id: 'segmented-license-key',
    descriptionKo: '5자 묶음을 하이픈으로 이은 라이선스 키 문자열.',
    regex: /\b[A-Z0-9]{5}(?:-[A-Z0-9]{5}){3,}\b/g,
  },
  {
    id: 'credential-assignment',
    descriptionKo: 'API 키, 토큰, 비밀번호 대입.',
    regex: new RegExp(`\\b(?:${CREDENTIAL_KEYS})\\s*[:=]\\s*${VALUE}{8,}`, 'gi'),
  },
];

const RRN_LABELS = '주민등록번호|주민번호|rrn|resident[_-]?registration[_-]?number|jumin';

const ROLE_LABELS = '작업자|담당자|근무자|검사자|operator';

/** 흔한 한국 성씨. 이름 판정의 첫 음절 조건이다(데이터로 둔다). */
const SURNAMES =
  '김|이|박|최|정|강|조|윤|장|임|한|오|서|신|권|황|안|송|전|홍|고|문|양|손|배|백|허|유|남|심|노|하|곽|성|차|주|우|구|나|민|진|지|엄|채|원|천|방|공|현|함|변|염|여|추|도|소|석|선|설|마|길|연|위|표|명|기|반|왕|옥|육|인|맹|제|모|탁|국|어|편|용';

/** 이름 뒤 경계: 한글이 바로 이어지거나 공백 뒤에 한글 어절이 오면 산문으로 보고 배제한다. */
const NAME_BOUNDARY = '(?![가-힣])(?![ \\t]+[가-힣])';

/**
 * 라벨과 값 사이의 공백류 상한. **인접 모호 수량자를 만들지 않는다.**
 *
 * `\s*[:=]?\s*` 처럼 상한 없는 수량자 둘 사이에 optional 구분자를 두면, 길이 n 인 공백 런을
 * (앞 k, 뒤 n-k) 로 나누는 가지가 O(n) 가지라 매칭 실패까지 O(n²) 를 쓴다(polynomial ReDoS:
 * 입력 2배 → 시간 4배). 중첩 수량자가 없어도 폭발하므로 형태 검사만으로는 못 막는다.
 *
 * 상한을 64 로 닫아 분할 가지를 65×65 = **입력과 무관한 상수**로 묶는다. 폭이 좁으면(예: 4)
 * 선형성은 같지만 **검출력이 준다** — 실제 선언 문서는 값을 다음 줄로 넘기거나(`작업자:\n  김철수`)
 * markdown 표로 정렬해(`| 작업자      | 김철수 |`) 라벨과 값을 띄운다. 그래서 개행을 포함하고
 * 폭을 64 로 둔다. `\s` 대신 명시적 문자 클래스를 쓰는 것은 상한을 못박기 위한 것이다.
 */
const SPACE = '[ \\t\\r\\n]{0,64}';

/** 공백류가 최소 1개는 있어야 하는 자리(구분자 없는 갈래). */
const SPACE_REQUIRED = '[ \\t\\r\\n]{1,64}';

/**
 * 라벨과 값을 가르는 구분자 — **두 갈래를 나눠 둔다.**
 *
 * `:` 와 `=` 는 "라벨: 값" 이라는 대입이라, 뒤에 오는 것이 값이라는 신호가 강하다.
 * `|` 는 다르다. 그것은 markdown **표 칸 경계**일 뿐이라 옆 칸에 아무 단어나 올 수 있다 —
 * 표 칸을 대입과 같이 취급하면 `| 작업자 | 주간 |` 처럼 역할어 옆에 평범한 2음절 단어가 온
 * 표가 통째로 개인정보 검출이 된다(성씨 1음절과 겹치는 단어가 흔하다: 주간, 신규, 전체,
 * 오전, 최근, 서울). 그렇다고 `|` 를 빼면 표 안의 진짜 이름이 통째로 빠져나간다.
 * 그래서 **인정하되 폭을 좁힌다** — `|` 갈래는 성씨 + 정확히 2음절만 이름으로 본다.
 */
const COLON_DELIMITER = '[:=]';

const TABLE_DELIMITER = '\\|';

/** 라벨 뒤 간격. 구분자는 선택이다(값이 숫자라 표 칸 오탐 위험이 없는 자리에서만 쓴다). */
const GAP = `${SPACE}(?:[:=|]${SPACE})?`;

/** 대입 구분자 갈래의 간격. **여기서만** 1~3음절 이름을 인정한다. */
const LABELED_GAP = `${SPACE}${COLON_DELIMITER}${SPACE}`;

/** 표 칸 갈래의 간격. 옆 칸에 아무 단어나 오므로 성씨 + 2음절만 인정한다. */
const TABLE_GAP = `${SPACE}${TABLE_DELIMITER}${SPACE}`;

/** 구분자가 없는 갈래의 간격(공백류만). 여기서도 성씨 + 2음절만 인정한다. */
const PLAIN_GAP = SPACE_REQUIRED;

/**
 * 이름 자리에 올 수 없는 일반 명사. 흔한 성씨 1음절이 이 단어들의 첫 음절과 같아서, 형태만으로는
 * `작업자: 이름` 같은 필드 목록 표기와 사람 이름을 가릴 수 없다. 데이터로 두고 늘린다.
 */
export const NAME_STOPWORDS: readonly string[] = [
  '이름',
  '성명',
  '성별',
  '정보',
  '정의',
  '정책',
  '목록',
  '명단',
  '번호',
  '코드',
  '계정',
  '서명',
  '확인',
  '없음',
  '있음',
  '조회',
  '조건',
  '조치',
  '주소',
  '연락',
  '연락처',
  '이력',
  '기준',
  '구분',
  '방법',
  '미정',
  '해당',
  '참고',
  '비고',
  '제외',
  '대상',
  // 표 칸에서 실측된 오탐. 성씨 1음절과 첫 음절이 겹치는 평범한 2음절 단어들이다.
  '주간',
  '신규',
  '전체',
  '오전',
  '오후',
  '최근',
  '서울',
];

/**
 * 매치의 **끝이 이름 자리**이므로, 그 자리가 일반 명사면 사람 이름으로 보지 않는다.
 * 정규식을 늘리는 대신 이 훅으로 처리한다(패턴 하나가 복잡해지면 ReDoS 위험도 함께 커진다).
 */
export const isPersonName = (match: string): boolean =>
  !NAME_STOPWORDS.some((word) => match.endsWith(word));

/** 주민등록번호 형식(13자리, 하이픈 선택). */
const RRN_SHAPE = '[0-9]{6}-?[1-8][0-9]{6}';

/** 체크섬 대상 자리 수(13번째는 검증 대상이 아니라 검증 결과다). */
const RRN_BODY_LENGTH = 12;

/**
 * 체크섬 가중치. 공표된 표는 `2,3,4,5,6,7,8,9,2,3,4,5` 이고 그것은 `(자리 % 8) + 2` 와 같다.
 * 표를 배열로 두면 자리마다 배열 접근에 도달 불가능한 기본값 분기가 생기므로 닫힌 식으로 쓴다
 * (표와 같다는 것은 `test/secrets-pii.test.ts` 가 자리별로 대조한다).
 */
export const residentNumberWeight = (position: number): number => (position % 8) + 2;

/**
 * 주민등록번호 체크섬 검증. 하이픈 1개까지 허용하고, 형식이 아니면 거짓이다.
 * 입력 값을 밖으로 내지 않고 참, 거짓만 낸다.
 */
export const isValidResidentNumberChecksum = (value: string): boolean => {
  if (!new RegExp(`^${RRN_SHAPE}$`).test(value)) {
    return false;
  }
  const digits = [...value.replace('-', '')].map((char) => Number(char));
  const sum = digits
    .slice(0, RRN_BODY_LENGTH)
    .reduce((total, digit, position) => total + digit * residentNumberWeight(position), 0);
  return (11 - (sum % 11)) % 10 === digits[RRN_BODY_LENGTH];
};

export const PII_PATTERNS: readonly ScanPattern[] = [
  {
    id: 'kr-resident-registration-number',
    descriptionKo: '주민등록번호 형식이면서 체크섬까지 유효한 값.',
    regex: new RegExp(`(?<![0-9])${RRN_SHAPE}(?![0-9])`, 'g'),
    verify: isValidResidentNumberChecksum,
  },
  {
    id: 'kr-resident-registration-number-labeled',
    descriptionKo: '주민등록번호를 말하는 필드에 담긴 13자리 값(체크섬 무관).',
    regex: new RegExp(`(?:${RRN_LABELS})${LABELED_GAP}${RRN_SHAPE}(?![0-9])`, 'gi'),
  },
  {
    id: 'kr-mobile-phone',
    descriptionKo: '휴대전화번호(구분자 표기 또는 11자리 연속).',
    regex: /(?<![0-9])01[016789](?:[-. ][0-9]{3,4}[-. ][0-9]{4}|[0-9]{8})(?![0-9])/g,
  },
  {
    id: 'worker-name-labeled',
    descriptionKo: '역할어(작업자, 담당자 등)에 붙은 사람 이름.',
    regex: new RegExp(
      `(?:${ROLE_LABELS})(?:${LABELED_GAP}(?:${SURNAMES})[가-힣]{1,3}|(?:${TABLE_GAP}|${PLAIN_GAP})(?:${SURNAMES})[가-힣]{2})${NAME_BOUNDARY}`,
      'g',
    ),
    verify: isPersonName,
  },
  {
    id: 'worker-id-name-pair',
    descriptionKo: '사번 형식 식별자와 사람 이름의 인접 조합.',
    regex: new RegExp(
      `\\b[A-Z]{1,2}[0-9]{4,6}${PLAIN_GAP}(?:${SURNAMES})[가-힣]{1,3}${NAME_BOUNDARY}`,
      'g',
    ),
    verify: isPersonName,
  },
  {
    id: 'worker-employee-number-labeled',
    descriptionKo: '사번을 말하는 필드에 담긴 식별자.',
    regex: new RegExp(`사번${GAP}[A-Za-z]{0,3}[0-9]{4,6}(?![0-9])`, 'g'),
  },
];

/**
 * **로그 노출 전용** 거부 형태.
 *
 * R06, R09 의 판정 축(무엇을 reject 하는가)은 넓히지 않는다 — 여기 있는 형태는 문서 본문에서
 * 발견돼도 규칙 위반으로 보고되지 않고, **다른 규칙의 `detail` 이나 경로를 타고 로그로 새어
 * 나가는 것만** 막는다. 판정과 노출을 분리하는 이유: 이메일이나 토큰 형태를 reject 축에 넣으면
 * 연락처를 적은 정상 문서가 등재를 못 하게 되지만, 그 값이 로그에 평문으로 남는 것은 그와
 * 무관하게 막아야 한다(로그는 CI 와 허브로 전파되어 사후 정리가 불가능하다).
 */
const LOG_EXPOSURE_PATTERNS: readonly ScanPattern[] = [
  {
    id: 'email-address',
    descriptionKo:
      '이메일 주소 형태(도메인 끝이 알파벳이라 `pkg@1.2.0` 같은 버전 표기와 구분된다).',
    regex:
      /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,4}\.[A-Za-z]{2,24}/g,
  },
  {
    id: 'jwt-segment',
    descriptionKo: 'JWT 머리 조각(base64url 로 인코딩된 `{"` 로 시작한다).',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
  {
    id: 'prefixed-api-token',
    descriptionKo: '접두어가 붙은 API 토큰(`sk-`, `pk-`, `ghp_` 류).',
    regex: /\b(?:sk|pk|rk)-[A-Za-z0-9]{16,}\b|\b(?:ghp|gho|ghs|glpat)_[A-Za-z0-9]{16,}\b/g,
  },
  {
    id: 'resident-registration-number-shape',
    descriptionKo: '주민등록번호 형태(체크섬 무관). 노출 축에서는 형태만으로 거부한다.',
    regex: /(?<![0-9])[0-9]{6}-[1-8][0-9]{6}(?![0-9])/g,
  },
];

/**
 * 검출 대상 형태 전부. **로그 노출 규약의 마지막 관문**이 이 집합을 쓴다 —
 * R06, R09 가 가려 놓은 값이 다른 규칙의 `detail` 을 타고 같은 로그에 평문으로 들어가지 않게 한다.
 */
export const DETECTABLE_PATTERNS: readonly ScanPattern[] = [
  ...SECRET_PATTERNS,
  ...PII_PATTERNS,
  ...LOG_EXPOSURE_PATTERNS,
];

/** 문자열에서 이 패턴이 걸린 횟수. `verify` 가 있으면 형식 일치 위에 그것까지 통과한 것만 센다. */
export const countMatches = (pattern: ScanPattern, text: string): number => {
  const verify = pattern.verify;
  const matches = [...text.matchAll(pattern.regex)].map((match) => match[0]);
  return verify === undefined ? matches.length : matches.filter(verify).length;
};

/** 교대(alternation) 하나로 합친 정규식 소스. 각 가지를 비캡처 그룹으로 감싸 우선순위를 지킨다. */
const alternation = (patterns: readonly ScanPattern[]): string =>
  patterns.map((pattern) => `(?:${pattern.regex.source})`).join('|');

/** `verify` 가 반드시 있는 패턴. 타입으로 못박아 도달하지 않는 방어 분기를 만들지 않는다. */
type VerifiedPattern = ScanPattern & { readonly verify: (match: string) => boolean };

const isVerified = (pattern: ScanPattern): pattern is VerifiedPattern =>
  pattern.verify !== undefined;

/** `lastIndex` 를 만질 수 있는 사본. 공유 패턴 객체를 변이하지 않으려고 따로 둔다. */
const scanners = new WeakMap<RegExp, RegExp>();

const scannerFor = (regex: RegExp): RegExp => {
  const cached = scanners.get(regex);
  if (cached !== undefined) {
    return cached;
  }
  const made = new RegExp(regex.source, regex.flags);
  scanners.set(regex, made);
  return made;
};

/**
 * `verify` 를 통과한 매치가 하나라도 있는가. 첫 형식 일치가 곧 검출이 아니므로 훑되,
 * **전 매치 배열은 만들지 않고** 통과하는 순간 끝낸다.
 */
const hasVerifiedMatch = (pattern: VerifiedPattern, text: string): boolean => {
  const scanner = scannerFor(pattern.regex);
  scanner.lastIndex = 0;
  for (let match = scanner.exec(text); match !== null; match = scanner.exec(text)) {
    if (pattern.verify(match[0])) {
      return true;
    }
  }
  return false;
};

/** 값별 memo 상한. 좁힘 대상 값은 짧으므로(≤ 1KiB) 이 개수면 메모리는 MB 단위 아래다. */
const DETECTABLE_MEMO_LIMIT = 4096;

/** memo 에 담는 값의 길이 상한. 경로처럼 긴 값은 담지 않는다(재질의가 드물다). */
const MEMOIZABLE_LENGTH = 128;

/** 값 하나가 어느 패턴 집합에 걸리는지만 답하는 판정기. */
export type Detector = (value: string) => boolean;

/**
 * 패턴 집합 하나에서 판정기를 만든다. **탐침과 memo 를 집합마다 따로 둔다** — 판정 축과 노출 축이
 * 서로 다른 집합이라 답도 달라야 하기 때문이다(같은 memo 를 쓰면 한쪽 답이 다른 쪽으로 샌다).
 *
 * **불리언 하나를 얻는 데 전 매치 배열을 만들지 않는다.** 이 판정기는 로그 역직렬화에서 finding
 * 마다 불리므로 낭비가 입력 크기에 곱해진다(스키마를 완전히 만족하는 정상 로그 하나가 CPU 수십
 * 초를 쓴 적이 있다 — 거부되지도 않는 입력이다). 그래서 셋을 한다.
 * 1. `verify` 없는 패턴은 flag 별로 **하나의 교대**로 합쳐 정규식 실행 횟수를 줄인다.
 *    합치는 축과 나누는 축을 **실측으로** 정했다. 패턴 13개를 따로 돌리면 정규식 실행이 13회라
 *    느리고(1KiB 입력에서 1.6배), 반대로 전부를 `i` 붙인 교대 하나로 과대 근사해 사전 필터로 쓰면
 *    각 가지의 리터럴 접두어(`AKIA`, `-----BEGIN`, `eyJ`)로 후보 위치를 건너뛰는 최적화가 사라져
 *    역시 느리다(1.3배). flag 별 2회가 가장 값싸다.
 * 2. 배열 대신 `RegExp.test` 와 조기 종료. `verify` 가 있는 패턴은 합칠 수 없다 — 어느 가지가
 *    맞았는지 알아야 검증을 걸 수 있다.
 * 3. 값별 memo(상한 있는 맵).
 *
 * 판정 자체는 `patterns.some((p) => countMatches(p, value) > 0)` 과 **같다** — 그 동치는
 * `test/secrets-pii.test.ts` 가 검출 코퍼스와 오탐 코퍼스 전수로 두 집합 모두에 대해 고정한다.
 */
const makeDetector = (patterns: readonly ScanPattern[]): Detector => {
  const shapeOnly = patterns.filter((pattern) => pattern.verify === undefined);
  const casedProbe = new RegExp(
    alternation(shapeOnly.filter((pattern) => !pattern.regex.ignoreCase)),
  );
  const caselessProbe = new RegExp(
    alternation(shapeOnly.filter((pattern) => pattern.regex.ignoreCase)),
    'i',
  );
  const verified: readonly VerifiedPattern[] = patterns.filter(isVerified);
  const memo = new Map<string, boolean>();
  return (value: string): boolean => {
    const cached = memo.get(value);
    if (cached !== undefined) {
      return cached;
    }
    const result =
      casedProbe.test(value) ||
      caselessProbe.test(value) ||
      verified.some((pattern) => hasVerifiedMatch(pattern, value));
    if (value.length <= MEMOIZABLE_LENGTH) {
      if (memo.size >= DETECTABLE_MEMO_LIMIT) {
        memo.clear();
      }
      memo.set(value, result);
    }
    return result;
  };
};

/**
 * **노출 축** — 검출 대상 형태를 담고 있는가. 짧고 형태가 얌전한 값이어도 이 관문에서 걸리면
 * `detail` 이나 pointer 에 원문으로 남기지 않는다. 노출 전용 형태(이메일, 토큰)까지 포함한다.
 */
export const isDetectable: Detector = makeDetector(DETECTABLE_PATTERNS);

/**
 * **판정 축** — R06, R09 가 실제로 finding 을 내는 형태인가. `isDetectable` 보다 좁다
 * (노출 전용 4종을 뺀 집합이다).
 *
 * 좁힘에 **대응 finding 이 있어야 하는 자리**가 이 판정기를 쓴다. 파일 경로가 그렇다 — 경로는
 * 리포트가 "어느 파일인가"를 말하는 좌표라, 대응 finding 없이 지우면 정보만 사라지고 남는 것이
 * 없다(실측: R06, R09 가 모두 pass 인 파일의 경로가 통째로 좁혀졌고, 무관한 W17 finding 의
 * 경로까지 함께 지워졌다).
 */
export const isJudgedDetectable: Detector = makeDetector([...SECRET_PATTERNS, ...PII_PATTERNS]);
