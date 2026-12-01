/** 「체형 고르기」 칩 여섯의 코드 이름. 칩 순서 그대로다. */
export const BODY_PRESETS = ["original", "slim", "regular", "curvy", "athletic", "relaxed"] as const;

export type BodyPreset = (typeof BODY_PRESETS)[number];

/** 칩에 보이는 이름 */
export const BODY_PRESET_NAMES: Readonly<Record<BodyPreset, string>> = {
  original: "처음 체형",
  slim: "가는 체형",
  regular: "보통",
  curvy: "곡선 체형",
  athletic: "탄탄한 체형",
  relaxed: "여유 있는 체형",
};

/**
 * 칩마다 어깨, 허리, 골반 높이에서 몸을 좌우로 늘이는 배율. 1 이면 사진 그대로다.
 * 높이 사이는 이어서 바뀌고, 「어깨 폭」 막대는 이 어깨 배율 위에 곱한다.
 */
export interface BodyShape {
  shoulder: number;
  waist: number;
  hip: number;
}

export const BODY_PRESET_SHAPES: Readonly<Record<BodyPreset, BodyShape>> = {
  original: { shoulder: 1, waist: 1, hip: 1 },
  slim: { shoulder: 0.95, waist: 0.9, hip: 0.92 },
  regular: { shoulder: 1, waist: 1.04, hip: 1.02 },
  curvy: { shoulder: 0.98, waist: 0.94, hip: 1.1 },
  athletic: { shoulder: 1.08, waist: 1, hip: 0.98 },
  relaxed: { shoulder: 1.04, waist: 1.12, hip: 1.1 },
};

/** 트윈 꾸미기와 체형 편집의 막대 값. 기기 표 twin_params 의 params 칸에 JSON 으로 적는다. */
export interface TwinParams {
  /** 「얼굴 폭」 막대. 0 이 사진 그대로 */
  faceWidth: number;
  /** 「눈 크기」 막대. 0 이 사진 그대로 */
  eyeSize: number;
  bodyPreset: BodyPreset;
  /** 「어깨 폭」 막대. 0 이 고른 칩 그대로 */
  shoulderWidth: number;
  /** 「직접 늘려 맞추기」 좌우 % */
  stretchX: number;
  /** 「직접 늘려 맞추기」 위아래 % */
  stretchY: number;
  /** 「치수로 맞추기」 의 키(cm). 무대 안 트윈 크기를 정한다 */
  heightCm: number;
}

export type TwinParamsNumberKey = Exclude<keyof TwinParams, "bodyPreset">;

export interface ParamRange {
  min: number;
  max: number;
}

/** 막대마다 밀 수 있는 끝값. 화면의 막대와 버튼도 이 값으로 끈다. */
export const TWIN_PARAM_RANGES: Readonly<Record<TwinParamsNumberKey, ParamRange>> = {
  faceWidth: { min: -5, max: 5 },
  eyeSize: { min: -5, max: 5 },
  shoulderWidth: { min: -5, max: 5 },
  stretchX: { min: 85, max: 115 },
  stretchY: { min: 90, max: 108 },
  heightCm: { min: 145, max: 185 },
};

/** 「직접 늘려 맞추기」 의 「−」, 「+」 한 번에 바뀌는 % */
export const STRETCH_STEP = 2;

/** 프리셋 처음 값. 기기 표에 저장한 판이 없으면 이 값이다. */
export const DEFAULT_TWIN_PARAMS: Readonly<TwinParams> = {
  faceWidth: 0,
  eyeSize: 0,
  bodyPreset: "original",
  shoulderWidth: 0,
  stretchX: 100,
  stretchY: 100,
  heightCm: 162,
};

export function isBodyPreset(value: unknown): value is BodyPreset {
  return typeof value === "string" && (BODY_PRESETS as readonly string[]).includes(value);
}

/** 한 막대 값을 끝값 안으로 자른다. 숫자가 아니면 처음 값이다. */
export function clampParam(key: TwinParamsNumberKey, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_TWIN_PARAMS[key];
  const { min, max } = TWIN_PARAM_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/**
 * 저장소에서 읽었거나 화면에서 받은 값을 막대 범위 안의 TwinParams 로 만든다.
 * 빠졌거나 잘못된 칸은 처음 값으로 채운다. 키 칸이 생기기 전에 적은 판은 키 162cm 로 읽는다.
 */
export function clampTwinParams(input: unknown): TwinParams {
  const source = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  return {
    faceWidth: clampParam("faceWidth", source.faceWidth),
    eyeSize: clampParam("eyeSize", source.eyeSize),
    bodyPreset: isBodyPreset(source.bodyPreset) ? source.bodyPreset : DEFAULT_TWIN_PARAMS.bodyPreset,
    shoulderWidth: clampParam("shoulderWidth", source.shoulderWidth),
    stretchX: clampParam("stretchX", source.stretchX),
    stretchY: clampParam("stretchY", source.stretchY),
    heightCm: clampParam("heightCm", source.heightCm),
  };
}

/** 처음 값과 같은지. 「코디」 무대가 착장 사진을 쓸지 꾸민 트윈을 쓸지 고를 때 쓴다. */
export function isDefaultTwinParams(params: TwinParams): boolean {
  return (
    params.faceWidth === DEFAULT_TWIN_PARAMS.faceWidth &&
    params.eyeSize === DEFAULT_TWIN_PARAMS.eyeSize &&
    params.bodyPreset === DEFAULT_TWIN_PARAMS.bodyPreset &&
    params.shoulderWidth === DEFAULT_TWIN_PARAMS.shoulderWidth &&
    params.stretchX === DEFAULT_TWIN_PARAMS.stretchX &&
    params.stretchY === DEFAULT_TWIN_PARAMS.stretchY &&
    params.heightCm === DEFAULT_TWIN_PARAMS.heightCm
  );
}

/** 두 막대 값이 같은지. 「트윈 꾸미기」 가 저장한 값과 지금 값을 견주어 「저장」 과 나가기 시트를 정한다. */
export function sameTwinParams(a: TwinParams, b: TwinParams): boolean {
  return (
    a.faceWidth === b.faceWidth &&
    a.eyeSize === b.eyeSize &&
    a.bodyPreset === b.bodyPreset &&
    a.shoulderWidth === b.shoulderWidth &&
    a.stretchX === b.stretchX &&
    a.stretchY === b.stretchY &&
    a.heightCm === b.heightCm
  );
}

/**
 * 트윈 그림의 접근 이름. 화면 읽기 도구와 e2e 가 캔버스 안 모습을 이 글로 읽는다.
 * 예: 「얼굴 폭 0, 눈 크기 2, 처음 체형, 어깨 폭 3, 좌우 104%, 위아래 100%, 키 162cm」
 */
export function describeTwinParams(params: TwinParams): string {
  return [
    `얼굴 폭 ${params.faceWidth}`,
    `눈 크기 ${params.eyeSize}`,
    BODY_PRESET_NAMES[params.bodyPreset],
    `어깨 폭 ${params.shoulderWidth}`,
    `좌우 ${params.stretchX}%`,
    `위아래 ${params.stretchY}%`,
    `키 ${params.heightCm}cm`,
  ].join(", ");
}

/** 정면 사진 그리기 방식의 판. 같은 꾸민 값이라도 그리는 코드가 바뀌어 사진이 달라지면 올린다. */
export const TWIN_PHOTO_DRAW_VERSION = 1;

/** 정면 사진에 영향을 주는 막대. 키(`heightCm`)는 무대 안 크기만 바꾸고 사진은 원본 크기로 그려 뺀다. */
const PHOTO_PARAM_KEYS = [
  "bodyPreset",
  "eyeSize",
  "faceWidth",
  "shoulderWidth",
  "stretchX",
  "stretchY",
] as const satisfies readonly (keyof TwinParams)[];

/**
 * 꾸민 값 해시의 재료. 프리셋 키, 그리기 판, 사진을 바꾸는 막대 값을 이름 순으로 잇는다.
 * 예: 「harin|draw1|bodyPreset=original;eyeSize=0;faceWidth=3;shoulderWidth=0;stretchX=100;stretchY=100」
 */
export function twinPhotoSource(preset: string, params: TwinParams): string {
  const values = PHOTO_PARAM_KEYS.map((key) => `${key}=${String(params[key])}`).join(";");
  return `${preset}|draw${TWIN_PHOTO_DRAW_VERSION}|${values}`;
}

/** 정면 사진이 프리셋 기본 사진과 같은지. `twinPhotoSource` 와 같은 칸만 본다(키만 바꾼 트윈은 기본이다). */
export function isDefaultTwinPhoto(params: TwinParams): boolean {
  return PHOTO_PARAM_KEYS.every((key) => params[key] === DEFAULT_TWIN_PARAMS[key]);
}
