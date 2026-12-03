import { describe, expect, it } from "vitest";
import { suggestionPool, type PoolCandidate } from "./suggest";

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
const wantedSkirt = garment("wanted-skirt", "bottom", false);
const samplePadding = sample("padding", "outer");
const sampleNecklace = sample("necklace", "acc");

describe("「코디 추천」 범위별 후보 고르기", () => {
  it("「내 옷으로만 추천」 은 내 옷만 후보로 쓰고 담은 옷, 기본 제공 옷, 액세서리는 뺀다", () => {
    expect(
      suggestionPool([myCoat, myRing, wantedSkirt, samplePadding, sampleNecklace], "mine"),
    ).toEqual([myCoat]);
  });

  it("「내 옷으로만 추천」 은 내 옷이 액세서리뿐이거나 없으면 후보가 비어 있다", () => {
    expect(suggestionPool([myRing, wantedSkirt, samplePadding], "mine")).toEqual([]);
    expect(suggestionPool([wantedSkirt, samplePadding], "mine")).toEqual([]);
  });

  it("「전체 옷장 추천」 은 내 옷, 담은 옷, 기본 제공 옷을 모두 쓰고 액세서리만 뺀다", () => {
    expect(
      suggestionPool([myCoat, myRing, wantedSkirt, samplePadding, sampleNecklace], "all"),
    ).toEqual([myCoat, wantedSkirt, samplePadding]);
  });

  it("후보가 하나도 없으면 어느 범위든 빈 목록이다", () => {
    expect(suggestionPool([], "mine")).toEqual([]);
    expect(suggestionPool([], "all")).toEqual([]);
  });
});
