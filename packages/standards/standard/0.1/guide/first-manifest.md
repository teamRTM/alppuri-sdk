# 첫 매니페스트 쓰기

이 가이드는 모델 저장소 하나에 표준 0.1 을 따르는 `manifest.yaml` 을 처음부터 써 본다. 다 쓰고 나면 저장소에
push 하고 검사 탭에서 결과를 확인한다. 데이터셋, 함수, 생성기, 묶음의 예제는 이 페이지 아래에 kind 별로 있다.

## 1. 틀 잡기

저장소 루트에 `manifest.yaml` 을 만들고 맨 위 세 줄부터 적는다.

```yaml
manifest_version: "1"
standard: "0.1"
kind: model
```

- `manifest_version` 은 파일의 틀(문법) 버전이다. 지금은 `"1"` 을 쓴다.
- `standard` 는 따르는 표준 버전이다. **따옴표로 감싼 major.minor** 로 적는다. `0.1`(숫자)나 `"0.1.0"`(patch 까지)은 거부된다.
- `kind` 는 저장소 종류와 맞아야 한다. 모델 저장소면 `model` 이다.

## 2. 산출물 정보

```yaml
id: prop-predictor
version: 0.3.1
license: LicenseRef-demolab-eval
description: 와전류 대표값으로 소재 기계적 물성 4종을 예측한다
```

`id` 는 소문자로 시작하는 짧은 이름이고, `version` 은 산출물 자체의 버전(semver)이다. 표준 버전과 헷갈리지 않는다.

## 3. 입출력 선언

모델이 받는 값과 내는 값을 필드 목록으로 적는다. 입력과 출력, 그리고 필드마다 `description` 이 필수다.
연속값은 `con` 이고 범위(`min`, `max`)와 간격(`interval`)을 함께 적는다.

```yaml
interface:
  input:
    description: 측정 조건
    fields:
      - { name: temperature_c, description: 측정 온도(℃), config: { kind: con, min: -10, max: 80, interval: 0.1 } }
  output:
    description: 예측 물성
    fields:
      - { name: yield_mpa, description: 항복강도(MPa), config: { kind: con, min: 100, max: 800, interval: 0.1 } }
```

양불처럼 범주를 내는 필드는 값을 손으로 적지 말고 표준 코드 목록을 가리키는 것이 좋다.

```yaml
      - { name: pass, description: 양불, config: { kind: cat, codelist: judgement-2class } }
```

## 4. 실행 규약과 호출 예제

```yaml
run: { build: Dockerfile, port: 8080 }
examples:
  - input: examples/coil-078.input.json
```

`run.build` 의 Dockerfile 과 `examples` 가 가리키는 파일은 저장소에 실제로 있어야 한다. 없으면 검사가 거부한다(M02).

## 5. 도메인 블록

`domain` 이 표준이 검사하는 부분이다. model 은 제품 수준과 공정이 필수다.

```yaml
domain:
  product_level: L1
  process: [eddy-current-inspection]
```

- 값은 사람용 이름이 아니라 코드 목록의 **id** 로 적는다(`와전류 검사` 가 아니라 `eddy-current-inspection`).
- 어떤 경로에 무엇을 몇 개 적을 수 있는지는 레퍼런스의 model 표가 정한다. 센서, 소재, 허용 레이블, 재학습 방식은 선택이다.
- 표준에 아직 없는 어휘는 `x-` 로 시작하는 확장 키에 적는다. 검사하지 않고, 여러 저장소가 쓰면 다음 표준의 후보가 된다.

## 6. 합치기

여기까지를 합치면 최소 모델 선언이 된다.

```yaml
manifest_version: "1"
standard: "0.1"
id: prop-predictor
kind: model
version: 0.3.1
license: LicenseRef-demolab-eval
description: 와전류 대표값으로 소재 기계적 물성 4종을 예측한다
interface:
  input:
    description: 측정 조건
    fields:
      - { name: temperature_c, description: 측정 온도(℃), config: { kind: con, min: -10, max: 80, interval: 0.1 } }
  output:
    description: 예측 물성
    fields:
      - { name: yield_mpa, description: 항복강도(MPa), config: { kind: con, min: 100, max: 800, interval: 0.1 } }
run: { build: Dockerfile, port: 8080 }
examples:
  - input: examples/coil-078.input.json
domain:
  product_level: L1
  process: [eddy-current-inspection]
```

## 7. 검사 결과 읽기

push 하면 저장소의 검사 탭에 결과가 나온다.

- **M01 선언 문법 위반**: 틀이 어긋났다. 오타 난 최상위 키, 빠진 필수 필드, 잘못된 `standard` 표기가 여기 걸린다.
- **M02 선언이 가리키는 파일 없음**: `examples`, `run.build`, `data.files` 가 가리키는 파일이 없다.
- **M03 표준 적합**: `domain` 의 값이 코드 목록 밖이거나 개수가 맞지 않는다. 항목 옆에 비슷한 값 추천과 코드 목록,
  레퍼런스 링크가 붙는다. 표준 0.1 은 draft 라 지금은 참고로만 나오고, 발행되면 다음 commit 부터 막는다.

## 흔한 오류

| 증상 | 원인 | 고치는 법 |
| --- | --- | --- |
| `/standard` 에서 M01 | `standard: 0.1` 처럼 따옴표가 없다 | `standard: "0.1"` |
| `/licence` 에서 M01 | 최상위 키 오타 | 표에 있는 이름(`license`)으로. 자유 메모는 `x-` 키에 |
| `domain.process` 에 목록 밖 값 | `eddy_current` 처럼 id 가 아닌 표기 | 추천 값(`eddy-current-inspection`)으로 |
| `domain.product_level` 개수 위반 | `[L1, L2]` 처럼 둘을 적었다 | 정확히 하나만 |
