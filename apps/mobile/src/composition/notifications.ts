import {
  hasUnreadNotification,
  listReadNotificationIds,
  markNotificationsRead,
  notificationWindowStart,
  pruneNotificationReads,
  type LookNotification,
} from "@nuno/generation";
import { apiRequest } from "../adapters/api-client";
import { systemClock } from "../adapters/system-clock";
import { forgetSession, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";

// 알림 목록: 서버가 끝난 작업으로 만든 목록에 기기의 읽음 표시를 붙인다.
// 가입 전에는 서버를 부르지 않는다.

export type NotificationsLoad =
  | { kind: "signedOut" }
  | { kind: "ready"; notifications: LookNotification[]; readIds: ReadonlySet<string> }
  | { kind: "failed" };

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
  const load = await loadNotifications();
  return load.kind === "ready" && hasUnreadNotification(load.notifications, load.readIds);
}

/** 시각 표기의 기준 시각 */
export function notificationNow(): Date {
  return systemClock.now();
}
