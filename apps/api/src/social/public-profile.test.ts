import {
  BIO_MAX,
  isValidProfileLinks,
  normalizeBio,
  PROFILE_LINKS_MAX,
  STYLE_TAGS,
  STYLE_TAGS_MAX,
} from "@nuno/profile";
import { describe, expect, it } from "vitest";
import {
  PUBLIC_BIO_MAX,
  PUBLIC_LINKS_MAX,
  PUBLIC_STYLE_TAGS,
  PUBLIC_STYLE_TAGS_MAX,
  publicBio,
  readPublicProfile,
  validPublicLinks,
} from "./public-profile.ts";

// 서버 공개 프로필 검사가 앱 「프로필 편집」 규칙(@nuno/profile)과 갈라지지 않았는지 본다.

const LINK_CASES: string[][] = [
  [],
  ["youtube.com/@ria.fit"],
  ["instagram.com/ria.fit", "youtube.com/@ria.fit"],
  ["네이버.한국/블로그"],
  ["a.co:8080/path"],
  ["a@evil.com"],
  ["javascript:x.com"],
  ["https://youtube.com"],
  ["www.youtube.com"],
  ["youtube.com/"],
  ["youtube"],
  ["youtube.c"],
  ["-bad.com"],
  ["a..com"],
  ["YouTube.com", "youtube.com"],
  [`a.com/${"x".repeat(194)}`],
  [`a.com/${"x".repeat(195)}`],
  ["a.com", "b.com", "c.com", "d.com", "e.com"],
  ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"],
  ["has space.com"],
];

describe("공개 프로필 규칙", () => {
  it("상한과 해시태그 목록이 앱과 같다", () => {
    expect(PUBLIC_BIO_MAX).toBe(BIO_MAX);
    expect(PUBLIC_LINKS_MAX).toBe(PROFILE_LINKS_MAX);
    expect(PUBLIC_STYLE_TAGS_MAX).toBe(STYLE_TAGS_MAX);
    expect([...PUBLIC_STYLE_TAGS]).toEqual([...STYLE_TAGS]);
  });

  it.each(LINK_CASES.map((links) => [links.join(" | ") || "(빈 목록)", links] as const))(
    "링크 %s 판정이 앱과 같다",
    (_label, links) => {
      expect(validPublicLinks(links)).toBe(isValidProfileLinks(links));
    },
  );

  it("@ 와 스킴 콜론이 든 링크는 받지 않는다", () => {
    expect(validPublicLinks(["a@evil.com"])).toBe(false);
    expect(validPublicLinks(["javascript:x.com"])).toBe(false);
  });

  it.each(["", "   ", "롱패딩 하나로 겨울 나기.", "가".repeat(40), "가".repeat(41), "😀".repeat(40)])(
    "소개 %j 판정이 앱과 같다",
    (bio) => {
      const app = normalizeBio(bio);
      const server = publicBio(bio);
      expect(server === undefined).toBe(!app.ok);
      if (app.ok) expect(server).toBe(app.bio);
    },
  );

  it("해시태그는 목록 안의 다섯 개까지, 겹치지 않게 받는다", () => {
    const tags = STYLE_TAGS.slice(0, 5);
    expect(readPublicProfile({ bio: null, links: [], styleTags: [...tags] })?.styleTags).toEqual([
      ...tags,
    ]);
    expect(readPublicProfile({ styleTags: [...STYLE_TAGS.slice(0, 6)] })).toBeNull();
    expect(readPublicProfile({ styleTags: ["아무 글자"] })).toBeNull();
    expect(readPublicProfile({ styleTags: ["러블리", "러블리"] })).toBeNull();
  });

  it("꼴이 틀린 본문은 받지 않는다", () => {
    expect(readPublicProfile(null)).toBeNull();
    expect(readPublicProfile({ bio: 3 })).toBeNull();
    expect(readPublicProfile({ links: "a.com" })).toBeNull();
    expect(readPublicProfile({ bio: "  안녕  ", links: ["a.com"], styleTags: [] })).toEqual({
      bio: "안녕",
      links: ["a.com"],
      styleTags: [],
    });
  });
});
