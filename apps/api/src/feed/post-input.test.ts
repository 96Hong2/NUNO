import {
  COMMENT_BODY_MAX as APP_COMMENT_BODY_MAX,
  DEFAULT_POST_TAG as APP_DEFAULT_POST_TAG,
  DEFAULT_POST_TITLE as APP_DEFAULT_POST_TITLE,
  parsePostTags,
  POST_BODY_MAX as APP_POST_BODY_MAX,
  POST_TAG_MAX_LENGTH as APP_POST_TAG_MAX_LENGTH,
  POST_TAGS_MAX as APP_POST_TAGS_MAX,
  POST_TITLE_MAX as APP_POST_TITLE_MAX,
  POST_VISIBILITIES as APP_POST_VISIBILITIES,
  postTitleFrom as appPostTitleFrom,
} from "@nuno/feed";
import { describe, expect, it } from "vitest";
import {
  COMMENT_BODY_MAX,
  DEFAULT_POST_TAG,
  DEFAULT_POST_TITLE,
  POST_BODY_MAX,
  POST_TAG_MAX_LENGTH,
  POST_TAGS_MAX,
  POST_TITLE_MAX,
  POST_VISIBILITIES,
  postTitleFrom,
  readCommentBody,
  readPostInput,
  validPostTag,
} from "./post-input.ts";

// 서버 게시물 검사가 앱 「게시물 올리기」 규칙(@nuno/feed)과 갈라지지 않았는지 본다.

const LOOK = "7f1d2c3b-0a9e-4d8c-9b7a-6e5f4d3c2b1a";

describe("상한과 기본값", () => {
  it("앱과 같다", () => {
    expect(POST_BODY_MAX).toBe(APP_POST_BODY_MAX);
    expect(POST_TAGS_MAX).toBe(APP_POST_TAGS_MAX);
    expect(POST_TAG_MAX_LENGTH).toBe(APP_POST_TAG_MAX_LENGTH);
    expect(POST_TITLE_MAX).toBe(APP_POST_TITLE_MAX);
    expect(COMMENT_BODY_MAX).toBe(APP_COMMENT_BODY_MAX);
    expect(DEFAULT_POST_TITLE).toBe(APP_DEFAULT_POST_TITLE);
    expect(DEFAULT_POST_TAG).toBe(APP_DEFAULT_POST_TAG);
    expect(POST_VISIBILITIES).toEqual(APP_POST_VISIBILITIES.map((chip) => chip.key));
  });
});

describe("제목", () => {
  it("앱과 같은 제목을 만든다", () => {
    for (const body of ["", "주말 출근룩. 니트", "첫 줄\n둘째", "가".repeat(45), " . 뒤", "끝에 공백 ."]) {
      expect(postTitleFrom(body)).toBe(appPostTitleFrom(body));
    }
  });
});

describe("태그", () => {
  it("앱이 받는 태그는 서버도 받고, 앱이 거절하는 길이는 서버도 거절한다", () => {
    for (const raw of ["출근룩 니트", `${"가".repeat(20)}`, "a#b #c", "a b c d e"]) {
      const parsed = parsePostTags(raw);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.tags.every(validPostTag)).toBe(true);
    }
    expect(parsePostTags("가".repeat(21)).ok).toBe(false);
    expect(validPostTag("가".repeat(21))).toBe(false);
    expect(validPostTag("")).toBe(false);
    expect(validPostTag("띄어 쓰기")).toBe(false);
    expect(validPostTag("#태그")).toBe(false);
  });
});

describe("readPostInput", () => {
  const base = { lookId: LOOK, visibility: "public", clientRequestId: "req-1" };

  it("태그가 없으면 「오늘의코디」 를 붙이고 제목을 만든다", () => {
    expect(readPostInput({ ...base, body: " 주말 출근룩. 니트 " })).toEqual({
      lookId: LOOK,
      title: "주말 출근룩",
      body: "주말 출근룩. 니트",
      tags: ["오늘의코디"],
      sponsored: false,
      visibility: "public",
      clientRequestId: "req-1",
      challengeId: null,
    });
  });

  it("챌린지 ID 는 없거나 null 이거나 UUID 다", () => {
    const challenge = "0B6A1F2E-3C4D-4E5F-8A9B-0C1D2E3F4A5B";
    expect(readPostInput({ ...base, challengeId: challenge })?.challengeId).toBe(challenge.toLowerCase());
    expect(readPostInput({ ...base, challengeId: null })?.challengeId).toBeNull();
    expect(readPostInput(base)?.challengeId).toBeNull();
    expect(readPostInput({ ...base, challengeId: "autumn" })).toBeNull();
    expect(readPostInput({ ...base, challengeId: "" })).toBeNull();
    expect(readPostInput({ ...base, challengeId: 3 })).toBeNull();
  });

  it("꼴이 틀리면 null 이고, 룩 ID 꼴만 틀리면 빈 룩 ID 다", () => {
    expect(readPostInput(null)).toBeNull();
    expect(readPostInput({ ...base, body: "가".repeat(301) })).toBeNull();
    expect(readPostInput({ ...base, tags: ["a", "b", "c", "d", "e", "f"] })).toBeNull();
    expect(readPostInput({ ...base, tags: "a" })).toBeNull();
    expect(readPostInput({ ...base, visibility: "friends" })).toBeNull();
    expect(readPostInput({ ...base, sponsored: "yes" })).toBeNull();
    expect(readPostInput({ ...base, clientRequestId: "" })).toBeNull();
    expect(readPostInput({ ...base, body: 3 })).toBeNull();
    expect(readPostInput({ ...base, lookId: "x" })?.lookId).toBe("");
  });
});

describe("readCommentBody", () => {
  it("앞뒤 공백을 지운 1~300자다", () => {
    expect(readCommentBody({ body: " 예뻐요 " })).toBe("예뻐요");
    expect(readCommentBody({ body: "  " })).toBeNull();
    expect(readCommentBody({ body: "가".repeat(301) })).toBeNull();
    expect(readCommentBody({ body: "가".repeat(300) })).toBe("가".repeat(300));
    expect(readCommentBody(null)).toBeNull();
  });
});
