import { describe, expect, it } from "vitest";
import { searchOutfits } from "./outfit-search";

describe("searchOutfits", () => {
  const outfits = [
    { id: "saved", name: "11월 25일 코디" },
    { id: "reco", name: "라벤더 숏패딩과 니트 미니" },
    { id: "eng", name: "Weekend LOOK" },
  ];
  const ids = (query: string) => searchOutfits(outfits, query).map((item) => item.id);

  it("이름에 검색어가 들어 있으면 찾고, 공백 위치와 대소문자를 무시한다", () => {
    expect(ids("숏패딩")).toEqual(["reco"]);
    expect(ids("숏 패딩과니트")).toEqual(["reco"]);
    expect(ids("weekend look")).toEqual(["eng"]);
    expect(ids("코디")).toEqual(["saved"]);
  });

  it("맞는 코디가 없거나 검색어가 비면 빈 목록이다", () => {
    expect(ids("없는검색어zz")).toEqual([]);
    expect(ids("")).toEqual([]);
  });
});
