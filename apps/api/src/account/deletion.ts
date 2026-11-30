import type { SqlClient } from "../db/sql-client.ts";

export interface DeletionRequested {
  /** 이 시각이 지나면 다시 로그인해도 취소되지 않고 예약 작업이 확정한다. */
  deletionDueAt: string;
  /** 신청과 함께 실패로 끝내고 골드를 푼 접수 대기 작업 수. */
  releasedJobs: number;
}

/**
 * 「계정 삭제 신청」. DB 함수가 한 트랜잭션에서 상태와 기한 적기, 세션 철회, 푸시 기기 지우기,
 * 접수 대기 작업 풀기, 결과 숨기기를 한다. 쓰는 중인 계정이 아니면 null.
 */
export async function requestAccountDeletion(
  db: SqlClient,
  userId: string,
  now: Date,
): Promise<DeletionRequested | null> {
  const [row] = await db.query<{
    deletion_due_at: Date | null;
    released_jobs: number;
    error_code: string | null;
  }>(
    "SELECT deletion_due_at, released_jobs, error_code FROM nuno_request_account_deletion($1, $2)",
    [userId, now],
  );
  if (!row || row.error_code || !row.deletion_due_at) return null;
  return { deletionDueAt: row.deletion_due_at.toISOString(), releasedJobs: row.released_jobs };
}

export interface DeletionPreview {
  /** 유상 골드 잔액. 환불로 음수일 수 있다. 화면은 0 이하면 「충전한 골드 N」 줄을 숨긴다. */
  paidBalance: number;
}

export async function deletionPreview(db: SqlClient, userId: string): Promise<DeletionPreview> {
  const [row] = await db.query<{ balance: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS balance
     FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
     WHERE a.user_id = $1 AND a.kind = 'paid_gold'`,
    [userId],
  );
  return { paidBalance: row?.balance ?? 0 };
}
