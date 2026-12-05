import {
  hasUnreadNotification,
  listReadNotificationIds,
  markNotificationsRead,
  notificationText,
  notificationWindowStart,
  pruneNotificationReads,
  type LookNotification,
} from "@nuno/generation";
import {
  socialNotificationText,
  type SocialNotification,
  type SocialNotificationKind,
} from "@nuno/social";
import { apiRequest } from "../adapters/api-client";
import { systemClock } from "../adapters/system-clock";
import { canUseFeed, forgetSession, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import { UNNAMED_USER } from "./safety";

// 알림 목록: 서버가 끝난 작업으로 만든 목록에 기기의 읽음 표시를 붙인다.
// 2차 출시 범위에서 피드가 열렸으면 소셜 알림 목록을 함께 받아 시각 최근 순으로 합친다.
// 가입 전에는 서버를 부르지 않는다.

export type NotificationsLoad =
  | { kind: "signedOut" }
  | { kind: "ready"; notifications: LookNotification[]; readIds: ReadonlySet<string> }
  | { kind: "failed" };

/** 2차 알림 목록 한 줄. 완성 룩 알림과 소셜 알림을 같은 꼴로 그린다 */
export interface NotificationEntry {
  id: string;
  /** 정렬과 읽음 표시 기한에 쓰는 시각(끝난 시각, 알림 시각) */
  at: string;
  /** 소셜 알림 종류. 완성 룩 알림은 null 이라 칩을 고르면 빠진다 */
  chip: SocialNotificationKind | null;
  text: string;
  /** 얼굴 원에 첫 글자를 쓸 이름. null 이면 빈 원이다(시스템 알림, 이름 없는 사용자) */
  avatarName: string | null;
  look: LookNotification | null;
  social: SocialNotification | null;
}

export type NotificationScreenLoad =
  | { version: "first"; load: NotificationsLoad }
  | {
      version: "second";
      load:
        | { kind: "ready"; entries: NotificationEntry[]; readIds: ReadonlySet<string> }
        | { kind: "failed" }
        | { kind: "signedOut" };
    };

const lookEntry = (look: LookNotification): NotificationEntry => ({
  id: look.id,
  at: look.finishedAt,
  chip: null,
  text: notificationText(look),
  avatarName: null,
  look,
  social: null,
});

const socialEntry = (social: SocialNotification): NotificationEntry => ({
  id: social.id,
  at: social.createdAt,
  chip: social.kind,
  text: socialNotificationText(social, UNNAMED_USER),
  avatarName: social.actorName?.trim() ? social.actorName : null,
  look: null,
  social,
});

/** 두 목록을 시각 최근 순으로 합친다. 같은 시각이면 소셜 알림이 먼저다 */
export function mergeNotificationEntries(
  looks: readonly LookNotification[],
  socials: readonly SocialNotification[],
): NotificationEntry[] {
  const entries = [...socials.map(socialEntry), ...looks.map(lookEntry)];
  return entries
    .map((entry, index) => ({ entry, index, time: Date.parse(entry.at) }))
    .sort((a, b) => b.time - a.time || a.index - b.index)
    .map(({ entry }) => entry);
}

/** 고른 칩의 소셜 알림만 남긴다. 칩을 고르지 않았으면 모두다 */
export function filterNotificationEntries(
  entries: readonly NotificationEntry[],
  chip: SocialNotificationKind | null,
): NotificationEntry[] {
  return chip ? entries.filter((entry) => entry.chip === chip) : [...entries];
}

async function loadSocialNotifications(token: string): Promise<SocialNotification[]> {
  const result = await apiRequest<{ notifications: SocialNotification[] }>(
    "/v1/social-notifications",
    { token },
  );
  // 소셜 목록을 읽지 못하면(망 오류, 스위치 꺼짐) 완성 룩 알림만 보인다.
  return result.ok ? result.data.notifications : [];
}

/**
 * 알림 화면이 그릴 판과 목록. 피드가 열린 2차 출시 범위면 소셜 알림을 합친 2차 목록이고,
 * 아니면 1차 목록 그대로이며 소셜 알림 주소를 부르지 않는다.
 */
export async function loadNotificationScreen(): Promise<NotificationScreenLoad> {
  if (!(await canUseFeed())) return { version: "first", load: await loadNotifications() };
  const token = await sessionToken();
  if (!token) return { version: "second", load: { kind: "signedOut" } };
  const [looks, socials] = await Promise.all([loadNotifications(), loadSocialNotifications(token)]);
  if (looks.kind !== "ready") return { version: "second", load: looks };
  return {
    version: "second",
    load: {
      kind: "ready",
      entries: mergeNotificationEntries(looks.notifications, socials),
      readIds: looks.readIds,
    },
  };
}

export async function loadNotifications(): Promise<NotificationsLoad> {
  const token = await sessionToken();
  if (!token) return { kind: "signedOut" };
  const result = await apiRequest<{ notifications: LookNotification[] }>("/v1/notifications", {
    token,
  });
  if (!result.ok) {
    if (result.status === 401) {
      await forgetSession();
      return { kind: "signedOut" };
    }
    return { kind: "failed" };
  }
  const notifications = result.data.notifications;
  try {
    const { db } = await getDeviceDb();
    await pruneNotificationReads(db, notificationWindowStart(systemClock.now()));
    return { kind: "ready", notifications, readIds: await listReadNotificationIds(db) };
  } catch {
    // 기기 표를 읽지 못하면 모두 읽지 않은 것으로 보인다. 목록은 그대로 보여 준다.
    return { kind: "ready", notifications, readIds: new Set() };
  }
}

/** 알림을 읽었다고 적는다(알림 한 줄을 눌렀을 때와 「모두 읽음」). 적지 못하면 false 다 */
export async function markRead(
  notifications: readonly Pick<LookNotification, "id" | "finishedAt">[],
): Promise<boolean> {
  try {
    const { db } = await getDeviceDb();
    await markNotificationsRead(db, notifications, systemClock.now().toISOString());
    return true;
  } catch {
    return false;
  }
}

/** 홈 종 버튼의 점. 가입 전이거나 목록을 읽지 못하면 점을 달지 않는다 */
export async function hasUnreadNotifications(): Promise<boolean> {
  const screen = await loadNotificationScreen();
  if (screen.version === "first") {
    const { load } = screen;
    return load.kind === "ready" && hasUnreadNotification(load.notifications, load.readIds);
  }
  const { load } = screen;
  return load.kind === "ready" && hasUnreadNotification(load.entries, load.readIds);
}

/** 시각 표기의 기준 시각 */
export function notificationNow(): Date {
  return systemClock.now();
}
