import { describe, expect, it } from "vitest";
import {
  adjustPiece,
  hasArrangement,
  layerEnds,
  moveLayer,
  NO_ADJUST,
  resetPiece,
  sameArrangement,
} from "./adjust";
import {
  layered,
  sameRef,
  slotOf,
  type OutfitCategory,
  type OutfitPiece,
  type OutfitSlot,
} from "./outfit";
import { recordRecent } from "./recent";

// 기대값은 plan_UX3 Y9~Y11 과 설계 결정(조정 값은 옷 줄마다, 빈 값이면 처음 모습,
// layered 는 저장한 순서 먼저 없으면 기본 겹침 순서)에서 가져온다.
const piece = (id: string, category: OutfitCategory, slot?: OutfitSlot): OutfitPiece => ({
  ref: { kind: "garment", id },
  category,
  slot: slotOf(category, slot),
});
const ids = (outfit: readonly OutfitPiece[]) =>
  outfit.map((p) => (p.ref.kind === "garment" ? p.ref.id : p.ref.key));

const coat = piece("coat", "outer");
const tights = piece("tights", "acc", "legwear");
const boots = piece("boots", "shoes");
const gloves = piece("gloves", "acc", "hands");
const outfit = [coat, tights, boots, gloves];

describe("겹침 순서", () => {
  it("저장한 순서가 없으면 기본 겹침 순서(다리, 신발, 아우터, 손)로 그린다", () => {
    expect(ids(layered(outfit))).toEqual(["tights", "boots", "coat", "gloves"]);
  });

  it("「맨 앞으로」, 「앞으로」, 「뒤로」, 「맨 뒤로」 는 고른 옷만 옮기고 모든 옷에 순서를 적는다", () => {
    const back = moveLayer(outfit, coat.ref, "back");
    expect(ids(layered(back))).toEqual(["coat", "tights", "boots", "gloves"]);
    expect(back.every((item) => item.layer !== undefined)).toBe(true);
    // 넣은 순서(코디 배열)는 바뀌지 않는다.
    expect(ids(back)).toEqual(ids(outfit));
    expect(ids(layered(moveLayer(back, coat.ref, "forward")))).toEqual([
      "tights",
      "coat",
      "boots",
      "gloves",
    ]);
    expect(ids(layered(moveLayer(outfit, tights.ref, "front")))).toEqual([
      "boots",
      "coat",
      "gloves",
      "tights",
    ]);
    expect(ids(layered(moveLayer(outfit, gloves.ref, "backward")))).toEqual([
      "tights",
      "boots",
      "gloves",
      "coat",
    ]);
  });

  it("더 갈 수 없으면 코디를 그대로 두고, 맨 앞과 맨 뒤를 알려 준다", () => {
    expect(moveLayer(outfit, gloves.ref, "front")).toBe(outfit);
    expect(moveLayer(outfit, tights.ref, "backward")).toBe(outfit);
    expect(layerEnds(outfit, gloves.ref)).toEqual({ front: true, back: false });
    expect(layerEnds(outfit, tights.ref)).toEqual({ front: false, back: true });
  });

  it("순서를 바꿨다가 기본 순서로 되돌리면 순서 값을 모두 지운다", () => {
    const back = moveLayer(outfit, coat.ref, "back");
    const forward = moveLayer(moveLayer(back, coat.ref, "forward"), coat.ref, "forward");
    expect(ids(layered(forward))).toEqual(["tights", "boots", "coat", "gloves"]);
    expect(forward.some((item) => item.layer !== undefined)).toBe(false);
    expect(hasArrangement(forward)).toBe(false);
  });

  it("무대에 그리지 않는 옷은 겹침 순서를 셀 때 빼고 순서 값도 갖지 않는다", () => {
    const ring = piece("ring", "acc", "hands");
    const withRing = [...outfit, ring];
    const drawn = (item: OutfitPiece) => !sameRef(item.ref, ring.ref);
    // 그리지 않는 반지를 빼면 장갑이 맨 앞이다.
    expect(layerEnds(withRing, gloves.ref, drawn)).toEqual({ front: true, back: false });
    expect(moveLayer(withRing, gloves.ref, "front", drawn)).toBe(withRing);
    const back = moveLayer(withRing, coat.ref, "back", drawn);
    expect(back.find((item) => sameRef(item.ref, ring.ref))?.layer).toBeUndefined();
    expect(ids(layered(back).filter(drawn))).toEqual(["coat", "tights", "boots", "gloves"]);
  });

  it("순서를 정한 코디에 새로 입힌 옷은 기본 겹침 자리에 끼운다", () => {
    const back = moveLayer([coat, boots], coat.ref, "back");
    const withTop = [...back, piece("knit", "top")];
    // 아우터를 맨 뒤로 보낸 뒤 상의(기본 순서상 신발 위, 아우터 아래)를 입히면 신발 바로 위다.
    expect(ids(layered(withTop))).toEqual(["coat", "boots", "knit"]);
  });
});

describe("조정 값", () => {
  it("처음 모습이 되면 값을 지우고, 범위를 넘으면 자른다", () => {
    const moved = adjustPiece(outfit, coat.ref, { ...NO_ADJUST, offsetX: 0.1, scale: 5 });
    expect(moved[0]?.adjust).toEqual({ ...NO_ADJUST, offsetX: 0.1, scale: 2 });
    expect(moved[1]).toBe(tights);
    const back = adjustPiece(moved, coat.ref, NO_ADJUST);
    expect(back[0]).toEqual(coat);
    expect(hasArrangement(back)).toBe(false);
  });

  it("각도는 막대 양 끝 -180, 180 을 그대로 두고 그 밖만 한 바퀴씩 접는다", () => {
    const at = (rotation: number) =>
      adjustPiece(outfit, coat.ref, { ...NO_ADJUST, rotation })[0]?.adjust?.rotation;
    expect(at(270)).toBe(-90);
    expect(at(-270)).toBe(90);
    expect(at(180)).toBe(180);
    expect(at(-180)).toBe(-180);
  });

  it("「초기화」 는 고른 옷의 자리, 크기, 각도, 반전, 순서를 지운다", () => {
    let next = adjustPiece(outfit, coat.ref, { ...NO_ADJUST, rotation: 15, flipped: true });
    next = moveLayer(next, coat.ref, "back");
    const reset = resetPiece(next, coat.ref);
    expect(reset[0]).toEqual(coat);
    // 다른 옷의 순서는 남아, 고른 옷만 기본 겹침 자리로 돌아간다.
    expect(ids(layered(reset))).toEqual(["tights", "boots", "coat", "gloves"]);
  });

  it("같은 옷이라도 조정 값이나 순서가 다르면 같은 모습이 아니다", () => {
    const moved = adjustPiece(outfit, coat.ref, { ...NO_ADJUST, offsetY: -0.05 });
    expect(sameArrangement(outfit, moved)).toBe(false);
    expect(sameArrangement(outfit, [...outfit].reverse())).toBe(true);
    expect(sameArrangement(outfit, moveLayer(outfit, coat.ref, "back"))).toBe(false);
    expect(hasArrangement(moved)).toBe(true);
  });

  it("최근 줄에 같은 조합이 있으면 그 카드를 맨 앞으로 옮기며 지금 조정 값을 함께 담는다", () => {
    const recents = [
      { id: "r1", twinKey: "moa", outfit: [boots, tights] },
      { id: "r2", twinKey: "moa", outfit },
    ];
    const moved = adjustPiece(outfit, coat.ref, { ...NO_ADJUST, scale: 1.2 });
    const next = recordRecent(recents, "moa", moved, "new");
    expect(next[0]?.id).toBe("r2");
    expect(next[0]?.outfit[0]?.adjust?.scale).toBe(1.2);
  });
});
