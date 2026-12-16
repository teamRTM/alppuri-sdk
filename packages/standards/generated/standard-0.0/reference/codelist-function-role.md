<!-- 이 파일은 생성물이다 — 손으로 고치지 않는다. 정본: packages/standards/standard/<버전>/ -->

# function-role — 함수 역할 (표준 0.0.0)

function, generator 산출물의 역할(9 의무 인터페이스의 의무 4, 5)

| id | 이름 | 설명 | since | 폐기 |
| --- | --- | --- | --- | --- |
| `validation` | 검증 | 입력 데이터나 다른 산출물의 출력이 정해진 조건(값 범위, 형식, 결측)을 지키는지 판정해 통과 여부와 사유를 돌려주는 함수. 값을 바꾸지 않고 판정만 한다. 예: 센서 측정 범위 검사(표본 val-sensing-range) | 0.1 |  |
| `preprocessing` | 전처리 | 원시 측정값을 뒤 단계가 받는 모양으로 바꾸는 함수(정렬, 보간, 잡음 제거, 대표값 추출). 예: 사이클 raw 에서 주파수별 X, Y 대표값을 뽑는 함수(표본 prep-rep-value) | 0.1 |  |
| `feature-extraction` | 특징 추출 | 신호나 전처리 결과에서 학습과 판정에 쓰는 파생 지표(통계량, 주파수 성분, 형상 지표)를 계산하는 함수. 출력이 원 신호의 모양을 따르면 preprocessing, 새 지표를 만들면 feature-extraction 으로 가른다 | 0.1 |  |
| `synthesis` | 합성 데이터 생성 | 실제 측정을 흉내 낸 합성 데이터를 만드는 역할. generator 산출물이 쓴다. 예: 와전류 사이클 합성기(표본 synthetic-generator) | 0.1 |  |
