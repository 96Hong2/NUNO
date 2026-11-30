import { toKstDateString } from "@nuno/clock";

/** 완성 룩 완료, 골드를 돌려받은 실패, 무료 장을 돌려받은 실패 */
export type NotificationKind = "look_ready" | "refund_gold" | "refund_trial";

/** 알림 목록 한 줄. 서버 `GET /v1/notifications` 가 준 값이다 */
export interface LookNotification {
  id: string;
  jobId: string;
  kind: NotificationKind;
  /** 돌려준 골드. 골드 실패에만 있다 */
  amount: number | null;
  finishedAt: string;
  /** 결과 사진이 지워진 성공 알림 */
  resultGone: boolean;
}

export const NOTIFICATIONS_EMPTY = "새 알림이 오면 여기에 보여요";
export const RESULT_GONE_NOTICE = "사진이 삭제된 완성 룩이에요";

/** 서버 알림 목록이 거슬러 보는 날 수(끝난 시각 기준). 서버 `NOTIFICATION_DAYS` 와 같다 */
export const NOTIFICATION_DAYS = 30;

/** 알림 줄 글자 */
export function notificationText(notification: Pick<LookNotification, "kind" | "amount">): string {
  switch (notification.kind) {
    case "look_ready":
      return "완성 룩이 다 됐어요. 눌러서 보기";
    case "refund_gold":
      return `완성 룩을 만들지 못해 ${notification.amount ?? 0}골드를 돌려드렸어요`;
    case "refund_trial":
      return "완성 룩을 만들지 못해 무료 1장을 돌려드렸어요";
  }
}

/** 알림을 눌렀을 때 갈 곳. 성공은 결과 화면, 골드 실패는 「내 골드」, 무료 장 실패는 그 작업의 실패 화면이다 */
export type NotificationTarget =
  { kind: "job"; jobId: string } | { kind: "gold" } | { kind: "notice"; message: string };

export function notificationTarget(
  notification: Pick<LookNotification, "kind" | "jobId" | "resultGone">,
): NotificationTarget {
  if (notification.kind === "refund_gold") return { kind: "gold" };
  if (notification.kind === "look_ready" && notification.resultGone) {
    return { kind: "notice", message: RESULT_GONE_NOTICE };
  }
  return { kind: "job", jobId: notification.jobId };
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** 알림 목록 기간의 시작 시각. 끝난 시각이 이보다 이른 알림은 목록에 다시 오지 않아 읽음 표시를 지워도 된다 */
export function notificationWindowStart(now: Date): string {
  return new Date(now.getTime() - NOTIFICATION_DAYS * DAY_MS).toISOString();
}

/**
 * 알림 시각 표기. 1분 안은 「방금」, 1시간 안은 「N분 전」, 한국 날짜로 오늘이면 「N시간 전」,
 * 어제면 「어제」, 그 앞은 「M월 D일」 이다. 기기 시계가 서버보다 늦어 미래 시각이면 「방금」 이다.
 */
export function notificationTimeLabel(at: string, now: Date): string {
  const time = new Date(at);
  const elapsed = now.getTime() - time.getTime();
  if (elapsed < MINUTE_MS) return "방금";
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)}분 전`;
  const day = toKstDateString(time);
  if (day === toKstDateString(now)) return `${Math.floor(elapsed / HOUR_MS)}시간 전`;
  if (day === toKstDateString(new Date(now.getTime() - DAY_MS))) return "어제";
  const [, month = "1", date = "1"] = day.split("-");
  return `${Number(month)}월 ${Number(date)}일`;
}

/** 읽지 않은 알림이 하나라도 있는지. 종 버튼의 점을 정한다 */
export function hasUnreadNotification(
  notifications: readonly Pick<LookNotification, "id">[],
  readIds: ReadonlySet<string>,
): boolean {
  return notifications.some((notification) => !readIds.has(notification.id));
}
