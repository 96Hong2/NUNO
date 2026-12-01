import { describe, expect, it } from "vitest";
import { searchGarments, similarGarments, type SimilarCandidate } from "./garment-search";

describe("searchGarments", () => {
  const garments = [
    { id: "a", name: "블랙 울 롱코트", brand: "모노웨일" },
    { id: "b", name: "라벤더 후드 숏패딩", brand: null },
    { id: "c", name: "Cream Knit", brand: "NUNO Lab" },
  ];
  const ids = (query: string) => searchGarments(garments, query).map((item) => item.id);

  it("이름에 검색어가 들어 있으면 찾고, 공백 위치가 달라도 찾는다", () => {
    expect(ids("롱코트")).toEqual(["a"]);
    expect(ids("울롱 코트")).toEqual(["a"]);
    expect(ids(" 숏 패딩 ")).toEqual(["b"]);
  });

  it("브랜드로도 찾고 대소문자를 무시한다", () => {
    expect(ids("모노웨일")).toEqual(["a"]);
    expect(ids("nuno lab")).toEqual(["c"]);
    expect(ids("KNIT")).toEqual(["c"]);
  });

  it("맞는 옷이 없거나 검색어가 비면 빈 목록이다", () => {
    expect(ids("없는검색어zz")).toEqual([]);
    expect(ids("   ")).toEqual([]);
  });
});

describe("similarGarments", () => {
  const closet = (id: string, name: string, color: SimilarCandidate["color"], category = "top") =>
    ({ id, kind: "closet", category, color, name }) as SimilarCandidate;
  const sample = (id: string, name: string, category = "top") =>
    ({ id, kind: "sample", category, color: null, name }) as SimilarCandidate;
  const target = closet("a", "검정 니트 A", "black");

  it("같은 분류, 같은 색 옷장 옷을 찾고 다른 분류는 빼며 고른 옷 자신도 뺀다", () => {
    const pool = [
      target,
      closet("b", "검정 니트 B", "black"),
      closet("c", "검정 슬랙스", "black", "bottom"),
    ];
    expect(similarGarments(target, pool).map((item) => item.id)).toEqual(["b"]);
  });

  it("옷장 옷은 이름만 겹치면(1점) 빼고, 색이 같으면 넣으며 점수 높은 옷을 앞에 둔다", () => {
    const pool = [
      closet("color", "차콜 가디건", "black"),
      closet("word", "아이보리 니트", "white"),
      closet("both", "블랙 니트", "black"),
    ];
    expect(similarGarments(target, pool).map((item) => item.id)).toEqual(["both", "color"]);
  });

  it("기본 제공 옷은 이름 낱말이 겹치면 넣고, 옷장 옷을 앞에 두며 최대 5개다", () => {
    const pool = [
      sample("s1", "크림 니트"),
      sample("s2", "베이지 터틀넥"),
      sample("s3", "그레이 니트"),
      closet("b", "검정 니트 B", "black"),
      sample("s4", "블랙 니트"),
      sample("s5", "스카이 니트"),
      sample("s6", "아이보리 니트"),
    ];
    expect(similarGarments(target, pool).map((item) => item.id)).toEqual([
      "b",
      "s1",
      "s3",
      "s4",
      "s5",
    ]);
  });

  it("이름이 같은 옷장 옷도 같은 분류, 같은 색이면 넣는다", () => {
    const named = closet("x", "블랙 상의", "black");
    const pool = [named, closet("y", "블랙 상의", "black"), closet("z", "블랙 상의", "black")];
    expect(similarGarments(named, pool).map((item) => item.id)).toEqual(["y", "z"]);
  });

  it("기본 제공 옷은 고른 옷이나 앞서 넣은 후보와 이름이 같으면 뺀다", () => {
    const pool = [
      sample("same", "검정 니트 A"),
      closet("b", "니트", "black"),
      sample("dup", "니트"),
    ];
    expect(similarGarments(target, pool).map((item) => item.id)).toEqual(["b"]);
  });
});
