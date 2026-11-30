import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { isPastRetention } from "./result-retention.ts";

export interface NotificationDeps {
  db: SqlClient;
  now: () => Date;
}

/** 알림 목록이 거슬러 보는 날 수. 저장하지 않은 결과의 보관 기간과 같다 */
export const NOTIFICATION_DAYS = 30;
/** 알림 목록 한 번에 주는 줄 수 */
export const NOTIFICATION_LIMIT = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 완성 룩 완료, 골드를 돌려받은 실패, 무료 장을 돌려받은 실패 */
type NotificationKind = "look_ready" | "refund_gold" | "refund_trial";

interface NotificationRow {
  id: string;
  status: "succeeded" | "failed";
  payment_kind: "trial" | "gold";
  finished_at: Date;
  result_id: string | null;
  storage_state: string | null;
  delete_due_at: Date | null;
  hold_amount: number | null;
}

// 끝난 작업만 고른다. 숨긴 결과의 작업은 빼고, 실패는 묶음을 돌려준 것만 알린다.
// 결과 파일이 지워진 성공은 남기고 resultGone 으로 알린다.
const NOTIFICATIONS = `
  SELECT j.id, j.status, j.payment_kind, j.finished_at, r.id AS result_id, r.storage_state,
         r.delete_due_at, h.amount AS hold_amount
  FROM generation_jobs j
  LEFT JOIN generation_results r ON r.job_id = j.id
  LEFT JOIN gold_holds h ON h.ref_kind = 'generation_job' AND h.ref_id = j.id
  WHERE j.user_id = $1
    AND j.finished_at IS NOT NULL
    AND j.finished_at > $2
    AND j.finished_at <= $3
    AND r.hidden_at IS NULL
    AND (j.status = 'succeeded' OR (j.status = 'failed' AND h.status = 'released'))
  ORDER BY j.finished_at DESC, j.id DESC
  LIMIT ${NOTIFICATION_LIMIT}`;

function kindOf(row: NotificationRow): NotificationKind {
  if (row.status === "succeeded") return "look_ready";
  return row.payment_kind === "gold" ? "refund_gold" : "refund_trial";
}

/** 알림 목록. 따로 표를 두지 않고 그 사용자의 끝난 작업으로 만든다. 읽음 표시는 기기에 둔다 */
export function notificationRoutes({ db, now }: NotificationDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.get("/v1/notifications", requireUser(db, now), async (c) => {
    const at = now();
    const since = new Date(at.getTime() - NOTIFICATION_DAYS * DAY_MS);
    const rows = await db.query<NotificationRow>(NOTIFICATIONS, [c.get("userId"), since, at]);
    return c.json({
      notifications: rows.map((row) => {
        const kind = kindOf(row);
        return {
          id: row.id,
          jobId: row.id,
          kind,
          amount: kind === "refund_gold" ? (row.hold_amount ?? 0) : null,
          finishedAt: row.finished_at.toISOString(),
          resultGone:
            kind === "look_ready" &&
            (row.result_id === null ||
              row.storage_state === "deleted" ||
              (row.storage_state === "gen30" && isPastRetention(row.delete_due_at, at))),
        };
      }),
    });
  });

  return routes;
}
