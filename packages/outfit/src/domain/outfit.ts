import type { WearStyle } from "./wear-style";

/** 코디에 든 옷 한 벌이 가리키는 것: 옷장 옷(ID)이나 설치 파일 견본 옷(키). */
export type GarmentRef = { kind: "garment"; id: string } | { kind: "sample"; key: string };

/** 옷 종류. 옷장(wardrobe)과 같은 값이지만 이 컨텍스트가 따로 갖는다(컨텍스트끼리 import 하지 않는다). */
export type OutfitCategory = "outer" | "top" | "bottom" | "shoes" | "bag" | "acc";

/**
 * 무대에서 옷이 놓이는 자리. 액세서리는 어디에 두르느냐로 나눈다.
 * 다리(타이츠, 레깅스, 레그워머), 목(머플러), 손(장갑), 머리(모자, 머리띠), 눈(안경, 선글라스).
 */
export type OutfitSlot =
  "legwear" | "shoes" | "bottom" | "top" | "outer" | "bag" | "hands" | "neck" | "head" | "eyes";

/**
 * 「옷 조정」 으로 옮긴 옷 한 벌의 모습. 없으면 처음 모습(무대가 정한 자리, 크기, 각도)이다.
 * offsetX, offsetY 는 트윈 그림 폭과 높이에 대한 비율로 옮긴 거리다(오른쪽, 아래가 +).
 * scale 은 처음 크기에 곱하는 배율, rotation 은 시계 방향 각도(도), flipped 는 좌우 반전이다.
 */
export interface PieceAdjust {
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
  flipped: boolean;
}

export interface OutfitPiece {
  ref: GarmentRef;
  category: OutfitCategory;
  slot: OutfitSlot;
  /** 「옷 조정」 으로 바꾼 자리, 크기, 각도, 좌우. 없으면 처음 모습이다 */
  adjust?: PieceAdjust;
  /** 「옷 조정」 으로 정한 겹침 순서(0 이 맨 아래). 없으면 기본 겹침 순서로 끼운다 */
  layer?: number;
  /** 「옷 조정」 으로 고른 착용 방식. 없으면 처음 값이다(가방은 고르지 않음, 아이웨어는 눈에 쓰기) */
  wear?: WearStyle;
}

/** 지금 입은 옷. 넣은 순서대로다(액세서리 셋 제한이 이 순서를 쓴다). */
export type Outfit = readonly OutfitPiece[];

/**
 * 겹침 순서. 작을수록 아래에 그린다. 아래부터 다리, 신발, 하의, 상의, 아우터, 가방, 손, 목, 머리, 눈.
 * 눈(아이웨어)은 모자 위에 올려 쓸 수 있어 가장 바깥이다.
 */
const LAYER: Record<OutfitSlot, number> = {
  legwear: 0,
  shoes: 1,
  bottom: 2,
  top: 3,
  outer: 4,
  bag: 5,
  hands: 6,
  neck: 7,
  head: 8,
  eyes: 9,
};

/** 코디 자리 전체. 서버에 옮겨 둔 자리 표가 같은지 시험이 견준다 */
export const OUTFIT_SLOTS = Object.keys(LAYER) as OutfitSlot[];

/** 자리의 기본 겹침 순위. 작을수록 안쪽이다. 서버 지시문이 사용자가 바꾼 겹침을 가릴 때 쓴다. */
export function slotLayer(slot: OutfitSlot): number {
  return LAYER[slot];
}

/** 액세서리는 3개까지 겹친다. 넷째를 넣으면 가장 먼저 넣은 것이 빠진다. */
export const MAX_ACCESSORIES = 3;

/** 액세서리가 아니면 종류가 곧 자리다. 액세서리 자리를 모르면 머리로 둔다. */
export function slotOf(category: OutfitCategory, accessorySlot?: OutfitSlot): OutfitSlot {
  return category === "acc" ? (accessorySlot ?? "head") : category;
}

/** 액세서리 착용 위치. 옷장(wardrobe)의 값과 같다. 고르지 않았으면 null 이다. */
export type AccessorySlot = Extract<OutfitSlot, "head" | "eyes" | "neck" | "hands" | "legwear">;

/** 무대에 입힐 옷장 옷 한 벌의 재료 */
export interface ClosetGarment {
  id: string;
  category: OutfitCategory;
  accessorySpot: AccessorySlot | null;
}

/** 옷장 옷의 무대 옷. 액세서리는 고른 착용 위치 자리이고, 위치가 없으면 머리 자리다. */
export function closetGarmentPiece(garment: ClosetGarment): OutfitPiece {
  return {
    ref: { kind: "garment", id: garment.id },
    category: garment.category,
    slot: slotOf(garment.category, garment.accessorySpot ?? undefined),
  };
}

/** 무대에 그리는 옷장 옷인지. 착용 위치가 없는 액세서리는 그리지 않고 옷 카드로만 보인다. */
export function closetGarmentOnStage(
  garment: Pick<ClosetGarment, "category" | "accessorySpot">,
): boolean {
  return garment.category !== "acc" || garment.accessorySpot !== null;
}

export function sameRef(a: GarmentRef, b: GarmentRef): boolean {
  return (
    a.kind === b.kind &&
    (a.kind === "garment"
      ? a.id === (b as { id: string }).id
      : a.key === (b as { key: string }).key)
  );
}

export function refKey(ref: GarmentRef): string {
  return ref.kind === "garment" ? `g:${ref.id}` : `s:${ref.key}`;
}

export function isWorn(outfit: Outfit, ref: GarmentRef): boolean {
  return outfit.some((piece) => sameRef(piece.ref, ref));
}

/**
 * 옷 카드를 눌렀을 때. 입은 옷이면 벗고, 아니면 입는다.
 * 액세서리가 아닌 종류는 같은 종류를 바꾸고, 액세서리는 셋까지 겹친다.
 */
export function toggleGarment(outfit: Outfit, piece: OutfitPiece): Outfit {
  if (isWorn(outfit, piece.ref)) return outfit.filter((item) => !sameRef(item.ref, piece.ref));
  if (piece.category !== "acc") {
    return [...outfit.filter((item) => item.category !== piece.category), piece];
  }
  const accessories = outfit.filter((item) => item.category === "acc");
  const dropped = accessories.length >= MAX_ACCESSORIES ? accessories[0] : undefined;
  return [...outfit.filter((item) => item !== dropped), piece];
}

/**
 * 무대에 그릴 순서(아래부터). 「옷 조정」 으로 정한 순서가 있는 옷을 먼저 그 순서로 세우고,
 * 순서가 없는 옷은 기본 겹침 순서로 자기보다 낮거나 같은 자리 옷 바로 위에 끼운다. 같은 자리는 넣은 순서를 지킨다.
 */
export function layered(outfit: Outfit): OutfitPiece[] {
  const result = outfit
    .filter((piece) => piece.layer !== undefined)
    .sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0));
  const loose = outfit
    .filter((piece) => piece.layer === undefined)
    .sort((a, b) => LAYER[a.slot] - LAYER[b.slot]);
  for (const piece of loose) {
    let at = 0;
    result.forEach((other, index) => {
      if (LAYER[other.slot] <= LAYER[piece.slot]) at = index + 1;
    });
    result.splice(at, 0, piece);
  }
  return result;
}

/** 두 코디가 같은 옷으로 이뤄졌는지(순서는 보지 않는다). */
export function sameOutfit(a: Outfit, b: Outfit): boolean {
  if (a.length !== b.length) return false;
  return a.every((piece) => isWorn(b, piece.ref));
}

/** a 에만 있는 벌 수와 b 에만 있는 벌 수 */
export function outfitDiff(a: Outfit, b: Outfit): { removed: number; added: number } {
  return {
    removed: a.filter((piece) => !isWorn(b, piece.ref)).length,
    added: b.filter((piece) => !isWorn(a, piece.ref)).length,
  };
}
