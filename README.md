# 알뿌리 SDK

뿌리산업 AI 산출물(모델, 데이터셋, 함수, 묶음)이 알뿌리 표준의 선언 형식에 맞는지 **내 PC 에서 미리 검사하는 도구**입니다.
산출물 폴더의 `manifest.yaml` 과 파일을 읽어 항목별로 통과와 실패를 알려 줍니다. GPU 와 네트워크는 필요 없습니다.

> v0.1 초기 공개판입니다. 표준이 아직 초안(draft)이라 형식이 바뀔 수 있습니다.

## 컨테이너로 쓰기

Docker 만 있으면 됩니다.

```bash
scripts/docker-build.sh                              # 이미지 alppuri-sdk:0.1.0 을 만듭니다
scripts/docker-validate.sh ./my-model                # 사람이 읽는 요약
scripts/docker-validate.sh ./my-model --json         # JSON 로그
```

검사할 폴더는 읽기 전용으로 연결하고, 컨테이너의 네트워크는 끊은 채로 실행합니다.

먼저 예제로 확인해 볼 수 있습니다.

```bash
scripts/docker-validate.sh packages/standards/examples/manifest-v1/sample/prop-predictor       # 통과 (exit 0)
scripts/docker-validate.sh packages/standards/examples/manifest-v1/sample/invalid/extra-block  # 실패 (exit 1)
```

## Node.js 로 쓰기

Node.js 22 이상과 pnpm 10 이 필요합니다.

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm validate ./my-model
```

## 결과 읽기

| exit code | 뜻 |
| --- | --- |
| 0 | 통과, 또는 안내와 경고만 있음 |
| 1 | 반드시 고쳐야 하는 실패가 있음 |
| 2 | 검사하지 못함(경로나 옵션 오류 등) |

`server_only` 로 표시되는 항목은 이 도구가 **판정하지 않은** 항목입니다. 통과도 실패도 아닙니다.

## 내 산출물 준비하기

폴더 맨 위에 `manifest.yaml` 을 둡니다. [첫 선언 파일 쓰기](packages/standards/standard/0.1/guide/first-manifest.md)를 따라 하거나
[예제](packages/standards/examples/manifest-v1/sample)를 복사해 고치면 됩니다. 예제의 기관 이름, 수치, 모델 응답은 모두 가상입니다.

## 할 수 있는 것과 없는 것

- 할 수 있는 것: 선언 형식, 참조 파일, 입출력 선언, 의무 인터페이스 중 `retrain`, `infer`, `evaluate` 의 시그니처, 시크릿과 개인정보 혼입 검사
- 없는 것: 모델 실행과 성능 평가, 의무 인터페이스를 서비스로 띄우는 서버, 인증이나 배지 발급

## 구성과 라이선스

| 패키지 | 내용 | 라이선스 |
| --- | --- | --- |
| [`packages/validator`](packages/validator) | 검사기와 `alppuri-validate` 명령 | AGPL-3.0-only |
| [`packages/attestation-core`](packages/attestation-core) | 폴더 해시와 검사 보고서 형식 | AGPL-3.0-only |
| [`packages/standards`](packages/standards) | 표준 스키마, 규칙, 코드 목록, 예제 | Apache-2.0 |

따로 표시하지 않은 나머지 파일은 AGPL-3.0-only 입니다. 제3자 고지는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다.

## 테스트

```bash
pnpm test
```

`main` 에 push 할 때와 pull request 마다 GitHub Actions 가 테스트, 커버리지 측정, 컨테이너 빌드를 실행합니다.

`packages/` 는 알뿌리 본 개발 저장소에서 내보낸 사본입니다. 이곳에서 직접 고친 내용은 다음 내보내기 때 덮어써지므로, 고칠 점은 issue 로 알려 주세요.
