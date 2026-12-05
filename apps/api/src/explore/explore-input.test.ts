import { STYLE_TAGS } from "@nuno/profile";
import { describe, expect, it } from "vitest";
import { PUBLIC_STYLE_TAGS } from "../social/public-profile.ts";
import {
  EXPLORE_QUERY_MAX,
  nextExplorePage,
  readExplorePage,
  readExploreQuery,
  readSimilarTags,
  readStyleTag,
  readStyleTagList,
} from "./explore-input.ts";
import { EXPLORE_QUERY_MAX as APP_QUERY_MAX, normalizeExploreQuery } from "@nuno/feed";

describe("탐색 주소 꼴 검사", () => {
  it("해시태그 목록은 앱 「내 해시태그」 목록과 같은 공개 프로필 목록이다", () => {
    expect([...PUBLIC_STYLE_TAGS]).toEqual([...STYLE_TAGS]);
    expect(readStyleTag("오피스룩")).toBe("오피스룩");
    expect(readStyleTag("오늘의코디")).toBeNull();
    expect(readStyleTag(undefined)).toBeUndefined();
  });

  it("검색어는 40자까지, 앞뒤 빈칸과 앞 # 을 떼고 앱과 같은 글자가 된다", () => {
    expect(EXPLORE_QUERY_MAX).toBe(APP_QUERY_MAX);
    expect(readExploreQuery("  #미니멀 ")).toBe("미니멀");
    expect(readExploreQuery("##니트")).toBe("니트");
    expect(readExploreQuery(undefined)).toBe("");
    expect(readExploreQuery("가".repeat(40))).toBe("가".repeat(40));
    expect(readExploreQuery("가".repeat(41))).toBeNull();
    for (const raw of ["  #미니멀 ", "니트 코디", "#", "가".repeat(40)]) {
      expect(readExploreQuery(raw)).toBe(normalizeExploreQuery(raw));
    }
  });

  it("해시태그 목록은 목록 밖 태그나 상한을 넘으면 거절한다", () => {
    expect(readStyleTagList("미니멀룩,오피스룩")).toEqual(["미니멀룩", "오피스룩"]);
    expect(readStyleTagList("미니멀룩,미니멀룩")).toEqual(["미니멀룩"]);
    expect(readStyleTagList(undefined)).toEqual([]);
    expect(readStyleTagList("미니멀룩,니트")).toBeNull();
    expect(readSimilarTags(PUBLIC_STYLE_TAGS.slice(0, 5).join(","))).toHaveLength(5);
    expect(readSimilarTags(PUBLIC_STYLE_TAGS.slice(0, 6).join(","))).toBeNull();
    expect(readSimilarTags("")).toEqual([]);
    expect(readSimilarTags(undefined)).toBeUndefined();
  });

  it("「추천」 쪽 번호는 0부터 50까지의 숫자다", () => {
    expect(readExplorePage(undefined)).toBe(0);
    expect(readExplorePage("3")).toBe(3);
    expect(readExplorePage("51")).toBeNull();
    expect(readExplorePage("-1")).toBeNull();
    expect(readExplorePage("abc")).toBeNull();
  });

  it("「추천」 다음 쪽은 꽉 찬 쪽에만 주고, 받을 수 있는 마지막 쪽(50)에서는 주지 않는다", () => {
    expect(nextExplorePage(0, true)).toBe("1");
    expect(nextExplorePage(3, false)).toBeNull();
    expect(nextExplorePage(49, true)).toBe("50");
    expect(nextExplorePage(50, true)).toBeNull();
    expect(readExplorePage(nextExplorePage(49, true) ?? undefined)).toBe(50);
  });
});
