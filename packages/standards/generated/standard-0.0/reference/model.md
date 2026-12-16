<!-- 이 파일은 생성물이다 — 손으로 고치지 않는다. 정본: packages/standards/standard/<버전>/ -->

# model — 표준 0.0.0 (published)

| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `domain.product_level` | codelist | 예 | [product-level](codelist-product-level.md) | 1~1 | 모델의 판정이나 예측이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나 | 판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다 | `L1` |
| `domain.process` | codelist | 예 | [process-type](codelist-process-type.md) | 1~3 | 모델이 학습하고 판정하는 대상 공정. 1~3개 | 공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다 | `[eddy-current-inspection]` |
| `domain.sensors.types` | codelist | 아니오 | [sensor-type](codelist-sensor-type.md) | 1~16 | 모델 입력 데이터를 만드는 센서 종류. 1~16개 | 공통 수준 경계의 센서 구성 축이다. 같은 공정이라도 센서가 다르면 입력 신호의 뜻이 달라 산출물을 바꿔 쓸 수 없다 | `[eddy-current-probe]` |
| `domain.sensors.channels` | integer | 아니오 |  | 1~64 | 모델 입력의 센서 채널 수(정수 하나, 1~64). 와전류 프로브는 X, Y 성분을 각각 한 채널로 센다(표본: X1~Y4 여덟 채널) | 센서 구성 축의 보조 값이다. 채널 수가 다르면 입력 모양이 달라 같은 센서 종류라도 그대로 바꿔 쓸 수 없다 | `8` |
| `domain.materials` | codelist | 아니오 | [material-class](codelist-material-class.md) | 0~8 | 모델이 다루는 소재 강종. 0~8개. 소재를 가리지 않으면 적지 않는다 | 공통 수준 경계의 소재 조건 축이다. 와전류 응답처럼 측정값이 소재에 따라 달라지는 공정에서 적용 범위를 밝힌다 | `[SPCC]` |
| `domain.labels` | string-set | 아니오 |  | 2~64 | 모델이 내놓을 수 있는 판정 레이블 전체(허용 레이블 집합). 서로 다른 문자열 2~64개이고 값은 자유다 | 규약 밖 레이블 값이 섞이지 않게 값 집합을 미리 고정한다(허용 레이블 집합 의무). 0.1 에는 레이블 코드 목록이 없어 값은 자유이고 개수만 본다 | `[OK, NG]` |
| `domain.retrain.modes` | codelist | 아니오 | [retrain-mode](codelist-retrain-mode.md) | 1~2 | 모델을 다시 학습하는 방식. 코드 목록 retrain-mode 의 값 1~2개 | 현장 조건이 바뀌었을 때 모델을 어떻게 유지하는지 사용자가 도입 전에 알게 한다(재학습 정책 의무) | `[full, adapt]` |
| `domain.semantic_id` | reserved | 아니오 |  |  | AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다 | AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다 | `""` |

입출력 `cat` 필드의 `codelist` 참조: 허용
