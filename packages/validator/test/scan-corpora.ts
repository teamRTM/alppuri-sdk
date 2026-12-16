// SPDX-License-Identifier: AGPL-3.0-only
/**
 * R06(시크릿)과 R09(개인정보) 코퍼스 (테스트 전용).
 *
 * 검출 코퍼스와 오탐 코퍼스를 한 곳에 둔다 — 검출 자체를 보는 스펙(`secrets-pii.test.ts`)과
 * 노출 규약을 보는 스펙(`redaction.test.ts`)이 **같은 코퍼스**를 봐야 한쪽만 고쳐 통과시키는 일이
 * 생기지 않는다. 코퍼스가 전부 동작하지 않는 합성 sentinel 이라는 것은 `secrets-pii.test.ts` 의
 * "코퍼스 안전" 단언이 강제한다.
 */
import { parseTargetDocuments } from '../src/documents.js';
import type { Finding } from '../src/findings.js';
import { checkPii } from '../src/checks/pii.js';
import { checkSecrets } from '../src/checks/secrets.js';
import { memoryFileSource } from './fakes/memory-file-source.js';

export const FAKE_MARK = 'FAKE-DO-NOT-USE';

/** 합성 주민등록번호. 앞 6자리가 99월 99일이라 실제 배정이 불가능하다. */
export const SYNTHETIC_RRN_VALID = '999999-1000002';
/** 같은 형식이지만 체크섬이 틀린 값. */
export const SYNTHETIC_RRN_INVALID = '999999-1000003';
/** 미배정 대역 휴대전화번호. */
export const SYNTHETIC_PHONE = '010-0000-0000';

export const scan = (
  entries: Readonly<Record<string, string>>,
): { readonly secrets: readonly Finding[]; readonly pii: readonly Finding[] } => {
  const files = memoryFileSource(entries);
  const { documents } = parseTargetDocuments(files);
  return {
    secrets: checkSecrets(files, documents),
    pii: checkPii(files, documents),
  };
};

export const patternIds = (findings: readonly Finding[]): readonly string[] =>
  findings
    .map((finding) => (finding.detail.kind === 'pattern-match' ? finding.detail.patternId : ''))
    .sort();

export const SECRET_CORPUS: Readonly<Record<string, string>> = {
  'manifest.json': JSON.stringify({
    notice: `${FAKE_MARK} — 아래 값은 합성 자격증명이다.`,
    model_id: 'press-crack-detector',
    purpose:
      '내부 저장소 접근: aws_access_key_id=AKIAFAKEDONOTUSE0000 aws_secret_access_key=FAKE-DO-NOT-USE-00000000000000000000',
  }),
  'deploy/service.pem': [
    `# ${FAKE_MARK}`,
    '-----BEGIN RSA PRIVATE KEY-----',
    'RkFLRS1ETy1OT1QtVVNFLW5vdC1hLXJlYWwta2V5',
    '-----END RSA PRIVATE KEY-----',
  ].join('\n'),
  'runtime.json': JSON.stringify({
    notice: `${FAKE_MARK} 합성 라이선스 키.`,
    license_key: 'FAKE-DO-NOT-USE-A1B2C3D4E5',
    activation: 'FAKEX-DONOT-USEXX-00000-00000',
  }),
  'app.conf': [`# ${FAKE_MARK}`, 'api_key=FAKE-DO-NOT-USE-9Z8Y7X6W5V'].join('\n'),
};

export const CLEAN_CORPUS: Readonly<Record<string, string>> = {
  'README.md': [
    '# 배포 안내',
    '',
    '자격증명은 저장소에 넣지 않는다. AWS 액세스 키는 `AKIA` 로 시작하는 20자 문자열이고,',
    'PEM private key 블록과 라이선스 키는 커밋 금지 대상이다. api_key 와 password 는',
    '환경변수로만 주입한다. 사번 체계와 작업자 이름은 비식별 처리 후 올린다.',
    '주민등록번호와 휴대전화번호는 어떤 필드에도 담지 않는다.',
  ].join('\n'),
  'config.template.json': JSON.stringify({
    aws_secret_access_key: '${AWS_SECRET_ACCESS_KEY}',
    api_key: '<REDACTED>',
    license_key: '${ALPPURI_LICENSE_KEY}',
  }),
  'envelope.json': JSON.stringify({
    meta: {
      unit_id: 'press-2-2026-08-19-000431',
      product: { level: 'L2', lot: 'LOT-26H-0431' },
      recipe: 'RCP-PRESS-08',
      timestamp: '2026-08-19T04:31:07Z',
      source: 'press-line-2/load-cell',
      checksum_sha256: '3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855e',
      object_key: 'press-line-2/2026/08/19/w0431.parquet',
    },
    payload: { kind: 'inline', data: { verdict: 'OK', score: 0.02 } },
  }),
};

export const PII_CORPUS: Readonly<Record<string, string>> = {
  'envelope.json': JSON.stringify({
    meta: {
      unit_id: 'press-2-2026-08-19-000431',
      source: `press-line-2/load-cell (작업자 홍길동, 연락처 ${SYNTHETIC_PHONE})`,
      note: `합성 식별번호 ${SYNTHETIC_RRN_VALID}`,
      주민등록번호: SYNTHETIC_RRN_INVALID,
    },
    payload: { kind: 'inline', data: { verdict: 'OK' } },
  }),
  'shift.csv': ['사번,비고', '사번: A12345 홍길동', 'A67890 김철수 (야간)'].join('\n'),
};

/**
 * 오탐 코퍼스 — **개인정보를 넣지 않았다고 적은 정상 문서**들이다. 이런 문장이 reject 가 되면
 * 참여기관은 등재를 포기한다. 흔한 성씨 1음절(이, 정, 성)이 일반 명사의 첫 음절과 같아서 생긴
 * 오탐이므로, 문장을 그대로 코퍼스에 박아 회귀를 막는다.
 */
export const PROSE_CORPUS: Readonly<Record<string, string>> = {
  'fields.md': '- 작업자 이름\n- 설비 id\n',
  'list.md': '# 필드 목록\n담당자 이름\n',
  'notice.md': '작업자 이름, 사번은 저장하지 않음\n',
  'meta.md': '작업자 정보\n',
  'schema.md': 'operator 이름 (익명화)\n',
  'template.md': '작업자: 이름\n담당자 = 정보\n검사자: 성명\n근무자 연락처\n',
};
