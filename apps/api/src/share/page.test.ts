import { describe, expect, it } from "vitest";
// 앱 안 받는 화면의 닫힌 링크 문구와 비교한다. 서버는 실행 중에 @nuno/* 를 읽지 못해(ADR 0002) 공개 면을 경로로 연다.
import { SHARE_DEAD_BODY, SHARE_DEAD_TITLE } from "../../../../packages/share/src/index.ts";
import { deadPage, isPreviewBot, lookTitle, sharePage } from "./page.ts";

describe("받는 화면 글자", () => {
  it("닫힌 링크 웹 화면은 앱 안 받는 화면과 같은 제목과 본문이다", () => {
    const html = deadPage("https://example.test/intro");
    expect(SHARE_DEAD_TITLE).toBe("이 링크는 볼 수 없어요");
    expect(html).toContain(`<title>${SHARE_DEAD_TITLE}`);
    expect(html).toContain(`<h1>${SHARE_DEAD_TITLE}</h1>`);
    expect(html).toContain(`<p>${SHARE_DEAD_BODY}</p>`);
  });

  it("받는 화면에는 그림 밖 딱지와 만료일이 없고, 맨 아래에 작은 글자 「AI로 만든 이미지」 와 「신고」 링크가 있다", () => {
    const html = sharePage({
      title: "하프코트",
      items: [{ name: "하프코트", category: "outer" }],
      pageUrl: "https://example.test/l/abc",
      imageUrl: "https://example.test/l/abc/image.jpg",
      reportUrl: "https://example.test/l/abc/report",
      introUrl: "https://example.test/intro",
    });
    expect(html).not.toContain('class="badge"');
    expect(html).not.toContain("만료");
    expect(html).toContain(
      '<footer class="foot"><span>AI로 만든 이미지</span><a href="https://example.test/l/abc/report">신고</a></footer>',
    );
    expect(html.indexOf("<footer")).toBeGreaterThan(html.indexOf("NUNO 에서 나도 입어 보기"));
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
