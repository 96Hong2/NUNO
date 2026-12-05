import { describe, expect, it } from "vitest";
import { NOTIFICATION_CHIPS, socialNotificationTarget, socialNotificationText } from "./notification";

const UNNAMED = "이름을 정하지 않은 사용자";

describe("socialNotificationText", () => {
  it("팔로우, 댓글, 좋아요 한 명 문장", () => {
    expect(socialNotificationText({ kind: "follow", actorName: "하루", othersCount: 0 }, UNNAMED)).toBe(
      "하루님이 회원님을 팔로우해요",
    );
    expect(socialNotificationText({ kind: "comment", actorName: "민지", othersCount: 0 }, UNNAMED)).toBe(
      "민지님이 댓글을 남겼어요",
    );
    expect(socialNotificationText({ kind: "like", actorName: "리아", othersCount: 0 }, UNNAMED)).toBe(
      "리아님이 회원님의 게시물을 좋아해요",
    );
  });

  it("묶은 좋아요는 「외 N명」 이다", () => {
    expect(socialNotificationText({ kind: "like", actorName: "지호", othersCount: 1 }, UNNAMED)).toBe(
      "지호님 외 1명이 회원님의 게시물을 좋아해요",
    );
    expect(socialNotificationText({ kind: "like", actorName: "지호", othersCount: 12 }, UNNAMED)).toBe(
      "지호님 외 12명이 회원님의 게시물을 좋아해요",
    );
  });

  it("이름이 없거나 공백뿐이면 이름 없는 사용자 글자에 「가」 를 붙인다", () => {
    expect(socialNotificationText({ kind: "follow", actorName: null, othersCount: 0 }, UNNAMED)).toBe(
      "이름을 정하지 않은 사용자가 회원님을 팔로우해요",
    );
    expect(socialNotificationText({ kind: "comment", actorName: "  ", othersCount: 0 }, UNNAMED)).toBe(
      "이름을 정하지 않은 사용자가 댓글을 남겼어요",
    );
    expect(socialNotificationText({ kind: "like", actorName: null, othersCount: 3 }, UNNAMED)).toBe(
      "이름을 정하지 않은 사용자 외 3명이 회원님의 게시물을 좋아해요",
    );
  });
});

describe("socialNotificationTarget", () => {
  it("팔로우는 보낸 사람 프로필, 댓글과 좋아요는 게시물 상세다", () => {
    expect(socialNotificationTarget({ kind: "follow", actorId: "u1", postId: null })).toEqual({
      kind: "profile",
      userId: "u1",
    });
    expect(socialNotificationTarget({ kind: "comment", actorId: "u1", postId: "p1" })).toEqual({
      kind: "post",
      postId: "p1",
    });
    expect(socialNotificationTarget({ kind: "like", actorId: "u1", postId: "p2" })).toEqual({
      kind: "post",
      postId: "p2",
    });
  });
});

describe("NOTIFICATION_CHIPS", () => {
  it("칩은 「좋아요」, 「댓글」, 「팔로우」 순서이고 「제안」 은 없다", () => {
    expect(NOTIFICATION_CHIPS.map((chip) => chip.label)).toEqual(["좋아요", "댓글", "팔로우"]);
  });
});
