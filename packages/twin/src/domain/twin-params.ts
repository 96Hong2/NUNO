import type { PresetTwinKey } from "./preset-twin-key";
import {
  isTwinHair,
  isTwinMakeup,
  PRESET_DEFAULT_HAIR,
  TWIN_HAIR_NAMES,
  TWIN_HAIRS,
  TWIN_MAKEUP_NAMES,
  TWIN_MAKEUPS,
  type TwinHair,
  type TwinMakeup,
} from "./twin-style";

/** 「체형 고르기」 칩 여섯의 코드 이름. 칩 순서 그대로다. */
export const BODY_PRESETS = [
  "original",
  "slim",
  "regular",
  "curvy",
  "athletic",
  "relaxed",
] as const;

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

/**
 * 트윈 꾸미기와 체형 편집의 막대 값. 기기 표 twin_params 의 params 칸에 JSON 으로 적는다.
 * 새 조절 항목은 여기에 선택 키(`눈앞트임?: number` 꼴, 기본 0) 하나를 더한다. 이미 적은 판에는 그 키가 없다.
 */
export interface TwinParams {
  /** 「얼굴 폭」 막대(-100~100). 0 이 사진 그대로 */
  faceWidth: number;
  /** 「눈 크기」 막대(-100~100). 0 이 사진 그대로 */
  eyeSize: number;
  // 아래 얼굴 막대는 모두 -100~100 이고 없으면 0(사진 그대로)이다.
  cheekWidth?: number;
  jawWidth?: number;
  chinTaper?: number;
  chinLength?: number;
  midFace?: number;
  eyeWidth?: number;
  eyeHeight?: number;
  eyeGap?: number;
  eyeTilt?: number;
  noseSize?: number;
  noseWing?: number;
  noseLength?: number;
  mouthSize?: number;
  mouthWidth?: number;
  lipThickness?: number;
  philtrum?: number;
  mouthCorner?: number;
  bodyPreset: BodyPreset;
  /** 「어깨 폭」 막대(-100~100). 0 이 고른 칩 그대로 */
  shoulderWidth: number;
  // 아래 체형 막대는 모두 -100~100 이고 없으면 0(고른 칩 그대로)이다.
  waistWidth?: number;
  hipWidth?: number;
  thighWidth?: number;
  calfWidth?: number;
  armWidth?: number;
  legLength?: number;
  /** 「직접 늘려 맞추기」 좌우 % */
  stretchX: number;
  /** 「직접 늘려 맞추기」 위아래 % */
  stretchY: number;
  /** 「치수로 맞추기」 의 키(cm). 무대 안 트윈 크기를 정한다 */
  heightCm: number;
  /** 「헤어」 에서 고른 샘플. 없으면 그 트윈의 기본 머리다 */
  hair?: TwinHair;
  /** 「메이크업」 에서 고른 샘플. 없으면 「없음」 이다 */
  makeup?: TwinMakeup;
}

/** 값이 숫자인 키. 선택 키(`?: number`)도 들어간다 */
export type NumberKeyOf<P> = {
  [K in keyof P]-?: NonNullable<P[K]> extends number ? K : never;
}[keyof P];

export type TwinParamsNumberKey = NumberKeyOf<TwinParams>;

export interface ParamRange {
  min: number;
  max: number;
}

/** 꾸미기 부위. 「트윈 꾸미기」 아래 탭 순서다. 「체형」 은 체형 편집 화면이 맡는다 */
export type TwinEditPartKey =
  "base" | "face" | "eyes" | "nose" | "mouth" | "hair" | "makeup" | "body";

/** 샘플 하나를 고르는 항목의 키 */
export type TwinPickKey = "hair" | "makeup";

/** 고르기 항목 한 줄. 막대가 아니라 샘플 썸네일 목록으로 그린다 */
export type TwinPickItem = {
  [K in TwinPickKey]: {
    control: "pick";
    key: K;
    label: string;
    /** 썸네일 순서 */
    options: readonly NonNullable<TwinParams[K]>[];
    /** 썸네일 아래 이름 */
    names: Readonly<Record<NonNullable<TwinParams[K]>, string>>;
    /** 맨 앞에 두는 「없음」 썸네일 글자. 없으면 「없음」 칸이 없고, 처음 값은 트윈 기본 샘플이다 */
    noneLabel?: string;
    photo: true;
    describe: (value: NonNullable<TwinParams[K]>) => string;
  };
}[TwinPickKey];

/**
 * 조절 항목 한 줄. 화면은 control 로 그리는 꼴을 고른다.
 * slider 는 가운데가 기본인 막대, chips 는 칩 고르기, stepper 는 −, + 버튼, field 는 숫자 칸이다.
 */
export type TwinEditItem =
  | {
      control: "slider" | "stepper" | "field";
      key: TwinParamsNumberKey;
      /** 항목 이름. 막대 접근 이름과 항목 칩 글자다 */
      label: string;
      /** 막대 왼쪽, 오른쪽 끝 글자 */
      lowLabel?: string;
      highLabel?: string;
      range: ParamRange;
      /** 정면 사진을 바꾸면 true. 해시 재료와 기본 사진 판정에 들어간다 */
      photo: boolean;
      /** 처음 값이면 트윈 그림 접근 이름에서 뺀다. 나중에 더한 항목이라 옛 접근 이름을 지킨다 */
      optional?: true;
      /** 트윈 그림 접근 이름에 넣는 조각 */
      describe: (value: number) => string;
    }
  | {
      control: "chips";
      key: "bodyPreset";
      label: string;
      photo: true;
      describe: (value: BodyPreset) => string;
    }
  | TwinPickItem;

export interface TwinEditPart {
  key: TwinEditPartKey;
  /** 탭과 부위 버튼 글자 */
  label: string;
  items: readonly TwinEditItem[];
}

/** 얼굴 막대의 끝값. 셀카 보정 앱처럼 가운데 0, 양쪽 100 이다. */
const FACE_RANGE: ParamRange = { min: -100, max: 100 };
/** 체형 막대의 끝값. 얼굴 막대와 같다. */
const BODY_RANGE: ParamRange = { min: -100, max: 100 };

/**
 * 부위별 조절 항목. 새 얼굴 항목은 그 부위 items 에 optional 을 붙인 한 줄을 더하고
 * 얼굴 변형(`twin-face-warp.ts`)에 계산을 하나 더한다. 비교, 접근 이름, 해시 재료, 범위는 이 목록에서 뽑는다.
 * 항목이 둘 이상인 부위는 「트윈 꾸미기」 막대 위에 항목 칩 줄이 생긴다.
 * 「헤어」, 「메이크업」 은 샘플 하나를 고르는 pick 항목이고, 그림은 앱이 샘플 키로 고른다.
 */
export const TWIN_EDIT_PARTS: readonly TwinEditPart[] = [
  { key: "base", label: "기본 모습", items: [] },
  {
    key: "face",
    label: "얼굴형",
    items: [
      {
        control: "slider",
        key: "faceWidth",
        label: "얼굴 폭",
        lowLabel: "갸름하게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        describe: (value) => `얼굴 폭 ${value}`,
      },
      {
        control: "slider",
        key: "cheekWidth",
        label: "광대",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `광대 ${value}`,
      },
      {
        control: "slider",
        key: "jawWidth",
        label: "턱선",
        lowLabel: "갸름하게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `턱선 ${value}`,
      },
      {
        control: "slider",
        key: "chinTaper",
        label: "턱 끝",
        lowLabel: "뾰족하게",
        highLabel: "둥글게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `턱 끝 ${value}`,
      },
      {
        control: "slider",
        key: "chinLength",
        label: "턱 길이",
        lowLabel: "짧게",
        highLabel: "길게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `턱 길이 ${value}`,
      },
      {
        control: "slider",
        key: "midFace",
        label: "중안부",
        lowLabel: "짧게",
        highLabel: "길게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `중안부 ${value}`,
      },
    ],
  },
  {
    key: "eyes",
    label: "눈",
    items: [
      {
        control: "slider",
        key: "eyeSize",
        label: "눈 크기",
        lowLabel: "작게",
        highLabel: "크게",
        range: FACE_RANGE,
        photo: true,
        describe: (value) => `눈 크기 ${value}`,
      },
      {
        control: "slider",
        key: "eyeWidth",
        label: "눈 가로",
        lowLabel: "짧게",
        highLabel: "길게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `눈 가로 ${value}`,
      },
      {
        control: "slider",
        key: "eyeHeight",
        label: "눈 세로",
        lowLabel: "가늘게",
        highLabel: "둥글게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `눈 세로 ${value}`,
      },
      {
        control: "slider",
        key: "eyeGap",
        label: "눈 간격",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `눈 간격 ${value}`,
      },
      {
        control: "slider",
        key: "eyeTilt",
        label: "눈꼬리",
        lowLabel: "내려가게",
        highLabel: "올라가게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `눈꼬리 ${value}`,
      },
    ],
  },
  {
    key: "nose",
    label: "코",
    items: [
      {
        control: "slider",
        key: "noseSize",
        label: "코 크기",
        lowLabel: "작게",
        highLabel: "크게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `코 크기 ${value}`,
      },
      {
        control: "slider",
        key: "noseWing",
        label: "콧볼",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `콧볼 ${value}`,
      },
      {
        control: "slider",
        key: "noseLength",
        label: "코 길이",
        lowLabel: "짧게",
        highLabel: "길게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `코 길이 ${value}`,
      },
    ],
  },
  {
    key: "mouth",
    label: "입",
    items: [
      {
        control: "slider",
        key: "mouthSize",
        label: "입 크기",
        lowLabel: "작게",
        highLabel: "크게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `입 크기 ${value}`,
      },
      {
        control: "slider",
        key: "mouthWidth",
        label: "입 너비",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `입 너비 ${value}`,
      },
      {
        control: "slider",
        key: "lipThickness",
        label: "입술 두께",
        lowLabel: "얇게",
        highLabel: "도톰하게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `입술 두께 ${value}`,
      },
      {
        control: "slider",
        key: "philtrum",
        label: "인중 길이",
        lowLabel: "짧게",
        highLabel: "길게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `인중 길이 ${value}`,
      },
      {
        control: "slider",
        key: "mouthCorner",
        label: "입꼬리",
        lowLabel: "내려가게",
        highLabel: "올라가게",
        range: FACE_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `입꼬리 ${value}`,
      },
    ],
  },
  {
    key: "hair",
    label: "헤어",
    items: [
      {
        control: "pick",
        key: "hair",
        label: "헤어",
        options: TWIN_HAIRS,
        names: TWIN_HAIR_NAMES,
        photo: true,
        describe: (value) => `헤어 ${TWIN_HAIR_NAMES[value]}`,
      },
    ],
  },
  {
    key: "makeup",
    label: "메이크업",
    items: [
      {
        control: "pick",
        key: "makeup",
        label: "메이크업",
        options: TWIN_MAKEUPS,
        names: TWIN_MAKEUP_NAMES,
        noneLabel: "없음",
        photo: true,
        describe: (value) => `메이크업 ${TWIN_MAKEUP_NAMES[value]}`,
      },
    ],
  },
  {
    key: "body",
    label: "체형",
    items: [
      {
        control: "chips",
        key: "bodyPreset",
        label: "체형 고르기",
        photo: true,
        describe: (value) => BODY_PRESET_NAMES[value],
      },
      {
        control: "slider",
        key: "shoulderWidth",
        label: "어깨 폭",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: BODY_RANGE,
        photo: true,
        describe: (value) => `어깨 폭 ${value}`,
      },
      {
        control: "slider",
        key: "waistWidth",
        label: "허리",
        lowLabel: "가늘게",
        highLabel: "넓게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `허리 ${value}`,
      },
      {
        control: "slider",
        key: "hipWidth",
        label: "골반",
        lowLabel: "좁게",
        highLabel: "넓게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `골반 ${value}`,
      },
      {
        control: "slider",
        key: "thighWidth",
        label: "허벅지",
        lowLabel: "가늘게",
        highLabel: "굵게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `허벅지 ${value}`,
      },
      {
        control: "slider",
        key: "calfWidth",
        label: "종아리",
        lowLabel: "가늘게",
        highLabel: "굵게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `종아리 ${value}`,
      },
      {
        control: "slider",
        key: "armWidth",
        label: "팔 굵기",
        lowLabel: "가늘게",
        highLabel: "굵게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `팔 굵기 ${value}`,
      },
      {
        control: "slider",
        key: "legLength",
        label: "다리 길이",
        lowLabel: "짧게",
        highLabel: "길게",
        range: BODY_RANGE,
        photo: true,
        optional: true,
        describe: (value) => `다리 길이 ${value}`,
      },
      {
        control: "stepper",
        key: "stretchX",
        label: "좌우",
        range: { min: 85, max: 115 },
        photo: true,
        describe: (value) => `좌우 ${value}%`,
      },
      {
        control: "stepper",
        key: "stretchY",
        label: "위아래",
        range: { min: 90, max: 108 },
        photo: true,
        describe: (value) => `위아래 ${value}%`,
      },
      {
        // 키는 무대 안 크기만 바꾸고 사진은 원본 크기로 그린다.
        control: "field",
        key: "heightCm",
        label: "키",
        range: { min: 145, max: 185 },
        photo: false,
        describe: (value) => `키 ${value}cm`,
      },
    ],
  },
];

/** 모든 부위의 항목을 탭 순서대로 이은 목록 */
export const TWIN_EDIT_ITEMS: readonly TwinEditItem[] = TWIN_EDIT_PARTS.flatMap(
  (part) => part.items,
);

export function twinEditPart(key: TwinEditPartKey): TwinEditPart {
  const part = TWIN_EDIT_PARTS.find((item) => item.key === key);
  if (!part) throw new Error(`꾸미기 부위가 아니다: ${key}`);
  return part;
}

/** 막대마다 밀 수 있는 끝값. 화면의 막대와 버튼도 이 값으로 끈다. 목록의 range 에서 뽑는다. */
export const TWIN_PARAM_RANGES = Object.fromEntries(
  TWIN_EDIT_ITEMS.flatMap((item) =>
    item.control === "chips" || item.control === "pick" ? [] : [[item.key, item.range]],
  ),
) as Readonly<Record<TwinParamsNumberKey, ParamRange>>;

/** 「직접 늘려 맞추기」 의 「−」, 「+」 한 번에 바뀌는 % */
export const STRETCH_STEP = 2;

/** 프리셋 처음 값. 기기 표에 저장한 판이 없으면 이 값이다. 여기 없는 선택 키의 처음 값은 0 이다. */
export const DEFAULT_TWIN_PARAMS: Readonly<TwinParams> = {
  faceWidth: 0,
  eyeSize: 0,
  bodyPreset: "original",
  shoulderWidth: 0,
  stretchX: 100,
  stretchY: 100,
  heightCm: 162,
};

/**
 * 한 항목의 값. 선택 키가 빠진 옛 판은 처음 값으로 읽는다.
 * 고르기 항목은 고른 샘플 키이고, 고르지 않았으면 null 이다(트윈 기본 머리, 메이크업 없음).
 */
function valueOf(params: TwinParams, item: TwinEditItem): number | string | null {
  if (item.control === "pick") return params[item.key] ?? null;
  return params[item.key] ?? DEFAULT_TWIN_PARAMS[item.key] ?? 0;
}

/**
 * 숫자 항목 하나의 값. 화면은 막대 값을 이 함수로 읽는다.
 * 선택 키가 빠진 판도 처음 값(없으면 0)으로 읽어, 선택 키를 더해도 화면 코드를 고치지 않는다.
 */
export function twinParamValue<P extends TwinParams>(params: P, key: NumberKeyOf<P>): number {
  const value = params[key] as number | undefined;
  return value ?? (DEFAULT_TWIN_PARAMS as Partial<Record<keyof P, number>>)[key] ?? 0;
}

export function isBodyPreset(value: unknown): value is BodyPreset {
  return typeof value === "string" && (BODY_PRESETS as readonly string[]).includes(value);
}

/** 한 막대 값을 끝값 안으로 자른다. 숫자가 아니면 처음 값이다. */
export function clampParam(key: TwinParamsNumberKey, value: unknown): number {
  const fallback = DEFAULT_TWIN_PARAMS[key] ?? 0;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const { min, max } = TWIN_PARAM_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/**
 * 저장소에서 읽었거나 화면에서 받은 값을 막대 범위 안의 TwinParams 로 만든다.
 * 빠졌거나 잘못된 칸은 처음 값으로 채운다. 키 칸이 생기기 전에 적은 판은 키 162cm 로 읽는다.
 */
export function clampTwinParams(input: unknown): TwinParams {
  const source =
    typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const entries = TWIN_EDIT_ITEMS.flatMap((item) => {
    const value = source[item.key];
    if (item.control === "pick") {
      // 고르지 않았거나 모르는 샘플 키는 적지 않는다. 고르기 항목이 생기기 전의 판과 같은 꼴이다.
      const known = item.key === "hair" ? isTwinHair(value) : isTwinMakeup(value);
      return known ? [[item.key, value]] : [];
    }
    if (item.control !== "chips") {
      const clamped = clampParam(item.key, value);
      // 나중에 더한 항목은 처음 값이면 적지 않는다. 그 항목이 생기기 전의 판과 같은 꼴이다.
      if (item.optional && clamped === valueOf(DEFAULT_TWIN_PARAMS, item)) return [];
      return [[item.key, clamped]];
    }
    return [[item.key, isBodyPreset(value) ? value : DEFAULT_TWIN_PARAMS.bodyPreset]];
  });
  return Object.fromEntries(entries) as TwinParams;
}

/** 두 막대 값이 같은지. 「트윈 꾸미기」 가 저장한 값과 지금 값을 견주어 「저장」 과 나가기 시트를 정한다. */
export function sameTwinParams(a: TwinParams, b: TwinParams): boolean {
  return TWIN_EDIT_ITEMS.every((item) => valueOf(a, item) === valueOf(b, item));
}

/** 처음 값과 같은지. 「코디」 무대가 착장 사진을 쓸지 꾸민 트윈을 쓸지 고를 때 쓴다. */
export function isDefaultTwinParams(params: TwinParams): boolean {
  return sameTwinParams(params, DEFAULT_TWIN_PARAMS);
}

/**
 * 고른 항목만 처음 값으로 되돌린 값. 「처음과 비교」 와 「기본값으로」 가 쓴다.
 * 고르기 항목과 나중에 더한 항목은 키를 지운다.
 */
export function resetTwinItems(params: TwinParams, items: readonly TwinEditItem[]): TwinParams {
  const next: Record<string, unknown> = { ...params };
  for (const item of items) {
    if (item.control === "pick" || ("optional" in item && item.optional === true))
      delete next[item.key];
    else next[item.key] = valueOf(DEFAULT_TWIN_PARAMS, item);
  }
  return next as unknown as TwinParams;
}

/**
 * 고른 항목의 값만 뽑는다. 화면이 맡은 칸만 저장할 때 쓴다.
 * 고르지 않은 고르기 항목과 처음 값인 나중 항목은 undefined 로 넣어, 저장한 판에 덮을 때 옛 키를 지운다.
 */
export function pickTwinItems(
  params: TwinParams,
  items: readonly TwinEditItem[],
): Partial<TwinParams> {
  return Object.fromEntries(
    items.map((item) => {
      const value = valueOf(params, item);
      const unset =
        "optional" in item &&
        item.optional === true &&
        value === valueOf(DEFAULT_TWIN_PARAMS, item);
      return [item.key, unset ? undefined : (value ?? undefined)];
    }),
  );
}

/** 「헤어」 썸네일에서 테두리를 그릴 샘플. 고르지 않았으면 그 트윈의 기본 머리다. */
export function twinHairOf(preset: PresetTwinKey, params: TwinParams): TwinHair {
  return params.hair ?? PRESET_DEFAULT_HAIR[preset];
}

/**
 * 고르기 항목에서 샘플 하나(또는 「없음」 의 null)를 고른 값. 트윈 기본 머리를 고르면 헤어 키를 지운다.
 * 그래서 기본 머리로 돌아온 트윈은 처음 값과 같고 해시 재료도 그대로다.
 */
export function chooseTwinPick(
  preset: PresetTwinKey,
  params: TwinParams,
  key: TwinPickKey,
  value: string | null,
): TwinParams {
  const next: Record<string, unknown> = { ...params };
  const isDefault = value === null || (key === "hair" && value === PRESET_DEFAULT_HAIR[preset]);
  if (isDefault) delete next[key];
  else next[key] = value;
  return next as unknown as TwinParams;
}

/**
 * 트윈 그림의 접근 이름. 화면 읽기 도구와 e2e 가 캔버스 안 모습을 이 글로 읽는다.
 * 처음 값인 optional 항목은 넣지 않는다.
 * 예: 「얼굴 폭 0, 눈 크기 40, 콧볼 -20, 처음 체형, 어깨 폭 60, 좌우 104%, 위아래 100%, 키 162cm」
 */
export function describeTwinParams(params: TwinParams): string {
  return TWIN_EDIT_ITEMS.flatMap((item) => {
    const value = valueOf(params, item);
    if (item.control === "pick") {
      // 고르지 않은 헤어와 메이크업은 넣지 않아, 고르기 항목 전의 접근 이름과 같다.
      if (value === null) return [];
      return item.key === "hair"
        ? [item.describe(value as TwinHair)]
        : [item.describe(value as TwinMakeup)];
    }
    if (item.control === "chips") return [item.describe(value as BodyPreset)];
    if (item.optional && value === valueOf(DEFAULT_TWIN_PARAMS, item)) return [];
    return [item.describe(value as number)];
  }).join(", ");
}

/** 정면 사진 그리기 방식의 판. 같은 꾸민 값이라도 그리는 코드나 프리셋 기본 사진이 바뀌어 사진이 달라지면 올린다. */
export const TWIN_PHOTO_DRAW_VERSION = 6;

/**
 * 해시 재료에 값이 처음 값이어도 늘 넣는 키. 조절 항목 목록이 생기기 전의 해시 꼴을 지킨다.
 * 새 항목은 여기 더하지 않는다. 새 항목은 처음 값이 아닐 때만 재료에 들어가 이미 올린 사진의 해시가 그대로다.
 */
const ALWAYS_HASHED_KEYS: readonly TwinEditItem["key"][] = [
  "bodyPreset",
  "eyeSize",
  "faceWidth",
  "shoulderWidth",
  "stretchX",
  "stretchY",
];

/**
 * 꾸민 값 해시의 재료. 프리셋 키, 그리기 판, 사진을 바꾸는 항목 값을 잇는다.
 * 늘 넣는 키를 이름 순으로 먼저 잇고, 그 밖의 사진 항목은 처음 값이 아닐 때만 이름 순으로 뒤에 붙인다.
 * 예: 「harin|draw6|bodyPreset=original;eyeSize=0;faceWidth=60;shoulderWidth=0;stretchX=100;stretchY=100」
 * items 는 시험이 가짜 항목을 넣어 볼 때만 준다.
 */
export function twinPhotoSource(
  preset: string,
  params: TwinParams,
  items: readonly TwinEditItem[] = TWIN_EDIT_ITEMS,
): string {
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const always = ALWAYS_HASHED_KEYS.flatMap((key) => {
    const item = TWIN_EDIT_ITEMS.find((entry) => entry.key === key);
    return item ? [item] : [];
  });
  const extra = items
    .filter((item) => item.photo && !ALWAYS_HASHED_KEYS.includes(item.key))
    .filter((item) => valueOf(params, item) !== valueOf(DEFAULT_TWIN_PARAMS, item));
  const byKey = (a: TwinEditItem, b: TwinEditItem) => byName(a.key, b.key);
  const values = [...always.sort(byKey), ...extra.sort(byKey)]
    .map((item) => `${item.key}=${String(valueOf(params, item))}`)
    .join(";");
  return `${preset}|draw${TWIN_PHOTO_DRAW_VERSION}|${values}`;
}

/** 정면 사진이 프리셋 기본 사진과 같은지. 사진 항목만 본다(키만 바꾼 트윈은 기본이다). */
export function isDefaultTwinPhoto(params: TwinParams): boolean {
  return TWIN_EDIT_ITEMS.filter((item) => item.photo).every(
    (item) => valueOf(params, item) === valueOf(DEFAULT_TWIN_PARAMS, item),
  );
}
