import { fixedClock } from "@nuno/clock/testing";
import { describe, expect, it } from "vitest";
import {
  composeNotes,
  emptyFeedText,
  FOLLOWING_EMPTY_ACTION,
  heroNext,
  heroPageLabel,
  parsePostTags,
  postDateLabel,
  postBodyBelowTitle,
  postTitleFrom,
  postTryOnMessage,
  replyPrefix,
} from "./feed";

// 기대값은 plan_T19 결정 9, 12, 14 와 와이어프레임 v34 「게시물 올리기」 의 finishUpload 규칙이다.
describe("parsePostTags", () => {
  it("띄어쓰기로 나누고 # 을 지우며, 빈칸 여러 개와 같은 태그는 한 번이다", () => {
    expect(parsePostTags("출근룩  #니트\t니트 ")).toEqual({ ok: true, tags: ["출근룩", "니트"] });
    expect(parsePostTags("")).toEqual({ ok: true, tags: [] });
    expect(parsePostTags("##  #")).toEqual({ ok: true, tags: [] });
    expect(parsePostTags("a#b")).toEqual({ ok: true, tags: ["ab"] });
  });

  it("5개까지 받고 6개면 알림 글이다", () => {
    expect(parsePostTags("a b c d e")).toEqual({ ok: true, tags: ["a", "b", "c", "d", "e"] });
    expect(parsePostTags("a b c d e f")).toEqual({ ok: false, message: "태그는 5개까지 넣을 수 있어요" });
  });

  it("한 개 20자까지 받고 21자면 알림 글이다. 글자 수는 # 을 뺀 길이다", () => {
    expect(parsePostTags(`#${"가".repeat(20)}`)).toEqual({ ok: true, tags: ["가".repeat(20)] });
    expect(parsePostTags("가".repeat(21))).toEqual({ ok: false, message: "태그는 20자까지 쓸 수 있어요" });
  });
});

describe("postBodyBelowTitle", () => {
  const shown = (body: string) => postBodyBelowTitle(postTitleFrom(body), body);
  it("한 문장이면 제목과 같아 본문을 두지 않는다", () => {
    expect(shown("크림 니트로 출근했어요")).toBeNull();
    expect(shown("크림 니트로 출근했어요.")).toBeNull();
    expect(shown("벌써 겨울이네요...")).toBeNull();
    expect(shown("")).toBeNull();
  });
  it("두 문장 이상이거나 줄이 나뉘면 글을 그대로 둔다", () => {
    expect(shown("주말 출근룩. 니트로 따뜻하게")).toBe("주말 출근룩. 니트로 따뜻하게");
    expect(shown("첫 줄\n둘째 줄")).toBe("첫 줄\n둘째 줄");
  });
  it("40자에서 잘린 한 문장은 글을 그대로 둔다", () => {
    expect(shown("가".repeat(45))).toBe("가".repeat(45));
  });
});

describe("postTitleFrom", () => {
  it("마침표 앞 첫 문장이다", () => {
    expect(postTitleFrom("주말 출근룩. 니트로 따뜻하게")).toBe("주말 출근룩");
  });
  it("줄바꿈 앞에서도 끊는다", () => {
    expect(postTitleFrom("첫 줄\n둘째 줄. 셋째")).toBe("첫 줄");
  });
  it("40자까지 자른다", () => {
    expect(postTitleFrom("가".repeat(45))).toBe("가".repeat(40));
  });
  it("글이 없거나 첫 문장이 비면 「오늘의 코디」 다", () => {
    expect(postTitleFrom("")).toBe("오늘의 코디");
    expect(postTitleFrom("   ")).toBe("오늘의 코디");
    expect(postTitleFrom(". 뒤만 있음")).toBe("오늘의 코디");
  });
});

describe("postDateLabel", () => {
  const now = fixedClock("2046-12-01T00:00:00Z").now();
  it("한국 날짜로 「10월 8일」 이다", () => {
    expect(postDateLabel(new Date("2046-10-08T03:00:00Z"), now)).toBe("10월 8일");
  });
  it("UTC 15:00 은 한국 다음 날 자정이다", () => {
    expect(postDateLabel(new Date("2046-10-08T14:59:59Z"), now)).toBe("10월 8일");
    expect(postDateLabel(new Date("2046-10-08T15:00:00Z"), now)).toBe("10월 9일");
  });
  it("한국 날짜로 올해가 아니면 연도를 붙인다", () => {
    expect(postDateLabel(new Date("2045-12-31T14:59:59Z"), now)).toBe("2045년 12월 31일");
    expect(postDateLabel(new Date("2045-12-31T15:00:00Z"), now)).toBe("1월 1일");
  });
});

describe("큰 판", () => {
  it("다음 장은 끝에서 처음으로 돌아간다", () => {
    expect(heroNext(0, 5)).toBe(1);
    expect(heroNext(4, 5)).toBe(0);
    expect(heroNext(0, 1)).toBe(0);
    expect(heroNext(3, 0)).toBe(0);
  });
  it("쪽 글자는 「2/5」 꼴이다", () => {
    expect(heroPageLabel(1, 5)).toBe("2/5");
  });
});

describe("postTryOnMessage", () => {
  it("제목으로 「<제목> 코디로 바꿨어요」 이고, 직접 등록 옷을 뺐으면 벌 수를 붙인다", () => {
    expect(postTryOnMessage("주말 출근룩", 0)).toBe("주말 출근룩 코디로 바꿨어요");
    expect(postTryOnMessage("주말 출근룩", 2)).toBe(
      "주말 출근룩 코디로 바꿨어요. 직접 등록한 옷 2벌은 빼고 입혔어요",
    );
  });
});

describe("composeNotes", () => {
  it("계정이 「전체 공개」 가 아니면 나만 보인다는 안내가 먼저이고, 비공개 룩이면 룩북 안내를 붙인다", () => {
    expect(composeNotes({ accountPublic: true, lookPublic: true })).toEqual([]);
    expect(composeNotes({ accountPublic: false, lookPublic: false })).toEqual([
      "계정 공개 범위가 「나만 보기」라 이 게시물은 나만 볼 수 있어요",
      "게시물로 올리면 룩북 공개 범위와 상관없이 이 룩이 보여요",
    ]);
  });
});

describe("replyPrefix", () => {
  it("「@이름 」 이다", () => {
    expect(replyPrefix("리아")).toBe("@리아 ");
  });
});

// 기대값은 와이어프레임 v34 「S02 홈」 의 빈 「팔로잉」(feedEmpty) 글과 단추 글자다.
describe("피드 빈 상태 글", () => {
  it("「팔로잉」 은 팔로우한 유저의 글이 없다고 알리고 「유저 찾아보기」 단추를 둔다", () => {
    expect(emptyFeedText("following")).toBe("팔로우한 유저의 글이 아직 없어요");
    expect(FOLLOWING_EMPTY_ACTION).toBe("유저 찾아보기");
  });

  it("「추천」 빈 상태 글은 그대로다", () => {
    expect(emptyFeedText("recommended")).toBe("아직 올라온 게시물이 없어요");
  });
});
