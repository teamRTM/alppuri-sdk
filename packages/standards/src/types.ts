// SPDX-License-Identifier: Apache-2.0
/**
 * 이 파일은 생성물이다 — 손으로 고치지 않는다.
 *
 * 정본: `packages/standards/schemas/**`
 * 생성: `pnpm --filter @alppuri/standards gen:types`
 * 스키마를 고치면 같은 커밋에서 이 파일을 다시 생성한다(drift 테스트가 강제한다).
 */

/** 생산품 식별 (product) — 생산품 식별 수준 L1 개체, L2 그룹, L3 시간창. 최소 요건이 L3 이라 식별 불가 탈락은 없다. */
export type Product = {
  /** 식별 수준. L1 개체(시리얼), L2 그룹(랏, 코일, 배치), L3 시간창(발생원 + 시각 구간). */
  readonly level: 'L1' | 'L2' | 'L3';
  /** 개체 시리얼. L1 에서 필수. */
  readonly serial?: string;
  /** 그룹 식별자(랏, 코일, 배치). L2 에서 필수이고 L1 에서는 강등 판정에 쓰인다. */
  readonly lot?: string;
  /** 시간창. L3 에서 필수. */
  readonly window?: {
    /** 발생원 식별자(설비, 라인). */
    readonly source: string;
    /** 시작 시각 (RFC3339). */
    readonly from: string;
    /** 종료 시각 (RFC3339). */
    readonly to: string;
  };
};

/** 입출력 스키마 선언 (io-schema) — 모델과 함수의 입출력 필드 선언. config 는 EHM 선례의 con, cat, ref 3유형에 자유 문자열 str 을 더한 4유형이고 depth 마다 description 이 필수다. */
export type IoSchema = {
  /** 이 스키마가 무엇을 담는지. 자동 카드 생성이 이 문구를 쓴다. */
  readonly description: string;
  /** 최상위 필드 목록. 1000 개가 상한이다(검증 작업량을 묶는다). */
  readonly fields: readonly IoSchemaField[];
};

/** 필드 하나. 값 필드(config 보유) 또는 그룹 필드(하위 fields 보유) 둘 중 하나다. */
export type IoSchemaField = IoSchemaLeafField | IoSchemaGroupField;

/** 값 필드. config 3유형 중 하나로 값의 범위를 선언한다. */
export type IoSchemaLeafField = {
  /** 필드 이름. */
  readonly name: string;
  /** 이 필드의 뜻. depth 마다 필수다. */
  readonly description: string;
  readonly config: IoSchemaConfig;
};

/** 그룹 필드. 하위 필드를 중첩한다. */
export type IoSchemaGroupField = {
  /** 그룹 이름. */
  readonly name: string;
  /** 이 그룹의 뜻. depth 마다 필수다. */
  readonly description: string;
  /** 하위 필드 목록. 1000 개가 상한이다(검증 작업량을 묶는다). */
  readonly fields: readonly IoSchemaField[];
};

/** 값 선언 4유형: con 연속값, cat 카테고리, ref 레퍼런스 개수 (EHM 선례 3유형), str 자유 문자열. */
export type IoSchemaConfig =
  | IoSchemaContinuousConfig
  | IoSchemaCategoricalConfig
  | IoSchemaReferenceConfig
  | IoSchemaStringConfig;

/** con — 연속값. min, max, interval 로 범위를 닫는다. */
export type IoSchemaContinuousConfig = {
  readonly kind: 'con';
  /** 최소값. */
  readonly min: number;
  /** 최대값. */
  readonly max: number;
  /** 허용 간격. 0 보다 커야 한다. */
  readonly interval: number;
};

/** cat — 카테고리. 허용 값 집합을 열거한다. */
export type IoSchemaCategoricalConfig = {
  readonly kind: 'cat';
  /** 허용 카테고리 값 집합. */
  readonly categories: readonly string[];
};

/** ref — 레퍼런스. 참조 개수를 선언한다. */
export type IoSchemaReferenceConfig = {
  readonly kind: 'ref';
  /** 참조 개수. */
  readonly count: number;
};

/** str — 자유 문자열. 범주가 열린 값(시리얼 등). max_length 는 선택 상한이다. */
export type IoSchemaStringConfig = {
  readonly kind: 'str';
  /** 최대 길이(문자 수). */
  readonly max_length?: number;
};

/** 모델 선언 본문 (model-body) — 모델 하나의 선언 본문. repo 정본 manifest.json(모델 매니페스트)과 모듈 매니페스트의 models[] 항목이 이 본문을 공유한다. 봉투를 닫는 쪽(unevaluatedProperties)은 각 상위 스키마다. */
export type ModelBody = {
  /** 모듈 안에서 유일한 모델 식별자. */
  readonly model_id: string;
  /** 모델의 목적. */
  readonly purpose: string;
  /** 적용 데이터 프로파일 참조(profile.json 의 프로파일 식별자). */
  readonly data_profile_ref: string;
  readonly input: IoSchema;
  /** 허용 레이블 집합 (9 의무 중 6번, 모델 단위 선언). 비어 있으면 R03. */
  readonly allowed_labels: readonly string[];
  readonly output: IoSchema;
  readonly input_from: ModelBodyInputFrom;
  readonly retrain_policy: ModelBodyRetrainPolicy;
  /** 실행 위치. */
  readonly execution: 'cloud' | 'onprem' | 'edge';
  /** 모델 선언 버전 (semver). */
  readonly version: string;
  /** 이 모델이 다루는 생산품 식별 수준. */
  readonly product_level: 'L1' | 'L2' | 'L3';
  /** AAS(Asset Administration Shell) 장기 정합용 예약 필드. 값은 비워도 통과한다(누락도 통과, W13 경고 대상). */
  readonly semanticId?: string;
  readonly coverage_boundary?: ModelBodyCoverageBoundary;
  /** 이 선언이 속한 라이선스 영역. 미선언은 스키마 실패가 아니라 R12 소관이다(규칙 귀속 1:1 유지). */
  readonly license?: string;
};

/** 입력 출처. 공정 target 또는 다른 모델 참조(= chaining 선언)다. */
export type ModelBodyInputFrom =
  ModelBodyInputFromTarget | ModelBodyInputFromModel | ModelBodyInputFromRepo;

/** 공정 target 에서 직접 받는다. */
export type ModelBodyInputFromTarget = {
  readonly kind: 'target';
  /** 공정 target 식별자. */
  readonly target: string;
};

/** 같은 모듈 안의 다른 모델 출력을 받는다. 모듈 매니페스트에서만 쓰는 표현이다. */
export type ModelBodyInputFromModel = {
  readonly kind: 'model';
  /** 같은 모듈 안의 모델 식별자. */
  readonly model_id: string;
};

/** 다른 repo 의 모델 출력을 받는다. 모듈 분해가 model 참조를 이 표현으로 다시 쓴다. */
export type ModelBodyInputFromRepo = {
  readonly kind: 'repo';
  /** ns/repo 참조. */
  readonly repo: string;
};

/** 재학습 데이터 정책 (9 의무 중 7번, 모델 단위). */
export type ModelBodyRetrainPolicy = {
  /** 재학습 방식. full 전체 재학습, adapt 적응. */
  readonly mode: 'full' | 'adapt';
  /** 재학습에 쓰는 데이터 범위 선언. */
  readonly data_scope: string;
  /** 재학습 데이터 전송에 권리자 승인이 필요한지. */
  readonly approval_required: boolean;
};

/** 공통 수준 경계(70/30 흡수). 미선언은 W18 경고이고 스키마 필수가 아니다. */
export type ModelBodyCoverageBoundary = {
  /** 커버하는 공정 유형. */
  readonly process_types: readonly string[];
  /** 센서 구성(예: 로드셀 4축 합산). */
  readonly sensor_config: string;
  /** 소재 조건. */
  readonly material_conditions: readonly string[];
};

/** 모델 매니페스트 (repo 정본 manifest.json) — 모델 repo 1개의 정본 선언. 모듈 매니페스트를 분해하면 이 형식 N개가 된다. ONNX metadata_props 는 보조 미러이고 정본이 아니다. */
export type ModelManifest = ModelBody & {
  /** 적합성을 주장하는 규격 버전(예: v0.1-draft). 제품 버전과 다른 축이다. */
  readonly standard_version: string;
  readonly module?: ModelManifestModule;
};

/** 모듈 공통 필드 복제본. 모듈 매니페스트 분해가 채우고 역합성이 되돌린다. */
export type ModelManifestModule = {
  /** 모듈 식별자. */
  readonly module_id: string;
  /** 소속 기관 slug. repo 네임스페이스로도 쓰인다. */
  readonly organization: string;
  /** 모듈이 주장하는 규격 버전. */
  readonly standard_version: string;
};

/** 모듈 매니페스트 (모듈당 1개, models[] 열거) — 뿌리 표준의 원형 형식. 알뿌리는 모델당 repo 1개이므로 이 형식을 모델 매니페스트 N개로 분해해 등재하고, 모듈 전체는 collection 으로 표현한다. */
export type ModuleManifest = {
  /** 적합성을 주장하는 규격 버전. */
  readonly standard_version: string;
  /** 모듈 식별자. */
  readonly module_id: string;
  /** 소속 기관 slug. 분해 시 repo 네임스페이스가 된다. */
  readonly organization: string;
  /** 모듈이 담은 모델 선언 목록. model_id 는 모듈 안에서 유일하다. */
  readonly models: readonly ModelBody[];
};

/** 데이터 봉투 (envelope) — 공유 DB 레코드의 모양. 기록이 계약이다 — exporter 없이 형식만 맞춰 직접 적재해도 이 스키마 검증이 판정 기준이다. */
export type Envelope = {
  readonly meta: EnvelopeMeta;
  readonly payload: EnvelopePayload;
};

/** meta 결합 불변식. 이 블록의 required 위반은 R01 이 아니라 R02 에 귀속된다(가장 구체적인 규칙 1건 귀속). */
export type EnvelopeMeta = {
  /** 공정 산출물 식별자. */
  readonly unit_id: string;
  readonly product: Product;
  /** 레시피 식별자. */
  readonly recipe: string;
  /** 발생 시각 (RFC3339). */
  readonly timestamp: string;
  /** 발생원(설비, 라인, 센서 구성). */
  readonly source: string;
  /** 공정 단계. */
  readonly stage: string;
  /** 이 레코드를 만든 검증, 전처리 함수의 식별자와 버전. */
  readonly processing: readonly EnvelopeProcessingStep[];
  /** 원천 unit_id 목록. 집계형 chaining 에서 여러 원천을 승계한다. */
  readonly sources: readonly string[];
  /** 판정 계보. 기여 모델을 덧붙인다. model tree(base_model 파생 족보)와 다른 축이다. */
  readonly lineage: readonly EnvelopeLineageEntry[];
};

/** 적용된 함수 1건. */
export type EnvelopeProcessingStep = {
  /** 함수 식별자. function repo 선언과 대조한다. */
  readonly function_id: string;
  /** 함수 버전 (semver). */
  readonly version: string;
};

/** 기여 모델 1건. */
export type EnvelopeLineageEntry = {
  /** 기여 모델 식별자. */
  readonly model_id: string;
  /** 기여 모델 버전 (semver). */
  readonly version: string;
};

/** 본문. 작으면 인라인, 대용량이면 객체 스토리지 참조다. */
export type EnvelopePayload = EnvelopeInlinePayload | EnvelopeObjectStorePayload;

/** 인라인 본문. */
export type EnvelopeInlinePayload = {
  readonly kind: 'inline';
  /** 본문 객체. */
  readonly data: Readonly<Record<string, unknown>>;
};

/** S3 호환 객체 스토리지 참조. */
export type EnvelopeObjectStorePayload = {
  readonly kind: 'objectstore';
  /** 버킷 이름. 실행 환경 allowlist 와 대조한다. */
  readonly bucket: string;
  /** 객체 키. */
  readonly key: string;
  /** 객체 크기. */
  readonly size_bytes: number;
  /** 무결성 대조용 SHA-256 (소문자 hex). 적재 전 대조한다. */
  readonly checksum_sha256?: string;
};

/** function 선언 (repo 정본 function.json) — 검증, 전처리 함수 repo 1개의 정본 선언. 봉투 meta.processing[] 이 이 선언의 function_id 와 version 을 참조한다. */
export type FunctionDeclaration = {
  /** 적합성을 주장하는 규격 버전. */
  readonly standard_version: string;
  /** 함수 식별자. 9 의무 인터페이스 이름이면 그 시그니처와 일치해야 한다(불일치는 R04). */
  readonly function_id: string;
  /** 함수 버전 (semver). */
  readonly version: string;
  /** 함수 종류. */
  readonly kind: 'validation' | 'preprocessing';
  /** 적용 가능한 데이터 프로파일 식별자 목록. */
  readonly applicable_profiles: readonly string[];
  readonly input: IoSchema;
  readonly output: IoSchema;
  /** 이 선언이 속한 라이선스 영역. 미선언은 스키마 실패가 아니라 R12 소관이다. */
  readonly license?: string;
};

/** 산출물 선언 문법 v0 (repo 루트 manifest.yaml 또는 manifest.json) — 표준 규격 버전과 다른 축의 느슨한 선언 문법. 최상위 필드는 닫혀 있고 extra 는 검사하지 않는다. kind 별 필수 필드는 조건부로 강제한다. */
export type ManifestV0 = {
  /** 선언 문법 버전. 표준 규격 버전(standard_version)과 다른 축이다. */
  readonly manifest_version: '0';
  /** 산출물 식별자. */
  readonly id: string;
  /** 산출물 종류. repo 종류와 맞아야 한다(dataset=dataset, function과 generator=function, model과 composite=model). */
  readonly kind: 'dataset' | 'function' | 'model' | 'generator' | 'composite';
  /** 산출물 버전 (semver). */
  readonly version: string;
  /** 소속 org. 선택이고, 적었으면 repo namespace 와 같아야 한다. */
  readonly owner?: string;
  /** SPDX 식별자 또는 LicenseRef-*. */
  readonly license: string;
  /** 한 줄 설명. 카드 자동 생성이 쓴다. */
  readonly description: string;
  readonly interface: ManifestV0Interface;
  readonly run?: ManifestV0Run;
  readonly data?: ManifestV0Data;
  /** 예제 목록. 실행형과 composite 는 1개 이상이 필수다. */
  readonly examples?: readonly ManifestV0Example[];
  /** composite 가 조립하는 산출물 참조. 키는 단계에서 부르는 이름이다. */
  readonly components?: Readonly<Record<string, unknown>>;
  /** composite 의 실행 단계. 순서가 있고 앞 단계만 참조한다. */
  readonly steps?: readonly ManifestV0Step[];
  /** composite 의 최종 출력 배선(필드 이름 → $단계.필드). */
  readonly output?: Readonly<Record<string, unknown>>;
  /** 과제가 적고 싶은 모든 것. 검증하지 않는다. */
  readonly extra?: Readonly<Record<string, unknown>>;
};

/** data.files 한 항목. 경로 또는 세그먼트 안 `*`, `?` glob. 128자, `*` 4개까지. */
export type ManifestV0DataFilePattern = string;

/** 입출력 선언. 필드 문법은 io-schema 다. dataset 은 output 만(레코드 모양). */
export type ManifestV0Interface = {
  readonly input?: IoSchema;
  readonly output: IoSchema;
};

/** input 이 필수인 입출력 선언(실행형과 composite). */
export type ManifestV0InterfaceWithInput = {
  readonly input: IoSchema;
};

/** 실행 방법. 허브가 build 의 Dockerfile 을 빌드하고 port 에 POST /invoke 를 보낸다. */
export type ManifestV0Run = {
  /** repo 안 Dockerfile 경로. */
  readonly build: string;
  /** 컨테이너 포트. */
  readonly port: number;
  /** 호출 규약. */
  readonly protocol?: 'http-json';
  /** 호출 1건의 시한(초). */
  readonly timeout_seconds?: number;
};

/** dataset 의 파일 위치와 형식. */
export type ManifestV0Data = {
  /** repo 안 파일 경로 또는 glob. 1개 이상 매칭돼야 한다. 대조 작업량을 묶으려고 패턴은 128자, `*` 는 4개까지다. */
  readonly files: ManifestV0DataFilePattern | readonly ManifestV0DataFilePattern[];
  /** 파일 형식. */
  readonly format: 'jsonl' | 'csv';
};

/** 예제 1건. input 과 expect 는 repo 안 파일 경로다. composite 는 from_dataset 도 쓸 수 있다. */
export type ManifestV0Example = {
  /** 예제 입력 파일 경로. */
  readonly input?: string;
  /** 기대 출력 파일 경로(선택). */
  readonly expect?: string;
  /** con 필드의 상대 오차(선택). */
  readonly tolerance?: number;
  readonly from_dataset?: ManifestV0DatasetSample;
};

/** 실행형 예제. input 파일이 필수다. */
export type ManifestV0FileExample = {
  readonly input: string;
};

/** dataset 산출물에서 예제를 뽑는다. */
export type ManifestV0DatasetSample = {
  /** namespace/repo 참조. */
  readonly ref: string;
  /** 뽑을 건수. */
  readonly limit?: number;
};

/** composite 부품 참조. */
export type ManifestV0Component = {
  /** namespace/repo 참조. */
  readonly ref: string;
  /** 부품 버전 (semver). */
  readonly version: string;
};

/** composite 실행 단계 1건. */
export type ManifestV0Step = {
  /** components 의 키. */
  readonly use: string;
  /** 입력 배선. 객체(필드 → $x.필드) 또는 $x 통째 전달. */
  readonly input?: Readonly<Record<string, unknown>> | string;
  /** 조건이 맞으면 이후 단계를 건너뛴다(선택). */
  readonly stop_if?: Readonly<Record<string, unknown>>;
};

/** 산출물 선언 문법 v1 (repo 루트 manifest.yaml 또는 manifest.json) — 문법(틀)만 본다. v0 에 standard(필수), domain(표준이 검사하는 도메인 블록), 입출력 cat 의 codelist 참조를 더하고, 확장은 x- 로 시작하는 키만 받는다(검사하지 않는다). 최상위는 닫혀 있고 v0 의 extra 는 없다. 표준 내용(코드 목록 값, 개수)은 선언한 표준 버전이 검사한다. */
export type ManifestV1 = {
  /** 선언 문법 버전. 표준 버전(standard)과 다른 축이다. */
  readonly manifest_version: '1';
  /** 따르는 표준 버전. major.minor 표기(예: "0.1")이고 patch 는 검증기가 최신을 적용한다. */
  readonly standard: string;
  /** 산출물 식별자. */
  readonly id: string;
  /** 산출물 종류. repo 종류와 맞아야 한다(dataset=dataset, function과 generator=function, model과 composite=model). */
  readonly kind: 'dataset' | 'function' | 'model' | 'generator' | 'composite';
  /** 산출물 버전 (semver). */
  readonly version: string;
  /** 소속 org. 선택이고, 적었으면 repo namespace 와 같아야 한다. */
  readonly owner?: string;
  /** SPDX 식별자 또는 LicenseRef-*. */
  readonly license: string;
  /** 한 줄 설명. 카드 자동 생성이 쓴다. */
  readonly description: string;
  readonly interface: ManifestV1Interface;
  readonly run?: ManifestV1Run;
  readonly data?: ManifestV1Data;
  /** 예제 목록. 실행형과 composite 는 1개 이상이 필수다. */
  readonly examples?: readonly ManifestV1Example[];
  /** composite 가 조립하는 산출물 참조. 키는 단계에서 부르는 이름이다. */
  readonly components?: Readonly<Record<string, unknown>>;
  /** composite 의 실행 단계. 순서가 있고 앞 단계만 참조한다. */
  readonly steps?: readonly ManifestV1Step[];
  /** composite 의 최종 출력 배선(필드 이름 → $단계.필드). */
  readonly output?: Readonly<Record<string, unknown>>;
  readonly domain?: ManifestV1Domain;
};

/** data.files 한 항목. 경로 또는 세그먼트 안 `*`, `?` glob. 128자, `*` 4개까지. */
export type ManifestV1DataFilePattern = string;

/** 입출력 선언. 필드 문법은 io-schema 다. dataset 은 output 만(레코드 모양). */
export type ManifestV1Interface = {
  readonly input?: ManifestV1IoSchema;
  readonly output: ManifestV1IoSchema;
};

/** input 이 필수인 입출력 선언(실행형과 composite). */
export type ManifestV1InterfaceWithInput = {
  readonly input: ManifestV1IoSchema;
};

/** 실행 방법. 허브가 build 의 Dockerfile 을 빌드하고 port 에 POST /invoke 를 보낸다. */
export type ManifestV1Run = {
  /** repo 안 Dockerfile 경로. */
  readonly build: string;
  /** 컨테이너 포트. */
  readonly port: number;
  /** 호출 규약. */
  readonly protocol?: 'http-json';
  /** 호출 1건의 시한(초). */
  readonly timeout_seconds?: number;
};

/** dataset 의 파일 위치와 형식. */
export type ManifestV1Data = {
  /** repo 안 파일 경로 또는 glob. 1개 이상 매칭돼야 한다. 대조 작업량을 묶으려고 패턴은 128자, `*` 는 4개까지다. */
  readonly files: ManifestV1DataFilePattern | readonly ManifestV1DataFilePattern[];
  /** 파일 형식. */
  readonly format: 'jsonl' | 'csv';
};

/** 예제 1건. input 과 expect 는 repo 안 파일 경로다. composite 는 from_dataset 도 쓸 수 있다. */
export type ManifestV1Example = {
  /** 예제 입력 파일 경로. */
  readonly input?: string;
  /** 기대 출력 파일 경로(선택). */
  readonly expect?: string;
  /** con 필드의 상대 오차(선택). */
  readonly tolerance?: number;
  readonly from_dataset?: ManifestV1DatasetSample;
};

/** 실행형 예제. input 파일이 필수다. */
export type ManifestV1FileExample = {
  readonly input: string;
};

/** dataset 산출물에서 예제를 뽑는다. */
export type ManifestV1DatasetSample = {
  /** namespace/repo 참조. */
  readonly ref: string;
  /** 뽑을 건수. */
  readonly limit?: number;
};

/** composite 부품 참조. */
export type ManifestV1Component = {
  /** namespace/repo 참조. */
  readonly ref: string;
  /** 부품 버전 (semver). */
  readonly version: string;
};

/** composite 실행 단계 1건. */
export type ManifestV1Step = {
  /** components 의 키. */
  readonly use: string;
  /** 입력 배선. 객체(필드 → $x.필드) 또는 $x 통째 전달. */
  readonly input?: Readonly<Record<string, unknown>> | string;
  /** 조건이 맞으면 이후 단계를 건너뛴다(선택). */
  readonly stop_if?: Readonly<Record<string, unknown>>;
};

/** 표준이 검사하는 도메인 블록. 문법은 객체이고 알려진 키(또는 x- 확장)만 있는지까지 본다. 값의 뜻(코드 목록, 개수)은 선언한 표준 버전이 본다. */
export type ManifestV1Domain = {
  /** 생산품 식별 수준. 값은 표준의 코드 목록이 본다. */
  readonly product_level?: unknown;
  /** 공정 유형 목록. 값과 개수는 표준이 본다. */
  readonly process?: unknown;
  /** 센서 구성. 값과 개수는 표준이 본다. */
  readonly sensors?: unknown;
  /** 소재 조건 목록. 값과 개수는 표준이 본다. */
  readonly materials?: unknown;
  /** 허용 레이블 집합. 값과 개수는 표준이 본다. */
  readonly labels?: unknown;
  /** 재학습 방식. 값과 개수는 표준이 본다. */
  readonly retrain?: unknown;
  /** AAS(Asset Administration Shell) 정합 예약 식별자. */
  readonly semantic_id?: unknown;
  /** function, generator 의 역할. 값은 표준의 코드 목록이 본다. */
  readonly role?: unknown;
};

/** 모델과 함수의 입출력 필드 선언. config 는 EHM 선례의 con, cat, ref 3유형에 자유 문자열 str 을 더한 4유형이고 depth 마다 description 이 필수다. v1 은 cat 이 categories 대신 표준 코드 목록(codelist)을 가리킬 수 있다. */
export type ManifestV1IoSchema = {
  /** 이 스키마가 무엇을 담는지. 자동 카드 생성이 이 문구를 쓴다. */
  readonly description: string;
  /** 최상위 필드 목록. 1000 개가 상한이다(검증 작업량을 묶는다). */
  readonly fields: readonly ManifestV1IoField[];
};

/** 필드 하나. 값 필드(config 보유) 또는 그룹 필드(하위 fields 보유) 둘 중 하나다. */
export type ManifestV1IoField = ManifestV1IoLeafField | ManifestV1IoGroupField;

/** 값 필드. config 3유형 중 하나로 값의 범위를 선언한다. */
export type ManifestV1IoLeafField = {
  /** 필드 이름. */
  readonly name: string;
  /** 이 필드의 뜻. depth 마다 필수다. */
  readonly description: string;
  readonly config: ManifestV1IoConfig;
};

/** 그룹 필드. 하위 필드를 중첩한다. */
export type ManifestV1IoGroupField = {
  /** 그룹 이름. */
  readonly name: string;
  /** 이 그룹의 뜻. depth 마다 필수다. */
  readonly description: string;
  /** 하위 필드 목록. 1000 개가 상한이다(검증 작업량을 묶는다). */
  readonly fields: readonly ManifestV1IoField[];
};

/** 값 선언 4유형: con 연속값, cat 카테고리, ref 레퍼런스 개수 (EHM 선례 3유형), str 자유 문자열. kind 로 갈래를 먼저 고르고 그 갈래의 규칙만 본다(첫 오류 위치가 다른 갈래로 새지 않는다). */
export type ManifestV1IoConfig =
  | ManifestV1IoContinuousConfig
  | ManifestV1IoCategoricalConfig
  | ManifestV1IoReferenceConfig
  | ManifestV1IoStringConfig;

/** con — 연속값. min, max, interval 로 범위를 닫는다. */
export type ManifestV1IoContinuousConfig = {
  readonly kind: 'con';
  /** 최소값. */
  readonly min: number;
  /** 최대값. */
  readonly max: number;
  /** 허용 간격. 0 보다 커야 한다. */
  readonly interval: number;
};

/** cat — 카테고리. 허용 값 집합을 categories 로 열거하거나 codelist 로 표준 코드 목록을 가리킨다(둘 중 하나만). */
export type ManifestV1IoCategoricalConfig = {
  readonly kind: 'cat';
  /** 허용 카테고리 값 집합. */
  readonly categories?: readonly string[];
  /** 표준 코드 목록 id. 목록 해석은 선언한 표준 버전이 한다. */
  readonly codelist?: string;
};

/** ref — 레퍼런스. 참조 개수를 선언한다. */
export type ManifestV1IoReferenceConfig = {
  readonly kind: 'ref';
  /** 참조 개수. */
  readonly count: number;
};

/** str — 자유 문자열. 범주가 열린 값(시리얼 등). max_length 는 선택 상한이다. */
export type ManifestV1IoStringConfig = {
  readonly kind: 'str';
  /** 최대 길이(문자 수). */
  readonly max_length?: number;
};
