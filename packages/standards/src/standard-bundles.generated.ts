// SPDX-License-Identifier: Apache-2.0
// 이 파일은 생성물이다 — 손으로 고치지 않는다.
// 정본: packages/standards/standard/<버전>/, 생성: pnpm --filter @alppuri/standards gen:standard
import type { StandardBundle } from './standard-bundle.js';

export const GENERATED_STANDARD_BUNDLES: readonly StandardBundle[] = [
  {
    "version": "0.0.0",
    "series": "0.0",
    "status": "published",
    "title": "알뿌리 산출물 표준 시험 번들(0.0-test, 시험 전용)",
    "publishedAt": "2026-09-30T12:00:00+09:00",
    "testOnly": true,
    "codelists": [
      {
        "id": "function-role",
        "title": "함수 역할",
        "description": "function, generator 산출물의 역할(9 의무 인터페이스의 의무 4, 5)",
        "values": [
          {
            "id": "validation",
            "name": "검증",
            "description": "입력 데이터나 다른 산출물의 출력이 정해진 조건(값 범위, 형식, 결측)을 지키는지 판정해 통과 여부와 사유를 돌려주는 함수. 값을 바꾸지 않고 판정만 한다. 예: 센서 측정 범위 검사(표본 val-sensing-range)",
            "since": "0.1"
          },
          {
            "id": "preprocessing",
            "name": "전처리",
            "description": "원시 측정값을 뒤 단계가 받는 모양으로 바꾸는 함수(정렬, 보간, 잡음 제거, 대표값 추출). 예: 사이클 raw 에서 주파수별 X, Y 대표값을 뽑는 함수(표본 prep-rep-value)",
            "since": "0.1"
          },
          {
            "id": "feature-extraction",
            "name": "특징 추출",
            "description": "신호나 전처리 결과에서 학습과 판정에 쓰는 파생 지표(통계량, 주파수 성분, 형상 지표)를 계산하는 함수. 출력이 원 신호의 모양을 따르면 preprocessing, 새 지표를 만들면 feature-extraction 으로 가른다",
            "since": "0.1"
          },
          {
            "id": "synthesis",
            "name": "합성 데이터 생성",
            "description": "실제 측정을 흉내 낸 합성 데이터를 만드는 역할. generator 산출물이 쓴다. 예: 와전류 사이클 합성기(표본 synthetic-generator)",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "judgement-2class",
        "title": "양불 2분류",
        "description": "합격과 불합격 두 값의 판정 결과",
        "values": [
          {
            "id": "OK",
            "name": "양품",
            "description": "판정 기준을 만족해 다음 공정이나 출하로 보내는 생산품. 두 값만 쓰는 판정 출력의 합격 쪽이다",
            "since": "0.1"
          },
          {
            "id": "NG",
            "name": "불량",
            "description": "판정 기준을 벗어나 재작업, 격리, 폐기 대상이 되는 생산품. 두 값만 쓰는 판정 출력의 불합격 쪽이다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "material-class",
        "title": "소재 분류",
        "description": "산출물이 다루는 소재 강종. \"공통 수준 경계\"의 소재 조건 축이다",
        "values": [
          {
            "id": "SPCC",
            "name": "냉간 압연 강판",
            "description": "JIS(Japanese Industrial Standards) G 3141 의 일반용 냉간 압연 강판. 표본(prop-predictor, pass-fail-judge)의 소재다",
            "since": "0.1"
          },
          {
            "id": "SPHC",
            "name": "열간 압연 강판",
            "description": "JIS G 3131 의 일반용 열간 압연 강판",
            "since": "0.1"
          },
          {
            "id": "SGCC",
            "name": "용융 아연 도금 강판",
            "description": "JIS G 3302 의 일반용 용융 아연 도금 강판",
            "since": "0.1"
          },
          {
            "id": "STS304",
            "name": "스테인리스 304",
            "description": "크롬 18%, 니켈 8% 계열의 오스테나이트계 스테인리스강 304 종. 판재, 봉재 같은 형태는 가리지 않는다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "process-type",
        "title": "공정 유형",
        "description": "산출물이 다루는 제조 공정. \"공통 수준 경계\"의 공정 축이다",
        "values": [
          {
            "id": "eddy-current-inspection",
            "name": "와전류 검사",
            "description": "코일에 교류를 흘려 금속에 유도한 와전류의 응답(임피던스 X, Y 성분)으로 결함이나 물성을 비파괴로 재는 검사 공정. 예: 강판 코일의 물성 예측과 양불 판정(표본 전부)",
            "since": "0.1"
          },
          {
            "id": "press-forming",
            "name": "프레스 성형",
            "description": "금형과 프레스로 판재를 눌러 원하는 모양으로 만드는 공정. 블랭킹, 드로잉, 굽힘을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "spot-welding",
            "name": "점 용접",
            "description": "겹친 두 판재를 전극으로 누르고 전류를 흘려 저항열로 한 점씩 붙이는 저항 용접 공정",
            "since": "0.1"
          },
          {
            "id": "rolling",
            "name": "압연",
            "description": "회전하는 롤 사이로 금속을 통과시켜 두께를 줄이거나 단면을 바꾸는 공정. 열간 압연과 냉간 압연을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "heat-treatment",
            "name": "열처리",
            "description": "가열과 냉각 조건을 제어해 금속의 조직과 기계적 성질을 바꾸는 공정. 담금질, 뜨임, 풀림을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "casting",
            "name": "주조",
            "description": "녹인 금속을 주형에 부어 굳혀 모양을 만드는 공정",
            "since": "0.1"
          },
          {
            "id": "machining",
            "name": "절삭 가공",
            "description": "공구로 소재를 깎아 치수와 형상을 만드는 공정. 선삭, 밀링, 드릴링을 함께 가리킨다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "product-level",
        "title": "생산품 식별 수준",
        "description": "판정이 가리키는 생산품의 식별 단위(생산품 식별 수준). 최소 요건은 L3 이다",
        "values": [
          {
            "id": "L1",
            "name": "개체",
            "description": "시리얼 번호처럼 생산품 하나하나를 식별하는 수준. 판정이 개체 하나에 붙는다",
            "since": "0.1"
          },
          {
            "id": "L2",
            "name": "그룹",
            "description": "랏, 코일, 배치처럼 여러 개체를 묶은 단위로 식별하는 수준. 개체는 가르지 못하고 묶음에 판정이 붙는다",
            "since": "0.1"
          },
          {
            "id": "L3",
            "name": "시간창",
            "description": "발생원(설비, 라인)과 시각 구간으로 식별하는 수준. 개체나 묶음 식별이 없는 연속 공정에서도 적을 수 있는 최소 요건이다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "retrain-mode",
        "title": "재학습 방식",
        "description": "모델의 재학습 데이터 정책(9 의무 인터페이스의 의무 7)",
        "values": [
          {
            "id": "full",
            "name": "전체 재학습",
            "description": "주기적으로 모은 데이터 전체로 모델을 처음부터 다시 학습하는 방식. 예: 주기 파괴시험 결과가 쌓이면 다시 학습(표본 prop-predictor)",
            "since": "0.1"
          },
          {
            "id": "adapt",
            "name": "적응 학습",
            "description": "현장 이설, 센서 교체 같은 조건 변화 뒤 소량 데이터로 기존 모델을 맞추는 방식(fine-tuning, calibration)",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "sensor-type",
        "title": "센서 유형",
        "description": "입력 데이터를 만드는 센서. \"공통 수준 경계\"의 센서 구성 축이다",
        "values": [
          {
            "id": "eddy-current-probe",
            "name": "와전류 프로브",
            "description": "교류 코일로 와전류를 유도하고 그 응답(X, Y 성분)을 재는 센서. 주파수와 코일마다 채널이 나뉜다",
            "since": "0.1"
          },
          {
            "id": "thermocouple",
            "name": "열전대",
            "description": "서로 다른 두 금속 접점의 열기전력으로 온도를 재는 센서",
            "since": "0.1"
          },
          {
            "id": "accelerometer",
            "name": "가속도계",
            "description": "설비나 소재의 진동과 충격을 가속도로 재는 센서",
            "since": "0.1"
          },
          {
            "id": "load-cell",
            "name": "로드셀",
            "description": "가해진 힘이나 하중을 전기 신호로 바꾸는 센서. 예: 프레스 톤수, 용접 가압력",
            "since": "0.1"
          },
          {
            "id": "current-sensor",
            "name": "전류 센서",
            "description": "설비에 흐르는 전류를 재는 센서. 예: 용접 전류, 모터 부하",
            "since": "0.1"
          },
          {
            "id": "acoustic-emission",
            "name": "음향 방출 센서",
            "description": "재료 안에서 균열이나 변형이 생길 때 나오는 고주파 탄성파를 재는 센서",
            "since": "0.1"
          },
          {
            "id": "vision-camera",
            "name": "비전 카메라",
            "description": "표면과 형상을 영상으로 찍는 센서. 외관 결함 검사에 쓴다",
            "since": "0.1"
          }
        ]
      }
    ],
    "profiles": [
      {
        "kind": "composite",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": false,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "묶음의 최종 출력이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "묶음이 다루는 공정. 부품의 공정은 각 부품이 자기 선언에 적는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "dataset",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": true,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "데이터 레코드 하나가 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": true,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "데이터를 수집한 공정. 1~3개",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.sensors.types",
            "type": "codelist",
            "required": false,
            "codelist": "sensor-type",
            "min": 1,
            "max": 16,
            "description": "데이터를 만든 센서 종류. 1~16개",
            "why": "공통 수준 경계의 센서 구성 축이다. 같은 공정이라도 센서가 다르면 입력 신호의 뜻이 달라 산출물을 바꿔 쓸 수 없다",
            "example": "[eddy-current-probe]"
          },
          {
            "path": "domain.sensors.channels",
            "type": "integer",
            "required": false,
            "min": 1,
            "max": 64,
            "description": "데이터에 담긴 센서 채널 수(정수 하나, 1~64). 와전류 프로브는 X, Y 성분을 각각 한 채널로 센다(표본: X1~Y4 여덟 채널)",
            "why": "센서 구성 축의 보조 값이다. 채널 수가 다르면 입력 모양이 달라 같은 센서 종류라도 그대로 바꿔 쓸 수 없다",
            "example": "8"
          },
          {
            "path": "domain.materials",
            "type": "codelist",
            "required": false,
            "codelist": "material-class",
            "min": 0,
            "max": 8,
            "description": "데이터를 수집한 소재 강종. 0~8개. 소재를 가리지 않으면 적지 않는다",
            "why": "공통 수준 경계의 소재 조건 축이다. 와전류 응답처럼 측정값이 소재에 따라 달라지는 공정에서 적용 범위를 밝힌다",
            "example": "[SPCC]"
          },
          {
            "path": "domain.labels",
            "type": "string-set",
            "required": false,
            "min": 2,
            "max": 64,
            "description": "데이터에 붙은 정답 레이블의 허용 집합. 서로 다른 문자열 2~64개이고 값은 자유다",
            "why": "규약 밖 레이블 값이 섞이지 않게 값 집합을 미리 고정한다(허용 레이블 집합 의무). 0.1 에는 레이블 코드 목록이 없어 값은 자유이고 개수만 본다",
            "example": "[OK, NG]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "function",
        "fields": [
          {
            "path": "domain.role",
            "type": "codelist",
            "required": true,
            "codelist": "function-role",
            "min": 1,
            "max": 1,
            "description": "함수의 역할 하나. validation, preprocessing, feature-extraction 중에서 고른다",
            "why": "역할에 따라 입출력의 기대 모양과 묶음 안의 자리(앞 단계 전처리, 뒤 단계 검증)가 갈린다. 역할로 산출물을 찾고 조립하게 한다",
            "example": "preprocessing"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "함수가 전제하는 공정. 공정에 매이지 않는 범용 함수는 적지 않는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "generator",
        "fields": [
          {
            "path": "domain.role",
            "type": "codelist",
            "required": true,
            "codelist": "function-role",
            "min": 1,
            "max": 1,
            "description": "생성기의 역할 하나. 합성 데이터를 만드는 synthesis 를 적는다",
            "why": "역할에 따라 입출력의 기대 모양과 묶음 안의 자리(앞 단계 전처리, 뒤 단계 검증)가 갈린다. 역할로 산출물을 찾고 조립하게 한다",
            "example": "synthesis"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "합성 데이터가 흉내 내는 공정. 공정에 매이지 않으면 적지 않는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "model",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": true,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "모델의 판정이나 예측이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": true,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "모델이 학습하고 판정하는 대상 공정. 1~3개",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.sensors.types",
            "type": "codelist",
            "required": false,
            "codelist": "sensor-type",
            "min": 1,
            "max": 16,
            "description": "모델 입력 데이터를 만드는 센서 종류. 1~16개",
            "why": "공통 수준 경계의 센서 구성 축이다. 같은 공정이라도 센서가 다르면 입력 신호의 뜻이 달라 산출물을 바꿔 쓸 수 없다",
            "example": "[eddy-current-probe]"
          },
          {
            "path": "domain.sensors.channels",
            "type": "integer",
            "required": false,
            "min": 1,
            "max": 64,
            "description": "모델 입력의 센서 채널 수(정수 하나, 1~64). 와전류 프로브는 X, Y 성분을 각각 한 채널로 센다(표본: X1~Y4 여덟 채널)",
            "why": "센서 구성 축의 보조 값이다. 채널 수가 다르면 입력 모양이 달라 같은 센서 종류라도 그대로 바꿔 쓸 수 없다",
            "example": "8"
          },
          {
            "path": "domain.materials",
            "type": "codelist",
            "required": false,
            "codelist": "material-class",
            "min": 0,
            "max": 8,
            "description": "모델이 다루는 소재 강종. 0~8개. 소재를 가리지 않으면 적지 않는다",
            "why": "공통 수준 경계의 소재 조건 축이다. 와전류 응답처럼 측정값이 소재에 따라 달라지는 공정에서 적용 범위를 밝힌다",
            "example": "[SPCC]"
          },
          {
            "path": "domain.labels",
            "type": "string-set",
            "required": false,
            "min": 2,
            "max": 64,
            "description": "모델이 내놓을 수 있는 판정 레이블 전체(허용 레이블 집합). 서로 다른 문자열 2~64개이고 값은 자유다",
            "why": "규약 밖 레이블 값이 섞이지 않게 값 집합을 미리 고정한다(허용 레이블 집합 의무). 0.1 에는 레이블 코드 목록이 없어 값은 자유이고 개수만 본다",
            "example": "[OK, NG]"
          },
          {
            "path": "domain.retrain.modes",
            "type": "codelist",
            "required": false,
            "codelist": "retrain-mode",
            "min": 1,
            "max": 2,
            "description": "모델을 다시 학습하는 방식. 코드 목록 retrain-mode 의 값 1~2개",
            "why": "현장 조건이 바뀌었을 때 모델을 어떻게 유지하는지 사용자가 도입 전에 알게 한다(재학습 정책 의무)",
            "example": "[full, adapt]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      }
    ]
  },
  {
    "version": "0.1.0",
    "series": "0.1",
    "status": "draft",
    "title": "알뿌리 산출물 표준 0.1",
    "retiresManifestV0": true,
    "codelists": [
      {
        "id": "function-role",
        "title": "함수 역할",
        "description": "function, generator 산출물의 역할(9 의무 인터페이스의 의무 4, 5)",
        "values": [
          {
            "id": "validation",
            "name": "검증",
            "description": "입력 데이터나 다른 산출물의 출력이 정해진 조건(값 범위, 형식, 결측)을 지키는지 판정해 통과 여부와 사유를 돌려주는 함수. 값을 바꾸지 않고 판정만 한다. 예: 센서 측정 범위 검사(표본 val-sensing-range)",
            "since": "0.1"
          },
          {
            "id": "preprocessing",
            "name": "전처리",
            "description": "원시 측정값을 뒤 단계가 받는 모양으로 바꾸는 함수(정렬, 보간, 잡음 제거, 대표값 추출). 예: 사이클 raw 에서 주파수별 X, Y 대표값을 뽑는 함수(표본 prep-rep-value)",
            "since": "0.1"
          },
          {
            "id": "feature-extraction",
            "name": "특징 추출",
            "description": "신호나 전처리 결과에서 학습과 판정에 쓰는 파생 지표(통계량, 주파수 성분, 형상 지표)를 계산하는 함수. 출력이 원 신호의 모양을 따르면 preprocessing, 새 지표를 만들면 feature-extraction 으로 가른다",
            "since": "0.1"
          },
          {
            "id": "synthesis",
            "name": "합성 데이터 생성",
            "description": "실제 측정을 흉내 낸 합성 데이터를 만드는 역할. generator 산출물이 쓴다. 예: 와전류 사이클 합성기(표본 synthetic-generator)",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "judgement-2class",
        "title": "양불 2분류",
        "description": "합격과 불합격 두 값의 판정 결과",
        "values": [
          {
            "id": "OK",
            "name": "양품",
            "description": "판정 기준을 만족해 다음 공정이나 출하로 보내는 생산품. 두 값만 쓰는 판정 출력의 합격 쪽이다",
            "since": "0.1"
          },
          {
            "id": "NG",
            "name": "불량",
            "description": "판정 기준을 벗어나 재작업, 격리, 폐기 대상이 되는 생산품. 두 값만 쓰는 판정 출력의 불합격 쪽이다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "material-class",
        "title": "소재 분류",
        "description": "산출물이 다루는 소재 강종. \"공통 수준 경계\"의 소재 조건 축이다",
        "values": [
          {
            "id": "SPCC",
            "name": "냉간 압연 강판",
            "description": "JIS(Japanese Industrial Standards) G 3141 의 일반용 냉간 압연 강판. 표본(prop-predictor, pass-fail-judge)의 소재다",
            "since": "0.1"
          },
          {
            "id": "SPHC",
            "name": "열간 압연 강판",
            "description": "JIS G 3131 의 일반용 열간 압연 강판",
            "since": "0.1"
          },
          {
            "id": "SGCC",
            "name": "용융 아연 도금 강판",
            "description": "JIS G 3302 의 일반용 용융 아연 도금 강판",
            "since": "0.1"
          },
          {
            "id": "STS304",
            "name": "스테인리스 304",
            "description": "크롬 18%, 니켈 8% 계열의 오스테나이트계 스테인리스강 304 종. 판재, 봉재 같은 형태는 가리지 않는다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "process-type",
        "title": "공정 유형",
        "description": "산출물이 다루는 제조 공정. \"공통 수준 경계\"의 공정 축이다",
        "values": [
          {
            "id": "eddy-current-inspection",
            "name": "와전류 검사",
            "description": "코일에 교류를 흘려 금속에 유도한 와전류의 응답(임피던스 X, Y 성분)으로 결함이나 물성을 비파괴로 재는 검사 공정. 예: 강판 코일의 물성 예측과 양불 판정(표본 전부)",
            "since": "0.1"
          },
          {
            "id": "press-forming",
            "name": "프레스 성형",
            "description": "금형과 프레스로 판재를 눌러 원하는 모양으로 만드는 공정. 블랭킹, 드로잉, 굽힘을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "spot-welding",
            "name": "점 용접",
            "description": "겹친 두 판재를 전극으로 누르고 전류를 흘려 저항열로 한 점씩 붙이는 저항 용접 공정",
            "since": "0.1"
          },
          {
            "id": "rolling",
            "name": "압연",
            "description": "회전하는 롤 사이로 금속을 통과시켜 두께를 줄이거나 단면을 바꾸는 공정. 열간 압연과 냉간 압연을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "heat-treatment",
            "name": "열처리",
            "description": "가열과 냉각 조건을 제어해 금속의 조직과 기계적 성질을 바꾸는 공정. 담금질, 뜨임, 풀림을 함께 가리킨다",
            "since": "0.1"
          },
          {
            "id": "casting",
            "name": "주조",
            "description": "녹인 금속을 주형에 부어 굳혀 모양을 만드는 공정",
            "since": "0.1"
          },
          {
            "id": "machining",
            "name": "절삭 가공",
            "description": "공구로 소재를 깎아 치수와 형상을 만드는 공정. 선삭, 밀링, 드릴링을 함께 가리킨다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "product-level",
        "title": "생산품 식별 수준",
        "description": "판정이 가리키는 생산품의 식별 단위(생산품 식별 수준). 최소 요건은 L3 이다",
        "values": [
          {
            "id": "L1",
            "name": "개체",
            "description": "시리얼 번호처럼 생산품 하나하나를 식별하는 수준. 판정이 개체 하나에 붙는다",
            "since": "0.1"
          },
          {
            "id": "L2",
            "name": "그룹",
            "description": "랏, 코일, 배치처럼 여러 개체를 묶은 단위로 식별하는 수준. 개체는 가르지 못하고 묶음에 판정이 붙는다",
            "since": "0.1"
          },
          {
            "id": "L3",
            "name": "시간창",
            "description": "발생원(설비, 라인)과 시각 구간으로 식별하는 수준. 개체나 묶음 식별이 없는 연속 공정에서도 적을 수 있는 최소 요건이다",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "retrain-mode",
        "title": "재학습 방식",
        "description": "모델의 재학습 데이터 정책(9 의무 인터페이스의 의무 7)",
        "values": [
          {
            "id": "full",
            "name": "전체 재학습",
            "description": "주기적으로 모은 데이터 전체로 모델을 처음부터 다시 학습하는 방식. 예: 주기 파괴시험 결과가 쌓이면 다시 학습(표본 prop-predictor)",
            "since": "0.1"
          },
          {
            "id": "adapt",
            "name": "적응 학습",
            "description": "현장 이설, 센서 교체 같은 조건 변화 뒤 소량 데이터로 기존 모델을 맞추는 방식(fine-tuning, calibration)",
            "since": "0.1"
          }
        ]
      },
      {
        "id": "sensor-type",
        "title": "센서 유형",
        "description": "입력 데이터를 만드는 센서. \"공통 수준 경계\"의 센서 구성 축이다",
        "values": [
          {
            "id": "eddy-current-probe",
            "name": "와전류 프로브",
            "description": "교류 코일로 와전류를 유도하고 그 응답(X, Y 성분)을 재는 센서. 주파수와 코일마다 채널이 나뉜다",
            "since": "0.1"
          },
          {
            "id": "thermocouple",
            "name": "열전대",
            "description": "서로 다른 두 금속 접점의 열기전력으로 온도를 재는 센서",
            "since": "0.1"
          },
          {
            "id": "accelerometer",
            "name": "가속도계",
            "description": "설비나 소재의 진동과 충격을 가속도로 재는 센서",
            "since": "0.1"
          },
          {
            "id": "load-cell",
            "name": "로드셀",
            "description": "가해진 힘이나 하중을 전기 신호로 바꾸는 센서. 예: 프레스 톤수, 용접 가압력",
            "since": "0.1"
          },
          {
            "id": "current-sensor",
            "name": "전류 센서",
            "description": "설비에 흐르는 전류를 재는 센서. 예: 용접 전류, 모터 부하",
            "since": "0.1"
          },
          {
            "id": "acoustic-emission",
            "name": "음향 방출 센서",
            "description": "재료 안에서 균열이나 변형이 생길 때 나오는 고주파 탄성파를 재는 센서",
            "since": "0.1"
          },
          {
            "id": "vision-camera",
            "name": "비전 카메라",
            "description": "표면과 형상을 영상으로 찍는 센서. 외관 결함 검사에 쓴다",
            "since": "0.1"
          }
        ]
      }
    ],
    "profiles": [
      {
        "kind": "composite",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": false,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "묶음의 최종 출력이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "묶음이 다루는 공정. 부품의 공정은 각 부품이 자기 선언에 적는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "dataset",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": true,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "데이터 레코드 하나가 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": true,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "데이터를 수집한 공정. 1~3개",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.sensors.types",
            "type": "codelist",
            "required": false,
            "codelist": "sensor-type",
            "min": 1,
            "max": 16,
            "description": "데이터를 만든 센서 종류. 1~16개",
            "why": "공통 수준 경계의 센서 구성 축이다. 같은 공정이라도 센서가 다르면 입력 신호의 뜻이 달라 산출물을 바꿔 쓸 수 없다",
            "example": "[eddy-current-probe]"
          },
          {
            "path": "domain.sensors.channels",
            "type": "integer",
            "required": false,
            "min": 1,
            "max": 64,
            "description": "데이터에 담긴 센서 채널 수(정수 하나, 1~64). 와전류 프로브는 X, Y 성분을 각각 한 채널로 센다(표본: X1~Y4 여덟 채널)",
            "why": "센서 구성 축의 보조 값이다. 채널 수가 다르면 입력 모양이 달라 같은 센서 종류라도 그대로 바꿔 쓸 수 없다",
            "example": "8"
          },
          {
            "path": "domain.materials",
            "type": "codelist",
            "required": false,
            "codelist": "material-class",
            "min": 0,
            "max": 8,
            "description": "데이터를 수집한 소재 강종. 0~8개. 소재를 가리지 않으면 적지 않는다",
            "why": "공통 수준 경계의 소재 조건 축이다. 와전류 응답처럼 측정값이 소재에 따라 달라지는 공정에서 적용 범위를 밝힌다",
            "example": "[SPCC]"
          },
          {
            "path": "domain.labels",
            "type": "string-set",
            "required": false,
            "min": 2,
            "max": 64,
            "description": "데이터에 붙은 정답 레이블의 허용 집합. 서로 다른 문자열 2~64개이고 값은 자유다",
            "why": "규약 밖 레이블 값이 섞이지 않게 값 집합을 미리 고정한다(허용 레이블 집합 의무). 0.1 에는 레이블 코드 목록이 없어 값은 자유이고 개수만 본다",
            "example": "[OK, NG]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "function",
        "fields": [
          {
            "path": "domain.role",
            "type": "codelist",
            "required": true,
            "codelist": "function-role",
            "min": 1,
            "max": 1,
            "description": "함수의 역할 하나. validation, preprocessing, feature-extraction 중에서 고른다",
            "why": "역할에 따라 입출력의 기대 모양과 묶음 안의 자리(앞 단계 전처리, 뒤 단계 검증)가 갈린다. 역할로 산출물을 찾고 조립하게 한다",
            "example": "preprocessing"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "함수가 전제하는 공정. 공정에 매이지 않는 범용 함수는 적지 않는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "generator",
        "fields": [
          {
            "path": "domain.role",
            "type": "codelist",
            "required": true,
            "codelist": "function-role",
            "min": 1,
            "max": 1,
            "description": "생성기의 역할 하나. 합성 데이터를 만드는 synthesis 를 적는다",
            "why": "역할에 따라 입출력의 기대 모양과 묶음 안의 자리(앞 단계 전처리, 뒤 단계 검증)가 갈린다. 역할로 산출물을 찾고 조립하게 한다",
            "example": "synthesis"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": false,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "합성 데이터가 흉내 내는 공정. 공정에 매이지 않으면 적지 않는다",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      },
      {
        "kind": "model",
        "fields": [
          {
            "path": "domain.product_level",
            "type": "codelist",
            "required": true,
            "codelist": "product-level",
            "min": 1,
            "max": 1,
            "description": "모델의 판정이나 예측이 가리키는 생산품 식별 단위. 코드 목록 product-level 의 값 하나",
            "why": "판정 결과를 어느 생산품에 되돌려 붙일 수 있는지가 이 값으로 정해진다. 식별 수준이 다른 산출물을 이어 붙일 때 수준이 내려가는지(L1 에서 L3 로) 판단하는 근거다",
            "example": "L1"
          },
          {
            "path": "domain.process",
            "type": "codelist",
            "required": true,
            "codelist": "process-type",
            "min": 1,
            "max": 3,
            "description": "모델이 학습하고 판정하는 대상 공정. 1~3개",
            "why": "공통 수준 경계의 공정 축이다. 같은 공정 값을 가진 산출물끼리 재사용과 조합을 찾고, 다른 공정에 잘못 쓰이는 것을 막는다",
            "example": "[eddy-current-inspection]"
          },
          {
            "path": "domain.sensors.types",
            "type": "codelist",
            "required": false,
            "codelist": "sensor-type",
            "min": 1,
            "max": 16,
            "description": "모델 입력 데이터를 만드는 센서 종류. 1~16개",
            "why": "공통 수준 경계의 센서 구성 축이다. 같은 공정이라도 센서가 다르면 입력 신호의 뜻이 달라 산출물을 바꿔 쓸 수 없다",
            "example": "[eddy-current-probe]"
          },
          {
            "path": "domain.sensors.channels",
            "type": "integer",
            "required": false,
            "min": 1,
            "max": 64,
            "description": "모델 입력의 센서 채널 수(정수 하나, 1~64). 와전류 프로브는 X, Y 성분을 각각 한 채널로 센다(표본: X1~Y4 여덟 채널)",
            "why": "센서 구성 축의 보조 값이다. 채널 수가 다르면 입력 모양이 달라 같은 센서 종류라도 그대로 바꿔 쓸 수 없다",
            "example": "8"
          },
          {
            "path": "domain.materials",
            "type": "codelist",
            "required": false,
            "codelist": "material-class",
            "min": 0,
            "max": 8,
            "description": "모델이 다루는 소재 강종. 0~8개. 소재를 가리지 않으면 적지 않는다",
            "why": "공통 수준 경계의 소재 조건 축이다. 와전류 응답처럼 측정값이 소재에 따라 달라지는 공정에서 적용 범위를 밝힌다",
            "example": "[SPCC]"
          },
          {
            "path": "domain.labels",
            "type": "string-set",
            "required": false,
            "min": 2,
            "max": 64,
            "description": "모델이 내놓을 수 있는 판정 레이블 전체(허용 레이블 집합). 서로 다른 문자열 2~64개이고 값은 자유다",
            "why": "규약 밖 레이블 값이 섞이지 않게 값 집합을 미리 고정한다(허용 레이블 집합 의무). 0.1 에는 레이블 코드 목록이 없어 값은 자유이고 개수만 본다",
            "example": "[OK, NG]"
          },
          {
            "path": "domain.retrain.modes",
            "type": "codelist",
            "required": false,
            "codelist": "retrain-mode",
            "min": 1,
            "max": 2,
            "description": "모델을 다시 학습하는 방식. 코드 목록 retrain-mode 의 값 1~2개",
            "why": "현장 조건이 바뀌었을 때 모델을 어떻게 유지하는지 사용자가 도입 전에 알게 한다(재학습 정책 의무)",
            "example": "[full, adapt]"
          },
          {
            "path": "domain.semantic_id",
            "type": "reserved",
            "required": false,
            "description": "AAS(Asset Administration Shell) semantic ID 를 적는 예약 자리. 문자열이고 빈 문자열도 받는다",
            "why": "AAS 와 장기적으로 정합하려고 자리만 먼저 둔다. 0.1 은 값을 검사하지 않는다",
            "example": "\"\""
          }
        ],
        "catCodelist": true
      }
    ]
  }
];
