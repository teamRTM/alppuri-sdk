<!-- 이 파일은 생성물이다 — 손으로 고치지 않는다. 정본: packages/standards/standard/<버전>/ -->

# composite — 표준 0.0.0 (published)

| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `domain.product_level` | codelist | 아니오 | [product-level](codelist-product-level.md) | 1~1 | 묶음의 최종 출력이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나 | 판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다 | `L1` |
| `domain.process` | codelist | 아니오 | [process-type](codelist-process-type.md) | 1~3 | 묶음이 다루는 공정. 부품의 공정은 각 부품이 자기 선언에 적는다 | 공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다 | `[eddy-current-inspection]` |
| `domain.semantic_id` | reserved | 아니오 |  |  | AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다 | AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다 | `""` |

입출력 `cat` 필드의 `codelist` 참조: 허용
