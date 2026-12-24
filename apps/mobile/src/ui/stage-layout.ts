import type { OutfitCategory, OutfitSlot, WearStyle } from "@nuno/outfit";
import {
  anchorOf,
  fitLegs,
  placeGarment,
  placeOnBody,
  referenceBox,
  type AlphaGrid,
  type BodySpot,
  type GarmentAnchor,
  type LegFit,
  type LegOutline,
  type Placement,
  type PosePoints,
  type Rect,
} from "@nuno/wardrobe";

// 코디 무대에서 옷 그림을 놓을 자리(트윈 사진 대비 0~1 비율).
// 옷장 옷은 「트윈에 맞춰 보세요」 와 같은 기준 상자와 placement 로 놓는다.
// 견본 옷은 와이어프레임 무대 자리 값(spot)을 그 트윈 몸 점에 맞춰 옮겨 놓는다.
// 액세서리는 두르는 자리마다 상자를 따로 잡는다. 머리, 목, 손 상자는 견본 모자, 목도리, 가방이 놓이는 몸 자리에 맞췄다.
// 눈(아이웨어) 상자는 「옷 조정」 의 착용 방식에 따라 두 눈이나 이마 위 머리에 잡는다.

/** 트윈 몸 점 자료(assets/twins/<키>/landmarks.json) */
export interface Landmarks {
  image: { width: number; height: number };
  pose: PosePoints;
}

const at = (pose: PosePoints, index: number) => ({
  x: pose[index]?.[0] ?? 0.5,
  y: pose[index]?.[1] ?? 0.5,
});

const centered = (cx: number, top: number, width: number, height: number): Rect => ({
  x: cx - width / 2,
  y: top,
  width,
  height,
});

/**
 * 머리 상자. 인형 트윈은 몸보다 머리가 커서 두 귀 사이 폭으로 크기를 잡는다.
 * 아래 끝은 견본 베레모 상자 아래 끝 줄(코에서 귀 사이 폭 0.42배 위)이라 눈을 덮지 않는다.
 * 높이는 그 줄에서 정수리 언저리까지다. 더 높으면 키 큰 모자 그림이 사진 위로 잘린다.
 */
function headBox(pose: PosePoints): Rect {
  const nose = at(pose, 0);
  const ear = Math.abs(at(pose, 7).x - at(pose, 8).x);
  const bottom = nose.y - ear * 0.42;
  const height = ear * 1.2;
  return centered(nose.x, bottom - height, ear * 2.2, height);
}

/**
 * 아이웨어 상자. 인형 트윈은 머리가 커서 두 귀 사이 폭으로 크기를 잡는다.
 * 「눈에 쓰기」 는 두 눈(몸 점 2, 5) 가운데에 얼굴 폭만큼 둔다.
 * 「머리 위에 올려 쓰기」 는 이마 위 머리에 둔다. 이마 위 끝은 여섯 트윈 모두 두 눈보다 귀 사이 폭 0.3~0.4배 위다.
 * 머리 위는 머리를 감싸 뒤로 넘어가서 조금 좁게 둔다.
 */
function eyewearBox(pose: PosePoints, wear: WearStyle | undefined): Rect {
  const ear = Math.abs(at(pose, 7).x - at(pose, 8).x);
  const cx = (at(pose, 2).x + at(pose, 5).x) / 2;
  const eyeY = (at(pose, 2).y + at(pose, 5).y) / 2;
  const onHead = wear === "on_head";
  const cy = onHead ? eyeY - ear * 0.56 : eyeY;
  const width = ear * (onHead ? 1.1 : 1.2);
  const height = ear * 0.6;
  return centered(cx, cy - height / 2, width, height);
}

function accessoryBox(
  slot: OutfitSlot,
  pose: PosePoints,
  pair: boolean,
  wear: WearStyle | undefined,
): Rect {
  const ls = at(pose, 11);
  const rs = at(pose, 12);
  const lw = at(pose, 15);
  const rw = at(pose, 16);
  const lh = at(pose, 23);
  const rh = at(pose, 24);
  const la = at(pose, 27);
  const ra = at(pose, 28);
  const shoulderWidth = Math.abs(ls.x - rs.x);
  const shoulderY = (ls.y + rs.y) / 2;
  const hipY = (lh.y + rh.y) / 2;
  const ankleY = (la.y + ra.y) / 2;
  switch (slot) {
    case "eyes":
      return eyewearBox(pose, wear);
    case "legwear":
      return centered((lh.x + rh.x) / 2, hipY - 0.02, shoulderWidth * 1.2, ankleY - hipY + 0.06);
    case "neck": {
      // 턱 선은 입 높이에서 코와 입 높이 차만큼 아래다. 목도리는 턱 아래에서 어깨를 덮는다.
      const noseY = at(pose, 0).y;
      const mouthY = (at(pose, 9).y + at(pose, 10).y) / 2;
      const chinY = mouthY + (mouthY - noseY);
      const bottom = (shoulderY + hipY) / 2;
      return centered((ls.x + rs.x) / 2, chinY, shoulderWidth * 1.3, bottom - chinY);
    }
    case "hands": {
      // 견본 장갑 한 켤레 그림은 두 손을 덮는다.
      if (pair) {
        return centered(
          (lw.x + rw.x) / 2,
          Math.min(lw.y, rw.y) - 0.04,
          Math.abs(lw.x - rw.x) * 1.25,
          0.1,
        );
      }
      // 한 손에 드는 것은 견본 가방(사진 오른쪽 손 바깥)과 같은 폭으로 사진 왼쪽 손목 바깥에 둔다.
      const wrist = lw.x < rw.x ? lw : rw;
      return centered(wrist.x - shoulderWidth * 0.27, wrist.y - 0.03, shoulderWidth * 0.8, 0.14);
    }
    default:
      return headBox(pose);
  }
}

/**
 * 기준 상자. 옷장 종류와 코디 종류는 같은 글자다. pair 는 견본 장갑처럼 두 손을 덮는 그림이다.
 * wear 는 코디 옷 줄의 착용 방식이다. 지금은 아이웨어 상자만 착용 방식에 따라 달라진다.
 */
export function slotBox(
  category: OutfitCategory,
  slot: OutfitSlot,
  pose: PosePoints,
  pair = false,
  wear?: WearStyle,
): Rect {
  if (category === "acc") return accessoryBox(slot, pose, pair, wear);
  return referenceBox(category, pose);
}

/** 그림을 상자의 어느 쪽에 붙이나. 모자는 이마 선에 아래 끝을, 목도리와 손에 든 것은 위 끝을 붙인다 */
function anchorFor(category: OutfitCategory, slot: OutfitSlot): GarmentAnchor {
  if (category !== "acc") return anchorOf(category);
  if (slot === "head") return "bottom";
  return slot === "neck" || slot === "hands" ? "top" : "center";
}

/** 무대에 놓을 옷의 자리 재료. 무대 카탈로그 옷(CatalogItem)이 이 꼴을 갖는다 */
export interface GarmentFit {
  placement: Placement;
  spot?: BodySpot;
  /** 설치 파일 견본 옷. 견본 손 액세서리는 장갑 한 켤레 그림이라 두 손 상자를 쓴다 */
  sample?: boolean;
}

/**
 * 옷 그림을 그릴 상자. 그림은 이 상자에 꼭 맞게 그린다.
 * imageAspect 는 옷 그림의 가로 / 세로 픽셀 비율이다. 그림을 읽기 전(null)에는 기준 상자 비율로 잡는다.
 * wear 는 그 옷 줄의 착용 방식이다(없으면 처음 값).
 * 꾸민 트윈은 꾸미지 않은 사진 몸 점으로 이 자리를 잡은 뒤 `warpBox` 로 체형 변형을 건다.
 * 옮긴 몸 점으로 상자를 잡으면 상자 폭이 어깨 폭만 따라가서, 어깨를 줄이거나 골반을 넓힌 체형에서 옷 밖으로 몸이 비친다.
 */
export function garmentFrame(
  category: OutfitCategory,
  slot: OutfitSlot,
  landmarks: Landmarks,
  fit: GarmentFit,
  imageAspect: number | null,
  wear?: WearStyle,
): Rect {
  const photoAspect = landmarks.image.width / landmarks.image.height;
  const box = slotBox(category, slot, landmarks.pose, fit.sample === true, wear);
  const aspect = imageAspect ? imageAspect / photoAspect : box.width / box.height;
  if (fit.spot) {
    return placeOnBody(fit.spot, landmarks.pose, aspect, category === "shoes" ? "bottom" : "top");
  }
  return placeGarment(box, fit.placement, aspect, anchorFor(category, slot));
}

/** 두 다리를 트윈 다리에 맞춰 볼 옷: 하의와 다리 액세서리 */
export function legFitCandidate(category: OutfitCategory, slot: OutfitSlot): boolean {
  return category === "bottom" || slot === "legwear";
}

/**
 * 다리 맞춤. 재료는 garmentFrame 과 같고, landmarks 는 꾸미지 않은 사진 몸 점이다.
 * 사용자가 옆으로 옮긴 거리(placement.x)는 빼고 잰다. 그래야 옮긴 만큼 그림 전체가 따라 움직인다.
 * 꾸민 트윈도 이 값을 그대로 쓰고 체형 변형은 상자에만 건다. 옮기는 거리는 상자 폭 비율이라 상자와 같이 늘어난다.
 * 다리 폭을 늘리는 거리는 사용자가 정한 크기(placement.scale)를 빼고 잰다. 그래야 옷을 줄이면 다리 폭도 같이 준다.
 */
export function garmentLegs(
  category: OutfitCategory,
  slot: OutfitSlot,
  landmarks: Landmarks,
  fit: GarmentFit,
  imageAspect: number | null,
  alpha: AlphaGrid | null | undefined,
  outline: LegOutline,
): LegFit | null {
  if (!alpha || !legFitCandidate(category, slot)) return null;
  const legsAt = (placement: Placement, legOutline: LegOutline | null) =>
    fitLegs(
      garmentFrame(category, slot, landmarks, { ...fit, placement }, imageAspect),
      alpha,
      landmarks.pose,
      legOutline,
    );
  const placement = { ...fit.placement, x: 0 };
  if (placement.scale === 1) return legsAt(placement, outline);
  const legs = legsAt(placement, null);
  return legs && { ...legs, widen: legsAt({ ...placement, scale: 1 }, outline)?.widen };
}
