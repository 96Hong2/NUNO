import { describe, expect, it } from "vitest";
import { searchLooks } from "./look-search";

describe("searchLooks", () => {
  const looks = [
    { id: "first", title: "첫 코디", items: [{ name: "아이보리 케이프 벨티드 코트" }] },
    { id: "padding", title: "겨울 주말 룩", items: [{ name: "라벤더 후드 숏패딩" }] },
    { id: "eng", title: "Daily Look", items: [] },
  ];
  const ids = (query: string) => searchLooks(looks, query).map((item) => item.id);

  it("제목이나 입은 옷 이름에 검색어가 들어 있으면 찾는다", () => {
    expect(ids("첫 코디")).toEqual(["first"]);
    expect(ids("숏패딩")).toEqual(["padding"]);
    expect(ids("케이프벨티드")).toEqual(["first"]);
  });

  it("공백과 대소문자를 무시하고, 맞는 룩이 없거나 검색어가 비면 빈 목록이다", () => {
    expect(ids("dailylook")).toEqual(["eng"]);
    expect(ids("없는검색어zz")).toEqual([]);
    expect(ids("  ")).toEqual([]);
  });
});
