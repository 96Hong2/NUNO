import type { PresetTwinKey } from "./preset-twin-key";

/** 「헤어」 샘플의 코드 이름. 「트윈 꾸미기」 썸네일 순서 그대로다. */
export const TWIN_HAIRS = [
  "side-braid",
  "wave-bang",
  "wine-halfup",
  "long-seethrough",
  "hime-bang",
  "layered",
  "ribbon-bun",
  "messy-bun",
] as const;

export type TwinHair = (typeof TWIN_HAIRS)[number];

/** 썸네일 아래 이름 */
export const TWIN_HAIR_NAMES: Readonly<Record<TwinHair, string>> = {
  "side-braid": "옆 땋은 머리",
  "wave-bang": "물결 웨이브",
  "wine-halfup": "와인 반묶음",
  "long-seethrough": "긴 생머리",
  "hime-bang": "일자 앞머리",
  layered: "레이어드",
  "ribbon-bun": "리본 올림머리",
  "messy-bun": "메시 번",
};

/**
 * 트윈마다 기본 사진의 머리. 이 머리를 고르면 저장 값에 헤어 키를 적지 않는다(처음 값과 같다).
 * 기본 머리 칸은 따로 그림을 두지 않고 트윈 기본 그림을 쓴다.
 */
export const PRESET_DEFAULT_HAIR: Readonly<Record<PresetTwinKey, TwinHair>> = {
  yuna: "long-seethrough",
  harin: "ribbon-bun",
  serin: "hime-bang",
  moa: "long-seethrough",
  lulu: "side-braid",
  noel: "wine-halfup",
};

/** 「메이크업」 샘플의 코드 이름. 썸네일 순서 그대로이고, 맨 앞 「없음」 은 키가 없는 값이다. */
export const TWIN_MAKEUPS = [
  "natural",
  "pink-blush",
  "glossy-rose",
  "wine-mood",
  "purple-point",
] as const;

export type TwinMakeup = (typeof TWIN_MAKEUPS)[number];

export const TWIN_MAKEUP_NAMES: Readonly<Record<TwinMakeup, string>> = {
  natural: "청순 내추럴",
  "pink-blush": "핑크 블러셔",
  "glossy-rose": "글로시 로즈",
  "wine-mood": "와인 무드",
  "purple-point": "퍼플 포인트",
};

export function isTwinHair(value: unknown): value is TwinHair {
  return typeof value === "string" && (TWIN_HAIRS as readonly string[]).includes(value);
}

export function isTwinMakeup(value: unknown): value is TwinMakeup {
  return typeof value === "string" && (TWIN_MAKEUPS as readonly string[]).includes(value);
}
