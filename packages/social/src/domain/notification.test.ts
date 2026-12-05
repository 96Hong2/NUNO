import { describe, expect, it } from "vitest";
import {
  likeGroupPostId,
  NOTIFICATION_CHIPS,
  readSocialNotificationIds,
  socialNotificationTarget,
  socialNotificationText,
} from "./notification";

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

const POST = "11111111-1111-4111-8111-111111111111";
const OTHER_POST = "22222222-2222-4222-8222-222222222222";
const like = (notificationId: string, createdAt: string, postId = POST) => ({
  id: `like:${postId}:${notificationId}`,
  kind: "like" as const,
  postId,
  createdAt,
});

describe("likeGroupPostId", () => {
  it("좋아요 묶음 ID 면 게시물 ID, 아니면 null 이다", () => {
    expect(likeGroupPostId(`like:${POST}:n-1`)).toBe(POST);
    expect(likeGroupPostId("follow:n-1")).toBeNull();
    expect(likeGroupPostId("comment:n-1")).toBeNull();
    expect(likeGroupPostId("job-uuid")).toBeNull();
    expect(likeGroupPostId(`like:${POST}`)).toBeNull();
  });
});

describe("readSocialNotificationIds", () => {
  const A_TIME = "2026-12-06T01:00:00.000Z";
  const B_TIME = "2026-12-06T01:05:00.000Z";
  const C_TIME = "2026-12-06T01:10:00.000Z";

  it("ID 가 같으면 읽음이다", () => {
    const group = like("b", B_TIME);
    expect(readSocialNotificationIds([group], [{ id: group.id, finishedAt: B_TIME }])).toEqual(new Set([group.id]));
  });

  it("읽은 묶음의 가장 최근 좋아요가 빠져 묶음이 앞 좋아요로 돌아가면 읽음으로 남는다", () => {
    const now = like("a", A_TIME);
    expect(readSocialNotificationIds([now], [{ id: like("b", B_TIME).id, finishedAt: B_TIME }])).toEqual(
      new Set([now.id]),
    );
  });

  it("같은 게시물에 읽은 시각보다 늦은 좋아요가 오면 안 읽음이다", () => {
    const now = like("c", C_TIME);
    expect(readSocialNotificationIds([now], [{ id: like("b", B_TIME).id, finishedAt: B_TIME }]).size).toBe(0);
  });

  it("읽은 시각과 묶음 시각이 같으면 읽음이다", () => {
    const now = like("a", B_TIME);
    expect(readSocialNotificationIds([now], [{ id: like("b", B_TIME).id, finishedAt: B_TIME }])).toEqual(
      new Set([now.id]),
    );
  });

  it("읽은 시각과 같은 밀리초에 알림 ID 가 더 큰 좋아요가 대표가 되면 안 읽음이다", () => {
    const lower = "3f000000-0000-4000-8000-000000000000";
    const higher = "a0000000-0000-4000-8000-000000000000";
    const read = [{ id: like(lower, B_TIME).id, finishedAt: B_TIME }];
    expect(readSocialNotificationIds([like(higher, B_TIME)], read).size).toBe(0);
    const backToLower = like(lower, B_TIME);
    const readHigher = [{ id: like(higher, B_TIME).id, finishedAt: B_TIME }];
    expect(readSocialNotificationIds([backToLower], readHigher)).toEqual(new Set([backToLower.id]));
  });

  it("같은 게시물 읽음 줄이 여럿이면 가장 늦은 시각과 비교한다", () => {
    const now = like("b", B_TIME);
    const reads = [
      { id: like("a", A_TIME).id, finishedAt: A_TIME },
      { id: like("c", C_TIME).id, finishedAt: C_TIME },
    ];
    expect(readSocialNotificationIds([now], reads)).toEqual(new Set([now.id]));
    expect(readSocialNotificationIds([now], [...reads].reverse())).toEqual(new Set([now.id]));
  });

  it("다른 게시물의 묶음을 읽은 것은 영향이 없다", () => {
    const now = like("a", A_TIME);
    expect(
      readSocialNotificationIds([now], [{ id: like("x", C_TIME, OTHER_POST).id, finishedAt: C_TIME }]).size,
    ).toBe(0);
  });

  it("좋아요 묶음이 아닌 읽음 줄(완성 룩 작업 ID, 팔로우)은 좋아요 판정에 쓰지 않는다", () => {
    const now = like("a", A_TIME);
    const reads = [
      { id: POST, finishedAt: C_TIME },
      { id: `follow:${POST}`, finishedAt: C_TIME },
    ];
    expect(readSocialNotificationIds([now], reads).size).toBe(0);
  });

  it("팔로우와 댓글은 ID 가 같을 때만 읽음이다", () => {
    const followRow = { id: "follow:f-2", kind: "follow" as const, postId: null, createdAt: A_TIME };
    const commentRow = { id: "comment:c-2", kind: "comment" as const, postId: POST, createdAt: A_TIME };
    const reads = [
      { id: "follow:f-1", finishedAt: C_TIME },
      { id: like("b", C_TIME).id, finishedAt: C_TIME },
      { id: "comment:c-1", finishedAt: C_TIME },
    ];
    expect(readSocialNotificationIds([followRow, commentRow], reads).size).toBe(0);
    expect(
      readSocialNotificationIds([followRow, commentRow], [
        { id: followRow.id, finishedAt: A_TIME },
        { id: commentRow.id, finishedAt: A_TIME },
      ]),
    ).toEqual(new Set([followRow.id, commentRow.id]));
  });
});
