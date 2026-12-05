import { describe, expect, it } from "vitest";
import {
  coordiCountLabel,
  firstResultTab,
  mixRecommended,
  normalizeExploreQuery,
  noSearchResultText,
  placeInColumns,
  pushRecentSearch,
  readExploreTab,
  searchResultTabs,
  suggestTags,
} from "./explore";

describe("「추천」 섞기", () => {
  it("게시물 둘마다 트윈 룩 하나를 놓는다", () => {
    const items = mixRecommended(["p1", "p2", "p3", "p4"], ["l1", "l2"]);
    expect(items.map((item) => (item.kind === "post" ? item.post : item.look))).toEqual([
      "p1",
      "p2",
      "l1",
      "p3",
      "p4",
      "l2",
    ]);
  });

  it("룩이 먼저 떨어지면 게시물만, 게시물이 먼저 떨어지면 룩만 잇는다", () => {
    const morePosts = mixRecommended(["p1", "p2", "p3", "p4", "p5"], ["l1"]);
    expect(morePosts.map((item) => item.kind)).toEqual(["post", "post", "look", "post", "post", "post"]);
    const moreLooks = mixRecommended(["p1"], ["l1", "l2", "l3"]);
    expect(moreLooks.map((item) => (item.kind === "post" ? item.post : item.look))).toEqual(["p1", "l1", "l2", "l3"]);
    expect(mixRecommended([], [])).toEqual([]);
  });
});

describe("두 열 쌓기", () => {
  it("지금 더 짧은 열에 놓고, 같으면 왼쪽이다", () => {
    // 4:5 게시물은 1.25, 3:4 룩은 1.333 높이다.
    expect(placeInColumns([1.25, 1.25, 1.333, 1.25, 1.25])).toEqual([0, 1, 0, 1, 1]);
    expect(placeInColumns([1, 1, 1, 1])).toEqual([0, 1, 0, 1]);
    expect(placeInColumns([])).toEqual([]);
  });
});

describe("최근 검색", () => {
  it("찾은 말을 앞에 두고 같은 말은 앞으로 옮기며 5개를 넘으면 끝을 버린다", () => {
    expect(pushRecentSearch([], "  니트   코디 ")).toEqual(["니트 코디"]);
    expect(pushRecentSearch(["a", "니트", "b"], "니트")).toEqual(["니트", "a", "b"]);
    expect(pushRecentSearch(["1", "2", "3", "4", "5"], "6")).toEqual(["6", "1", "2", "3", "4"]);
    expect(pushRecentSearch(["a"], "   ")).toEqual(["a"]);
  });
});

describe("검색어와 결과 탭", () => {
  it("검색어는 앞뒤 빈칸과 앞의 # 을 뗀다", () => {
    expect(normalizeExploreQuery("  #미니멀 ")).toBe("미니멀");
    expect(normalizeExploreQuery("##니트 코디")).toBe("니트 코디");
    expect(normalizeExploreQuery("#")).toBe("");
  });

  it("결과 탭 글자와 처음 켜질 탭", () => {
    expect(searchResultTabs({ posts: 3, users: 0 }).map((tab) => tab.label)).toEqual(["코디 3", "유저 0"]);
    expect(firstResultTab({ posts: 3, users: 2 })).toBe("posts");
    expect(firstResultTab({ posts: 0, users: 2 })).toBe("users");
    expect(firstResultTab({ posts: 0, users: 0 })).toBe("posts");
    expect(noSearchResultText("우주복")).toBe("「우주복」 결과가 없어요. 다른 말로 찾아 보세요");
    expect(coordiCountLabel(18)).toBe("코디 18개");
  });

  it("태그 제안은 글을 품은 후보를 후보 순서로 셋까지, 대소문자를 가리지 않는다", () => {
    const tags = ["발레코어", "블록코어", "현대코어", "고프코어", "Y2K", "발레코어"];
    expect(suggestTags("코어", tags)).toEqual(["발레코어", "블록코어", "현대코어"]);
    expect(suggestTags("#y2", tags)).toEqual(["Y2K"]);
    expect(suggestTags("  ", tags)).toEqual([]);
  });

  it("모르는 칸 이름은 「추천」 이다", () => {
    expect(readExploreTab("users")).toBe("users");
    expect(readExploreTab("store")).toBe("recommended");
    expect(readExploreTab(undefined)).toBe("recommended");
  });
});
