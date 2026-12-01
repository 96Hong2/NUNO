import { describe, expect, it } from "vitest";
import { suggestionPool, type SuggestCandidate } from "./suggest";

const garment = (id: string, category: SuggestCandidate["category"]): SuggestCandidate => ({
  ref: { kind: "garment", id },
  category,
});

const myCoat = garment("my-coat", "outer");
const myRing = garment("my-ring", "acc");
const samplePadding = garment("sample-padding", "outer");
const sampleSkirt = garment("sample-skirt", "bottom");
const sampleNecklace = garment("sample-necklace", "acc");

describe("「내 옷으로 추천」 후보 고르기", () => {
  it("추천하는 종류의 내 옷이 한 벌이라도 있으면 내 옷만 후보로 쓰고 액세서리는 뺀다", () => {
    expect(suggestionPool([myCoat, myRing], [samplePadding, sampleSkirt])).toEqual({
      source: "closet",
      pool: [myCoat],
    });
  });

  it("내 옷이 0벌이면 기본 제공 옷을 후보로 쓴다", () => {
    expect(suggestionPool([], [samplePadding, sampleSkirt])).toEqual({
      source: "samples",
      pool: [samplePadding, sampleSkirt],
    });
  });

  it("내 옷이 액세서리뿐이면 기본 제공 옷을 후보로 쓰고 액세서리는 뺀다", () => {
    expect(suggestionPool([myRing], [samplePadding, sampleNecklace, sampleSkirt])).toEqual({
      source: "samples",
      pool: [samplePadding, sampleSkirt],
    });
  });

  it("내 옷과 기본 제공 옷이 모두 0벌이면 후보가 비어 있다", () => {
    expect(suggestionPool([], []).pool).toEqual([]);
  });
});
