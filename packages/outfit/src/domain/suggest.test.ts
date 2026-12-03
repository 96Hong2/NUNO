import { describe, expect, it } from "vitest";
import { slotOf, type Outfit } from "./outfit";
import { suggestInScope, suggestionPool, type PoolCandidate } from "./suggest";

const garment = (
  id: string,
  category: PoolCandidate["category"],
  owned: boolean,
): PoolCandidate => ({
  ref: { kind: "garment", id },
  category,
  owned,
});
const sample = (key: string, category: PoolCandidate["category"]): PoolCandidate => ({
  ref: { kind: "sample", key },
  category,
  owned: false,
});

const myCoat = garment("my-coat", "outer", true);
const myRing = garment("my-ring", "acc", true);
const samplePadding = sample("padding", "outer");
const sampleNecklace = sample("necklace", "acc");

describe("「코디 추천」 범위별 후보 고르기", () => {
  it("「내 옷으로만 추천」 은 내 옷만 후보로 쓰고 기본 제공 옷과 액세서리는 뺀다", () => {
    expect(suggestionPool([myCoat, myRing, samplePadding, sampleNecklace], "mine")).toEqual([
      myCoat,
    ]);
  });

  it("「내 옷으로만 추천」 은 내 옷이 액세서리뿐이거나 없으면 후보가 비어 있다", () => {
    expect(suggestionPool([myRing, samplePadding], "mine")).toEqual([]);
    expect(suggestionPool([samplePadding], "mine")).toEqual([]);
  });

  it("「전체 옷장 추천」 은 내 옷과 기본 제공 옷을 모두 쓰고 액세서리만 뺀다", () => {
    expect(suggestionPool([myCoat, myRing, samplePadding, sampleNecklace], "all")).toEqual([
      myCoat,
      samplePadding,
    ]);
  });

  it("후보가 하나도 없으면 어느 범위든 빈 목록이다", () => {
    expect(suggestionPool([], "mine")).toEqual([]);
    expect(suggestionPool([], "all")).toEqual([]);
  });
});

const myShirt = garment("my-shirt", "top", true);
const wearing = (...items: PoolCandidate[]): Outfit =>
  items.map((item) => ({ ref: item.ref, category: item.category, slot: slotOf(item.category) }));

describe("「코디 추천」 결과 가르기", () => {
  it("범위 안에 고를 옷이 있고 입지 않은 옷이 있으면 그 옷을 추천한다", () => {
    expect(suggestInScope([myCoat, myShirt, samplePadding], "mine", wearing(myCoat), 0)).toEqual({
      kind: "picks",
      picks: [myShirt],
    });
  });

  it("「내 옷으로만 추천」 에서 내 옷이 액세서리뿐이면 고를 옷이 아예 없다", () => {
    expect(suggestInScope([myRing, samplePadding], "mine", [], 0)).toEqual({
      kind: "noCandidates",
    });
  });

  it("「내 옷으로만 추천」 에서 내 옷을 모두 입고 있으면 더 고를 옷이 없다", () => {
    expect(
      suggestInScope([myCoat, myShirt, samplePadding], "mine", wearing(myCoat, myShirt), 3),
    ).toEqual({ kind: "allWorn" });
  });

  it("「전체 옷장 추천」 은 내 옷을 모두 입어도 기본 제공 옷을 추천한다", () => {
    expect(
      suggestInScope([myCoat, myShirt, samplePadding], "all", wearing(myCoat, myShirt), 0),
    ).toEqual({ kind: "picks", picks: [samplePadding] });
  });
});
