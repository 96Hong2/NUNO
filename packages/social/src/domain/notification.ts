// 알림 목록의 소셜 알림(팔로우, 게시물 댓글, 게시물 좋아요) 문구, 갈 곳, 알림 종류 칩.

export type SocialNotificationKind = "follow" | "comment" | "like";

/** 서버 `GET /v1/social-notifications` 한 줄. 좋아요는 게시물마다 한 줄로 묶여 온다 */
export interface SocialNotification {
  id: string;
  kind: SocialNotificationKind;
  actorId: string;
  /** 보낸 사람 닉네임. 정하지 않았으면 null 이다 */
  actorName: string | null;
  /** 묶은 좋아요에서 보낸 사람 말고 누른 사람 수 */
  othersCount: number;
  postId: string | null;
  createdAt: string;
}

/** 알림 종류 칩. 같은 칩을 다시 누르면 풀려 모든 알림이 보인다 */
export const NOTIFICATION_CHIPS: readonly { kind: SocialNotificationKind; label: string }[] = [
  { kind: "like", label: "좋아요" },
  { kind: "comment", label: "댓글" },
  { kind: "follow", label: "팔로우" },
];

/**
 * 알림 문장. 이름이 있으면 「<이름>님이」, 없으면 화면이 정한 이름 없는 사용자 글자에 「가」 를 붙인다.
 * 댓글 원문은 넣지 않는다(신고 전 내용이 알림에 남지 않게).
 */
export function socialNotificationText(
  notification: Pick<SocialNotification, "kind" | "actorName" | "othersCount">,
  unnamedLabel: string,
): string {
  const name = notification.actorName?.trim();
  const subject = name ? `${name}님` : unnamedLabel;
  const others = notification.kind === "like" && notification.othersCount > 0;
  const who = others ? `${subject} 외 ${notification.othersCount}명이` : name ? `${subject}이` : `${subject}가`;
  if (notification.kind === "follow") return `${who} 회원님을 팔로우해요`;
  if (notification.kind === "comment") return `${who} 댓글을 남겼어요`;
  return `${who} 회원님의 게시물을 좋아해요`;
}

export type SocialNotificationTarget =
  | { kind: "profile"; userId: string }
  | { kind: "post"; postId: string };

/** 줄을 누르면 열 곳. 팔로우는 보낸 사람 프로필, 댓글과 좋아요는 그 게시물 상세다 */
export function socialNotificationTarget(
  notification: Pick<SocialNotification, "kind" | "actorId" | "postId">,
): SocialNotificationTarget {
  if (notification.kind !== "follow" && notification.postId) {
    return { kind: "post", postId: notification.postId };
  }
  return { kind: "profile", userId: notification.actorId };
}
