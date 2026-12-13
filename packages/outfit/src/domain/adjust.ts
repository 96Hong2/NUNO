import {
  layered,
  sameOutfit,
  sameRef,
  type GarmentRef,
  type Outfit,
  type OutfitPiece,
  type PieceAdjust,
} from "./outfit";

/** 「크기」 막대 범위(배율) */
export const ADJUST_SCALE = { min: 0.5, max: 2 } as const;
/** 「각도」 막대 범위(도) */
export const ADJUST_ROTATION = { min: -180, max: 180 } as const;
/** 옷 상자 가운데가 트윈 그림 밖으로 나가지 않게 막는 이동 범위(비율) */
export const ADJUST_OFFSET = { min: -0.5, max: 0.5 } as const;

export const NO_ADJUST: PieceAdjust = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  rotation: 0,
  flipped: false,
};

const clamp = (value: number, range: { min: number; max: number }) =>
  Math.min(range.max, Math.max(range.min, value));

/** 처음 모습과 같은지 */
export function isNoAdjust(adjust: PieceAdjust | undefined): boolean {
  return (
    !adjust ||
    (adjust.offsetX === 0 &&
      adjust.offsetY === 0 &&
      adjust.scale === 1 &&
      adjust.rotation === 0 &&
      !adjust.flipped)
  );
}

/** 막대와 끌기 값을 범위 안으로 자른다. 각도는 -180~180 으로 접는다 */
export function normalizeAdjust(adjust: PieceAdjust): PieceAdjust {
  // 막대 양 끝(-180, 180)은 그대로 두고 그 밖의 각도만 한 바퀴씩 접는다.
  let turned = adjust.rotation % 360;
  if (turned > 180) turned -= 360;
  if (turned < -180) turned += 360;
  return {
    offsetX: clamp(adjust.offsetX, ADJUST_OFFSET),
    offsetY: clamp(adjust.offsetY, ADJUST_OFFSET),
    scale: clamp(adjust.scale, ADJUST_SCALE),
    rotation: turned,
    flipped: adjust.flipped,
  };
}

/** 고른 옷의 조정 값을 바꾼 코디. 처음 모습이 되면 값을 지운다 */
export function adjustPiece(outfit: Outfit, ref: GarmentRef, adjust: PieceAdjust): Outfit {
  const next = normalizeAdjust(adjust);
  return outfit.map((piece) => {
    if (!sameRef(piece.ref, ref)) return piece;
    const rest: OutfitPiece = { ...piece };
    delete rest.adjust;
    return isNoAdjust(next) ? rest : { ...rest, adjust: next };
  });
}

export type LayerMove = "front" | "forward" | "backward" | "back";

/** 무대에 그리는 옷인지. 무대가 그리지 않는 옷은 겹침 순서를 셀 때 뺀다 */
export type DrawnOnStage = (piece: OutfitPiece) => boolean;
const everyPiece: DrawnOnStage = () => true;

const withoutLayers = (outfit: Outfit): Outfit =>
  outfit.map((piece) => {
    if (piece.layer === undefined) return piece;
    const rest: OutfitPiece = { ...piece };
    delete rest.layer;
    return rest;
  });

/**
 * 그리는 옷의 겹침 순서가 기본 겹침 순서와 같으면 모든 옷의 순서 값을 지운다.
 * 순서를 되돌렸거나 「초기화」 한 코디가 다시 추천 코디 착장 사진으로 보이게 한다.
 */
export function normalizeLayers(outfit: Outfit, drawn: DrawnOnStage = everyPiece): Outfit {
  if (!outfit.some((piece) => piece.layer !== undefined)) return outfit;
  const plain = withoutLayers(outfit);
  const now = layered(outfit).filter(drawn);
  const base = layered(plain).filter(drawn);
  const same =
    now.length === base.length && now.every((piece, i) => sameRef(piece.ref, base[i]!.ref));
  return same ? plain : outfit;
}

/**
 * 「맨 앞으로」, 「앞으로」, 「뒤로」, 「맨 뒤로」. 무대에 그리는 옷의 겹침 순서에서 고른 옷을 옮기고,
 * 그리는 옷마다 새 순서(0 이 맨 아래)를 적는다. 그리지 않는 옷은 순서 값을 갖지 않는다.
 * 더 갈 수 없으면 코디를 그대로 돌려준다. 결과가 기본 순서와 같으면 순서 값을 모두 지운다.
 */
export function moveLayer(
  outfit: Outfit,
  ref: GarmentRef,
  move: LayerMove,
  drawn: DrawnOnStage = everyPiece,
): Outfit {
  const order = layered(outfit).filter(drawn);
  const from = order.findIndex((piece) => sameRef(piece.ref, ref));
  if (from < 0) return outfit;
  const last = order.length - 1;
  const to =
    move === "front" ? last : move === "back" ? 0 : move === "forward" ? from + 1 : from - 1;
  if (to < 0 || to > last || to === from) return outfit;
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved as OutfitPiece);
  const rank = new Map(order.map((piece, index) => [piece, index]));
  const next = outfit.map((piece) => {
    const layer = rank.get(piece);
    if (layer !== undefined) return { ...piece, layer };
    const rest: OutfitPiece = { ...piece };
    delete rest.layer;
    return rest;
  });
  return normalizeLayers(next, drawn);
}

/** 고른 옷이 무대에 그리는 옷 가운데 맨 앞(위)인지, 맨 뒤(아래)인지. 버튼을 흐리게 할 때 쓴다 */
export function layerEnds(
  outfit: Outfit,
  ref: GarmentRef,
  drawn: DrawnOnStage = everyPiece,
): { front: boolean; back: boolean } {
  const order = layered(outfit).filter(drawn);
  const index = order.findIndex((piece) => sameRef(piece.ref, ref));
  return { front: index === order.length - 1, back: index === 0 };
}

/** 「초기화」: 고른 옷을 처음 자리, 크기, 각도, 착용 방식과 기본 겹침 자리로 되돌린다 */
export function resetPiece(
  outfit: Outfit,
  ref: GarmentRef,
  drawn: DrawnOnStage = everyPiece,
): Outfit {
  const next = outfit.map((piece) => {
    if (!sameRef(piece.ref, ref)) return piece;
    const rest: OutfitPiece = { ...piece };
    delete rest.adjust;
    delete rest.layer;
    delete rest.wear;
    return rest;
  });
  return normalizeLayers(next, drawn);
}

/** 조정 값이나 겹침 순서가 하나라도 있는지. 있으면 착장 사진 대신 옷 그림을 겹친다 */
export function hasArrangement(outfit: Outfit): boolean {
  return outfit.some((piece) => piece.adjust !== undefined || piece.layer !== undefined);
}

/** 같은 옷에 같은 조정 값, 겹침 순서, 착용 방식인지(옷 순서는 보지 않는다) */
export function sameArrangement(a: Outfit, b: Outfit): boolean {
  if (!sameOutfit(a, b)) return false;
  return a.every((piece) => {
    const other = b.find((item) => sameRef(item.ref, piece.ref));
    return (
      other !== undefined &&
      other.layer === piece.layer &&
      other.wear === piece.wear &&
      sameAdjust(other.adjust, piece.adjust)
    );
  });
}

function sameAdjust(a: PieceAdjust | undefined, b: PieceAdjust | undefined): boolean {
  if (isNoAdjust(a) && isNoAdjust(b)) return true;
  if (!a || !b) return false;
  return (
    a.offsetX === b.offsetX &&
    a.offsetY === b.offsetY &&
    a.scale === b.scale &&
    a.rotation === b.rotation &&
    a.flipped === b.flipped
  );
}
