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

const LIKE_GROUP_ID = /^like:([^:]+):[^:]+$/;

/** 좋아요 묶음 알림 ID(`like:<게시물>:<가장 최근 알림>`)면 게시물 ID, 아니면 null 이다 */
export function likeGroupPostId(id: string): string | null {
  return LIKE_GROUP_ID.exec(id)?.[1] ?? null;
}

/**
 * 받은 소셜 알림 가운데 읽음으로 볼 ID. 읽음 줄의 `finishedAt` 은 읽을 때 그 줄의 시각(묶음이면 가장 최근 좋아요 시각)이다.
 * 팔로우와 댓글은 ID 가 읽음 줄에 있을 때만 읽음이다.
 * 좋아요 묶음은 ID 가 있거나, 같은 게시물의 좋아요 묶음 읽음 줄 가운데 가장 늦은 시각이 지금 묶음 시각 이상이면 읽음이다.
 * 그래서 읽은 뒤 가장 최근 좋아요가 취소되거나 걸러져 묶음 ID 가 바뀌어도 읽음으로 남고, 새 좋아요가 오면 안 읽음이 된다.
 */
export function readSocialNotificationIds(
  notifications: readonly Pick<SocialNotification, "id" | "kind" | "postId" | "createdAt">[],
  reads: readonly { id: string; finishedAt: string }[],
): Set<string> {
  const readIds = new Set(reads.map((read) => read.id));
  const latestReadByPost = new Map<string, number>();
  for (const read of reads) {
    const postId = likeGroupPostId(read.id);
    const time = Date.parse(read.finishedAt);
    if (!postId || Number.isNaN(time)) continue;
    latestReadByPost.set(postId, Math.max(time, latestReadByPost.get(postId) ?? time));
  }
  const result = new Set<string>();
  for (const notification of notifications) {
    if (readIds.has(notification.id)) {
      result.add(notification.id);
      continue;
    }
    if (notification.kind !== "like") continue;
    const postId = likeGroupPostId(notification.id);
    const readUpTo = postId ? latestReadByPost.get(postId) : undefined;
    if (readUpTo !== undefined && readUpTo >= Date.parse(notification.createdAt)) result.add(notification.id);
  }
  return result;
}
