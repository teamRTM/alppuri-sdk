<!-- 이 파일은 생성물이다 — 손으로 고치지 않는다. 정본: packages/standards/standard/<버전>/ -->

# generator — 표준 0.0.0 (published)

| 경로 | 종류 | 필수 | 코드 목록 | 개수 또는 범위 | 뜻 | 왜 | 예 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `domain.role` | codelist | 예 | [function-role](codelist-function-role.md) | 1~1 | 생성기의 역할 하나. 합성 데이터를 만드는 synthesis 를 적는다 | 역할에 따라 입출력의 기대 모양과 묶음 안의 자리(앞 단계 전처리, 뒤 단계 검증)가 갈린다. 역할로 산출물을 찾고 조립하게 한다 | `synthesis` |
| `domain.process` | codelist | 아니오 | [process-type](codelist-process-type.md) | 1~3 | 합성 데이터가 흉내 내는 공정. 공정에 매이지 않으면 적지 않는다 | 공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다 | `[eddy-current-inspection]` |
| `domain.semantic_id` | reserved | 아니오 |  |  | AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다 | AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다 | `""` |

입출력 `cat` 필드의 `codelist` 참조: 허용
