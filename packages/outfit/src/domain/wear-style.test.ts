import { describe, expect, it } from "vitest";
import { resetPiece, sameArrangement } from "./adjust";
import { layered, slotLayer, type OutfitPiece } from "./outfit";
import { chooseWearStyle, readWearStyle, shownWearStyle, wearStylesFor } from "./wear-style";

// 기대값: plan_UX12 K4, K5, K10 과 설계 결정 1, 3, 5, 8.
const bag: OutfitPiece = { ref: { kind: "sample", key: "w63" }, category: "bag", slot: "bag" };
const glasses: OutfitPiece = { ref: { kind: "garment", id: "g9" }, category: "acc", slot: "eyes" };
const beret: OutfitPiece = { ref: { kind: "sample", key: "w46" }, category: "acc", slot: "head" };
const coat: OutfitPiece = { ref: { kind: "sample", key: "w47" }, category: "outer", slot: "outer" };

describe("착용 방식 칩", () => {
  it("가방은 칩 다섯, 아이웨어는 칩 둘이고 다른 자리는 칩이 없다", () => {
    expect(wearStylesFor("bag").map((style) => style.label)).toEqual([
      "크로스로 메기",
      "한쪽 어깨에 메기",
      "백팩으로 메기",
      "한 손에 들기",
      "두 손으로 들기",
    ]);
    expect(wearStylesFor("eyes").map((style) => style.label)).toEqual([
      "눈에 쓰기",
      "머리 위에 올려 쓰기",
    ]);
    expect(wearStylesFor("outer")).toEqual([]);
    expect(wearStylesFor("head")).toEqual([]);
  });

  it("가방은 처음에 눌린 칩이 없고, 같은 칩을 다시 누르면 풀린다", () => {
    expect(shownWearStyle(bag)).toBeNull();
    const crossed = chooseWearStyle([bag], bag.ref, "cross");
    expect(crossed[0]?.wear).toBe("cross");
    expect(chooseWearStyle(crossed, bag.ref, "shoulder")[0]?.wear).toBe("shoulder");
    const off = chooseWearStyle(crossed, bag.ref, "cross");
    expect(off[0]).toEqual(bag);
    expect(shownWearStyle(off[0] ?? bag)).toBeNull();
  });

  it("아이웨어는 처음에 「눈에 쓰기」 가 눌려 있고 저장 값은 비어 있다. 눌린 칩을 다시 눌러도 그대로다", () => {
    expect(shownWearStyle(glasses)).toBe("on_eyes");
    expect(chooseWearStyle([glasses], glasses.ref, "on_eyes")).toEqual([glasses]);
    const up = chooseWearStyle([glasses], glasses.ref, "on_head");
    expect(up[0]?.wear).toBe("on_head");
    expect(chooseWearStyle(up, glasses.ref, "on_head")).toEqual(up);
    expect(chooseWearStyle(up, glasses.ref, "on_eyes")).toEqual([glasses]);
  });

  it("아이웨어 방식을 바꾸면 옮긴 거리만 0 이 되고 크기, 각도, 좌우는 그대로다", () => {
    const moved: OutfitPiece = {
      ...glasses,
      adjust: { offsetX: 0.03, offsetY: -0.02, scale: 1.2, rotation: 10, flipped: true },
    };
    expect(chooseWearStyle([moved], glasses.ref, "on_head")[0]).toEqual({
      ...glasses,
      wear: "on_head",
      adjust: { offsetX: 0, offsetY: 0, scale: 1.2, rotation: 10, flipped: true },
    });
    // 옮기기만 했으면 조정 값이 처음 모습이 되어 사라진다.
    const shifted: OutfitPiece = {
      ...glasses,
      adjust: { offsetX: 0.03, offsetY: -0.02, scale: 1, rotation: 0, flipped: false },
    };
    expect(chooseWearStyle([shifted], glasses.ref, "on_head")[0]).toEqual({
      ...glasses,
      wear: "on_head",
    });
  });

  it("가방 방식을 바꿔도 무대 자리는 그대로라 조정 값을 두고, 자리에 맞지 않는 방식은 무시한다", () => {
    const moved: OutfitPiece = {
      ...bag,
      adjust: { offsetX: 0.03, offsetY: 0, scale: 1, rotation: 0, flipped: false },
    };
    expect(chooseWearStyle([moved], bag.ref, "one_hand")[0]?.adjust).toEqual(moved.adjust);
    expect(chooseWearStyle([bag], bag.ref, "on_head")).toEqual([bag]);
    expect(chooseWearStyle([glasses], glasses.ref, "cross")).toEqual([glasses]);
    expect(chooseWearStyle([coat], coat.ref, "cross")).toEqual([coat]);
  });

  it("「초기화」 는 착용 방식을 지우고, 착용 방식만 달라도 다른 코디다", () => {
    const outfit = chooseWearStyle(chooseWearStyle([bag, glasses], bag.ref, "one_hand"), glasses.ref, "on_head");
    expect(sameArrangement(outfit, [bag, glasses])).toBe(false);
    const reset = resetPiece(resetPiece(outfit, bag.ref), glasses.ref);
    expect(reset).toEqual([bag, glasses]);
    expect(sameArrangement(reset, [bag, glasses])).toBe(true);
  });
});

describe("착용 방식 읽기", () => {
  it("그 자리의 칩 값만 받고, 아이웨어 처음 값과 모르는 값은 비운다", () => {
    expect(readWearStyle("bag", "cross")).toBe("cross");
    expect(readWearStyle("bag", "two_hands")).toBe("two_hands");
    expect(readWearStyle("eyes", "on_head")).toBe("on_head");
    expect(readWearStyle("eyes", "on_eyes")).toBeUndefined();
    expect(readWearStyle("bag", "on_head")).toBeUndefined();
    expect(readWearStyle("eyes", "cross")).toBeUndefined();
    expect(readWearStyle("top", "cross")).toBeUndefined();
    expect(readWearStyle("bag", "sideways")).toBeUndefined();
    expect(readWearStyle("bag", null)).toBeUndefined();
  });
});

describe("눈 자리 겹침", () => {
  it("눈 자리는 기본 겹침에서 머리 자리보다 바깥이다", () => {
    expect(slotLayer("eyes")).toBeGreaterThan(slotLayer("head"));
    expect(layered([glasses, beret, coat]).map((piece) => piece.slot)).toEqual([
      "outer",
      "head",
      "eyes",
    ]);
  });
});
