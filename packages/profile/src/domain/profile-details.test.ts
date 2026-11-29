import { describe, expect, it } from "vitest";
import {
  addProfileLink,
  isValidProfileLinks,
  normalizeBio,
  normalizeProfileLink,
  PROFILE_LINK_MAX_LENGTH,
  PROFILE_LINKS_MAX,
} from "./profile-details";

describe("normalizeBio", () => {
  it("앞뒤 공백을 빼고, 비우면 null, 40자를 넘으면 받지 않는다", () => {
    expect(normalizeBio("  출근룩 기록  ")).toEqual({ ok: true, bio: "출근룩 기록" });
    expect(normalizeBio("   ")).toEqual({ ok: true, bio: null });
    expect(normalizeBio("가".repeat(40))).toEqual({ ok: true, bio: "가".repeat(40) });
    expect(normalizeBio("가".repeat(41))).toEqual({ ok: false });
    expect(normalizeBio("🙂".repeat(40))).toEqual({ ok: true, bio: "🙂".repeat(40) });
  });
});

describe("addProfileLink", () => {
  it("주소 앞뒤를 덜어 낸 꼴로 더한다", () => {
    expect(normalizeProfileLink(" https://www.instagram.com/nuno/ ")).toBe("instagram.com/nuno");
    expect(addProfileLink([], "https://instagram.com/nuno")).toEqual({
      ok: true,
      links: ["instagram.com/nuno"],
    });
  });

  it("빈 값, 주소 꼴이 아닌 값, 너무 긴 주소, 이미 있는 링크, 여섯째 링크를 막는다", () => {
    expect(addProfileLink([], "  ")).toEqual({ ok: false, reason: "empty" });
    for (const raw of [
      "인스타그램",
      "instagram com",
      "....",
      "a..com",
      "user@a.com",
      "javascript:alert(1).xx",
      `a.com/${"x".repeat(PROFILE_LINK_MAX_LENGTH)}`,
    ]) {
      expect({ raw, result: addProfileLink([], raw) }).toEqual({
        raw,
        result: { ok: false, reason: "invalid" },
      });
    }
    expect(addProfileLink(["instagram.com/nuno"], "http://Instagram.com/NUNO/")).toEqual({
      ok: false,
      reason: "duplicate",
    });
    const full = Array.from({ length: PROFILE_LINKS_MAX }, (_, i) => `site${i}.com`);
    expect(addProfileLink(full, "more.com")).toEqual({ ok: false, reason: "max" });
  });

  it("「링크 추가」 가 받은 링크는 저장 직전 검사도 받는다", () => {
    for (const raw of ["www.www.naver.com", "https://www.www.a.com", "HTTPS://a.com", "a.com//"]) {
      const added = addProfileLink([], raw);
      expect({ raw, ok: added.ok }).toEqual({ raw, ok: true });
      if (added.ok)
        expect({ raw, valid: isValidProfileLinks(added.links) }).toEqual({ raw, valid: true });
    }
  });

  it("저장 직전 검사는 덜어 내지 않은 주소와 겹친 주소를 막는다", () => {
    expect(isValidProfileLinks(["instagram.com/nuno", "blog.naver.com/nuno"])).toBe(true);
    expect(isValidProfileLinks(["https://instagram.com"])).toBe(false);
    expect(isValidProfileLinks(["a.com", "A.com"])).toBe(false);
  });
});
