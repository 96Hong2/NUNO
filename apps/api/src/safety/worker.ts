import type { SqlClient } from "../db/sql-client.ts";
import type { OperatorAlert } from "./ports.ts";

export interface SafetyWorkerDeps {
  db: SqlClient;
  now: () => Date;
  alerts: OperatorAlert;
}

/** 신고 밀림이 끄는 스위치의 운영자 알림 이름. 게시물과 댓글 신고는 피드를, 결과 신고는 공유 링크 만들기를 끈다 */
const SWITCH_NAMES: Record<string, string> = {
  create_share_link: "「공유 링크 만들기」",
  feed_posts: "「피드와 게시물」",
};

/** 한 바퀴에 알리는 밀린 신고 상한. 남은 신고는 다음 바퀴가 이어서 한다. */
export const ESCALATIONS_PER_SWEEP = 100;

/**
 * 신고 밀림. 운영자가 24시간 넘게 처리하지 않은 신고마다 운영자에게 알리고 대상에 맞는 스위치를 끈다.
 * DB 함수가 알린 시각을 먼저 적으므로 다시 돌려도 같은 신고를 두 번 알리지 않는다. 알린 신고 수를 돌려준다.
 */
export async function escalateOverdueReports(deps: SafetyWorkerDeps): Promise<number> {
  const { db, now, alerts } = deps;
  let done = 0;
  for (let i = 0; i < ESCALATIONS_PER_SWEEP; i += 1) {
    const [row] = await db.query<{ escalated_report: string; turned_off: boolean; switch_key: string }>(
      "SELECT * FROM nuno_escalate_next_report($1)",
      [now()],
    );
    if (!row) break;
    await alerts.send({
      kind: "report_overdue",
      ref: row.escalated_report,
      message: row.turned_off
        ? `24시간 넘게 처리하지 않은 신고가 있어 ${SWITCH_NAMES[row.switch_key] ?? row.switch_key} 를 껐어요`
        : "24시간 넘게 처리하지 않은 신고가 있어요",
    });
    done += 1;
  }
  return done;
}
