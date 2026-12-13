import { isNoAdjust } from "./adjust";
import { sameRef, type GarmentRef, type Outfit, type OutfitPiece, type OutfitSlot } from "./outfit";

/**
 * 「옷 조정」 의 「착용 방식」 칩. 가방은 메거나 드는 방식이고, 아이웨어(눈 자리)는 쓰는 자리다.
 * 순서는 칩 순서다. 서버 지시문이 방식마다 정한 문장을 쓰고, 서버 표가 같은 값인지 시험이 견준다.
 */
export const WEAR_STYLES = [
  { key: "cross", label: "크로스로 메기", slot: "bag" },
  { key: "shoulder", label: "한쪽 어깨에 메기", slot: "bag" },
  { key: "backpack", label: "백팩으로 메기", slot: "bag" },
  { key: "one_hand", label: "한 손에 들기", slot: "bag" },
  { key: "two_hands", label: "두 손으로 들기", slot: "bag" },
  { key: "on_eyes", label: "눈에 쓰기", slot: "eyes" },
  { key: "on_head", label: "머리 위에 올려 쓰기", slot: "eyes" },
] as const satisfies readonly { key: string; label: string; slot: OutfitSlot }[];

export type WearStyle = (typeof WEAR_STYLES)[number]["key"];
export type WearStyleChip = (typeof WEAR_STYLES)[number];

/** 고르지 않았을 때의 방식. 아이웨어는 눈에 쓰고, 가방은 정하지 않는다 */
const DEFAULT_WEAR: Partial<Record<OutfitSlot, WearStyle>> = { eyes: "on_eyes" };

/** 그 자리에서 고를 수 있는 칩. 빈 목록이면 칩 줄을 두지 않는다 */
export function wearStylesFor(slot: OutfitSlot): readonly WearStyleChip[] {
  return WEAR_STYLES.filter((style) => style.slot === slot);
}

/** 눌려 보이는 칩. 고르지 않았으면 그 자리의 처음 값이고, 처음 값이 없으면 null 이다 */
export function shownWearStyle(piece: Pick<OutfitPiece, "slot" | "wear">): WearStyle | null {
  return piece.wear ?? DEFAULT_WEAR[piece.slot] ?? null;
}

/**
 * 기기 표, 입력 목록, 룩북 사본에서 읽은 착용 방식. 그 자리의 칩 값만 받고, 처음 값은 비운다.
 * 무대 옷을 다시 만드는 곳은 이 함수로만 읽는다. 「눈에 쓰기」 가 저장되면 같은 코디 판정이 갈린다.
 */
export function readWearStyle(slot: OutfitSlot, value: unknown): WearStyle | undefined {
  const style = WEAR_STYLES.find((item) => item.key === value);
  if (!style || style.slot !== slot || DEFAULT_WEAR[slot] === style.key) return undefined;
  return style.key;
}

/**
 * 「착용 방식」 칩을 눌렀을 때. 가방은 눌린 칩을 다시 누르면 풀리고, 아이웨어는 늘 하나가 눌려 있다.
 * 아이웨어는 방식마다 무대 자리가 달라 옮긴 거리만 지워 새 방식의 기본 자리로 보낸다. 크기, 각도, 좌우는 둔다.
 */
export function chooseWearStyle(outfit: Outfit, ref: GarmentRef, wear: WearStyle): Outfit {
  return outfit.map((piece) => {
    if (!sameRef(piece.ref, ref) || !wearStylesFor(piece.slot).some((s) => s.key === wear)) {
      return piece;
    }
    const shown = shownWearStyle(piece);
    const toggledOff = shown === wear && DEFAULT_WEAR[piece.slot] === undefined;
    const next = toggledOff ? undefined : readWearStyle(piece.slot, wear);
    const rest: OutfitPiece = { ...piece };
    delete rest.wear;
    if (next) rest.wear = next;
    if (piece.slot === "eyes" && shown !== wear && piece.adjust) {
      const adjust = { ...piece.adjust, offsetX: 0, offsetY: 0 };
      delete rest.adjust;
      if (!isNoAdjust(adjust)) rest.adjust = adjust;
    }
    return rest;
  });
}
