import { describe, expect, it } from "vitest";
import { isMatchedTag, orderStyleChips, userFindMeta, visibleTags } from "./user-find";

describe("유저 찾기 줄", () => {
  it("둘째 줄은 「팔로워 N명」(만 이상은 「4.2만명」) 또는 「겹치는 해시태그 N개」 다", () => {
    expect(userFindMeta({ followerCount: 9_400, sharedTags: 0 }, false)).toBe("팔로워 9,400명");
    expect(userFindMeta({ followerCount: 9_999, sharedTags: 0 }, false)).toBe("팔로워 9,999명");
    expect(userFindMeta({ followerCount: 10_000, sharedTags: 0 }, false)).toBe("팔로워 1만명");
    expect(userFindMeta({ followerCount: 42_000, sharedTags: 0 }, false)).toBe("팔로워 4.2만명");
    expect(userFindMeta({ followerCount: 42_000, sharedTags: 2 }, true)).toBe("겹치는 해시태그 2개");
  });

  it("해시태그 칩은 내 해시태그를 앞에 둔다", () => {
    const all = ["발레코어", "블록코어", "오피스룩", "미니멀룩"];
    expect(orderStyleChips(all, ["미니멀룩", "오피스룩"])).toEqual(["오피스룩", "미니멀룩", "발레코어", "블록코어"]);
    expect(orderStyleChips(all, [])).toEqual(all);
    expect(orderStyleChips(all, ["니트"])).toEqual(all);
  });

  it("켠 칩, 비슷한 사람의 기준 태그, 검색 글을 품은 태그가 굵고 앞에 온다", () => {
    const none = { chip: null, query: "", similarTo: [] };
    expect(isMatchedTag("오피스룩", { ...none, chip: "오피스룩" })).toBe(true);
    expect(isMatchedTag("오피스룩", { ...none, query: "#오피" })).toBe(true);
    expect(isMatchedTag("Y2K", { ...none, query: "y2" })).toBe(true);
    expect(isMatchedTag("오피스룩", { ...none, similarTo: ["오피스룩"] })).toBe(true);
    expect(isMatchedTag("오피스룩", none)).toBe(false);
    const view = visibleTags(["무채색", "올드머니", "오피스룩", "빈티지"], (tag) => tag === "오피스룩");
    expect(view).toEqual({ shown: ["오피스룩", "무채색", "올드머니"], more: 1 });
  });
});
