# eddy-current-out-of-range — 동작 검사 실패 변형

`../../eddy-current-samples/` 표본 트리에서 `data/coil-2.jsonl` **한 파일만** 이 디렉토리의 것으로
바꾼 변형이다. 선언(`manifest.yaml`)은 그대로라 형식 게이트(M01, M02)는 통과하고, dataset 동작
검사에서 다음처럼 끝나야 한다.

- DS-01 통과(파일 3개), DS-02 통과(레코드 120건)
- DS-03 실패 — `data/coil-2.jsonl` 37행 `/temperature_c` = 120, 선언 범위 -10~80 밖

dev 슬롯 시나리오 `@S15ds`(`apps/web/e2e-dev/s15-manifest-v0.spec.ts`)가 이 변형을 쓴다.
