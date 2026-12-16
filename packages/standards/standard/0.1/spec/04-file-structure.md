# 4. 선언 파일 구조

이 장은 표준이 기대는 선언 문법 v1 의 틀을 적는다. 필드 표는 문법 스키마에서 생성한 것이다.

## 4.1 선언 파일의 위치

- 선언 파일은 저장소 루트의 `manifest.yaml` 이어야 한다(M01). 같은 내용의 `manifest.json` 도 받지만, 둘을 함께 두면 안 된다.
- 선언 파일은 UTF-8 로 저장하여야 한다. 깨진 YAML 은 "선언 없음" 이 아니라 선언 오류로 거부된다(M01).

## 4.2 최상위 필드

최상위는 닫혀 있다. 아래 표에 없는 이름을 쓰면 오타로 보고 거부한다(M01). 예외는 `x-` 로 시작하는 확장 키 하나다(8장).
예 칸은 부속서 A 의 예제에서 가져온 값이다.

<!-- alppuri:include top-level-fields -->

- `standard` 는 문자열이어야 한다. 숫자 `0.1` 이나 patch 까지 적은 `"0.1.0"` 은 거부된다(M01).
- `standard` 를 적지 않은 문법 v1 선언은 거부된다(M01). 문법 v0 선언은 표준 미선언 참고(M04)만 붙는다.
- 검증기가 모르는 표준 판(예: `"1.0"`)을 선언하면 거부된다(M01).
- `owner` 를 적으면 저장소 namespace 와 같아야 한다. `kind` 는 저장소 종류와 맞아야 한다(1.2).

## 4.3 입출력 선언

`interface.input`, `interface.output` 은 `description` 과 필드 목록(`fields`)을 가져야 한다(M01). 필드마다 `name`,
`description` 을 적고 `config.kind` 로 값의 유형을 밝힌다.

<!-- alppuri:include interface-field-kinds -->

- `cat` 필드는 `categories` 와 `codelist` 중 **하나만** 적어야 한다(M01).
- `codelist` 는 선언한 표준 판에 있는 코드 목록 id 여야 한다(M01). 값 집합이 표준에서 온다.
- 범주가 표준 코드 목록과 같은 뜻이면 `categories` 대신 `codelist` 를 쓰는 것이 좋다.

## 4.4 domain 블록

`domain` 은 표준이 검사하는 유일한 블록이다. 어느 경로에 어떤 코드 목록 값이 몇 개 들어가는지는 kind 별 프로필이 정한다(5장).

- `domain` 은 객체여야 한다. 배열이나 문자열이면 거부된다(M01).
- 프로필이 필수로 적은 경로는 있어야 한다(M03).
- 프로필에 없는 경로는 검사하지 않는다. 다만 새 도메인 어휘는 `domain` 보다 `x-` 확장 키에 먼저 적는 것이 좋다
  (집계를 거쳐 표준 값이 되면 `domain` 으로 옮긴다, 8장).

프로필 필드는 네 종류다.

| 종류 | 값 모양 | 검사 |
| --- | --- | --- |
| codelist | 코드 목록 값 id. 개수 상한이 1 이면 문자열 하나, 아니면 문자열 배열 | 값이 목록에 있는가, 개수가 `min`~`max` 안인가 |
| integer | 정수 | 값이 `min`~`max` 안인가 |
| string-set | 서로 다른 문자열 배열 | 개수가 `min`~`max` 안인가(값은 자유) |
| reserved | 문자열 | 자리만 있다. 검사하지 않는다(예: `semantic_id`) |

- 코드 목록 값은 **영구 id** 로 적어야 한다(M03). 사람용 이름(`와전류 검사`)이 아니라 id(`eddy-current-inspection`)다.
- 목록 밖 값을 쓰면 검사 탭에 비슷한 값 추천이 함께 나온다(예: `eddy_current` 에 `eddy-current-inspection`).
- 폐기된 값을 쓰면 경고와 함께 대체 값이 나온다. 대체 값으로 옮기는 것이 좋다.

## 4.5 공통 수준 경계

model 과 dataset 의 `domain` 은 산출물이 어디까지 공통으로 쓰일 수 있는지를 세 축으로 밝힌다.

| 축 | 경로 | 코드 목록 |
| --- | --- | --- |
| 공정 | `domain.process` | `process-type` |
| 센서 구성 | `domain.sensors.types`, `domain.sensors.channels` | `sensor-type` |
| 소재 조건 | `domain.materials` | `material-class` |

`domain.product_level` 은 산출물의 생산품 식별 수준(`L1`, `L2`, `L3`)이고 정확히 하나여야 한다(M03).

## 4.6 묶음과 부품의 표준 판

- 묶음(composite)의 부품은 각자 선언한 표준 판으로 검사된다. 묶음은 자기 공정 경계만 밝힌다.
- 부품끼리 표준 major 가 다르면 경고, 묶음 자신의 `standard` 보다 새 major 의 부품은 차단한다. 0.x 기간에는 모두 같은
  major 로 본다.
