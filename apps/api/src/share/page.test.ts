import { describe, expect, it } from "vitest";
import { expiryText, isPreviewBot, lookTitle } from "./page.ts";

describe("받는 화면 글자", () => {
  it("만료일은 한국 날짜로 센다. UTC 15시부터는 다음 날이다", () => {
    expect(expiryText(new Date("2031-11-24T14:59:59Z"))).toBe("11월 24일에 링크가 만료돼요");
    expect(expiryText(new Date("2031-11-24T15:00:00Z"))).toBe("11월 25일에 링크가 만료돼요");
    expect(expiryText(new Date("2031-12-31T15:00:00Z"))).toBe("1월 1일에 링크가 만료돼요");
  });

  it("룩 제목은 앱 룩북과 같은 규칙이다", () => {
    expect(lookTitle([])).toBe("완성 룩");
    expect(lookTitle([{ name: "청바지", category: "bottom" }])).toBe("청바지");
    expect(
      lookTitle([
        { name: "하프코트", category: "outer" },
        { name: "플리츠 미니", category: "bottom" },
      ]),
    ).toBe("하프코트와 플리츠 미니");
    expect(
      lookTitle([
        { name: "검정 니트", category: "top" },
        { name: "청바지", category: "bottom" },
        { name: "롱부츠", category: "shoes" },
      ]),
    ).toBe("검정 니트와 청바지 외 1벌");
    expect(
      lookTitle([
        { name: "울 코트", category: "outer" },
        { name: "청바지", category: "bottom" },
      ]),
    ).toBe("울 코트와 청바지");
    expect(
      lookTitle([
        { name: "롱 원피스", category: "top" },
        { name: "가방", category: "bag" },
      ]),
    ).toBe("롱 원피스와 가방");
    expect(
      lookTitle([
        { name: "검정 셔츠", category: "top" },
        { name: "가죽 벨트", category: "acc" },
      ]),
    ).toBe("검정 셔츠와 가죽 벨트");
    expect(
      lookTitle([
        { name: "니트 조끼", category: "top" },
        { name: "슬랙스", category: "bottom" },
      ]),
    ).toBe("니트 조끼와 슬랙스");
    expect(
      lookTitle([
        { name: "가죽 재킷", category: "outer" },
        { name: "청바지", category: "bottom" },
      ]),
    ).toBe("가죽 재킷과 청바지");
  });

  it("미리보기 봇과 User-Agent 없는 요청은 세지 않고, 카카오톡 안 브라우저는 사람으로 센다", () => {
    expect(isPreviewBot(undefined)).toBe(true);
    expect(isPreviewBot("facebookexternalhit/1.1")).toBe(true);
    expect(isPreviewBot("Mozilla/5.0 (compatible; KAKAOTALK-SCRAP/1.0)")).toBe(true);
    expect(
      isPreviewBot(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0",
      ),
    ).toBe(false);
    expect(
      isPreviewBot(
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 DaumApps/7.0",
      ),
    ).toBe(false);
  });
});
