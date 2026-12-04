import { describe, expect, it } from "vitest";
import {
  addLookbookTag,
  filterBooksByTag,
  normalizeLookbookTag,
  searchLookbooks,
  shelfTagFilters,
  suggestedLookbookTags,
  titleCounter,
} from "./lookbook-tags";

describe("룩북 태그 저장 꼴", () => {
  it("앞의 # 와 공백을 빼고, 비거나 10자를 넘거나 가운데 # 가 있으면 받지 않는다", () => {
    expect(normalizeLookbookTag("#겨울")).toBe("겨울");
    expect(normalizeLookbookTag("  ##출근 룩 ")).toBe("출근룩");
    expect(normalizeLookbookTag("#")).toBeNull();
    expect(normalizeLookbookTag("   ")).toBeNull();
    expect(normalizeLookbookTag("가#나")).toBeNull();
    expect(normalizeLookbookTag("열글자짜리태그입니다")).toBe("열글자짜리태그입니다");
    expect(normalizeLookbookTag("열한글자짜리태그입니다")).toBeNull();
  });

  it("태그 추가는 같은 태그와 열한 번째 태그를 막고 알림 글을 준다", () => {
    expect(addLookbookTag(["겨울"], "#출근")).toEqual({ tags: ["겨울", "출근"], error: null });
    expect(addLookbookTag(["겨울"], "겨울")).toEqual({
      tags: ["겨울"],
      error: "이미 추가한 태그예요",
    });
    expect(addLookbookTag([], " # ").error).toBe("태그를 입력해 주세요");
    // # 로 이어 적으면 태그 여럿으로 붙이고, 이미 있는 태그는 건너뛴다.
    expect(addLookbookTag(["겨울"], "#겨울#출근 #데이트")).toEqual({
      tags: ["겨울", "출근", "데이트"],
      error: null,
    });
    expect(addLookbookTag([], "#겨울#열한글자짜리태그입니다")).toEqual({
      tags: [],
      error: "태그는 10자까지 입력할 수 있어요",
    });
    expect(addLookbookTag([], "열한글자짜리태그입니다").error).toBe(
      "태그는 10자까지 입력할 수 있어요",
    );
    const ten = Array.from({ length: 10 }, (_, n) => `태그${n}`);
    expect(addLookbookTag(ten, "하나더")).toEqual({
      tags: ten,
      error: "태그는 10개까지 추가할 수 있어요",
    });
  });

  it("추천 태그는 이미 붙인 태그를 빼고 넷을 보인다", () => {
    expect(suggestedLookbookTags([])).toEqual(["데이트", "미니멀", "러블리", "캐주얼"]);
    expect(suggestedLookbookTags(["미니멀"])).toEqual(["데이트", "러블리", "캐주얼", "출근"]);
  });

  it("이름 글자 수는 코드 포인트로 센다", () => {
    expect(titleCounter("겨울 출근룩", 12)).toBe("6/12");
    expect(titleCounter("", 12)).toBe("0/12");
  });
});

describe("책장 태그 필터", () => {
  const books = [
    { id: "a", tags: ["겨울", "출근"] },
    { id: "b", tags: ["데이트"] },
    { id: "c", tags: ["출근"] },
    { id: "d", tags: [] },
  ];

  it("칩은 쓰인 태그를 책장 순서대로 한 번씩 보인다", () => {
    expect(shelfTagFilters(books)).toEqual(["겨울", "출근", "데이트"]);
    expect(shelfTagFilters([{ tags: [] }])).toEqual([]);
  });

  it("칩을 고르면 그 태그가 붙은 룩북만, 「전체」 면 모두", () => {
    expect(filterBooksByTag(books, "출근").map((book) => book.id)).toEqual(["a", "c"]);
    expect(filterBooksByTag(books, null)).toHaveLength(4);
  });
});

describe("검색의 룩북 묶음", () => {
  const books = [
    { id: "a", title: "겨울 출근룩", tags: ["겨울", "출근"] },
    { id: "b", title: "주말 데이트", tags: ["데이트", "Y2K"] },
  ];
  const ids = (query: string) => searchLookbooks(books, query).map((book) => book.id);

  it("태그는 # 를 붙여도 떼어도 찾고, 이름은 들어 있는 글로 찾는다", () => {
    expect(ids("#출근")).toEqual(["a"]);
    expect(ids("출근")).toEqual(["a"]);
    expect(ids("데이트")).toEqual(["b"]);
    expect(ids("주말")).toEqual(["b"]);
    expect(ids("y2k")).toEqual(["b"]);
  });

  it("빈 검색어와 # 하나는 아무것도 찾지 않는다", () => {
    expect(ids("  ")).toEqual([]);
    expect(ids("#")).toEqual([]);
    expect(ids("여름")).toEqual([]);
  });
});
