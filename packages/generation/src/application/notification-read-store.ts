import type { Migration, SqlDatabase, SqlExecutor } from "@nuno/device-db";

/**
 * 읽은 알림 표를 만드는 옮기기 단계. 알림은 서버가 끝난 작업으로 만들고, 읽음 표시만 기기에 둔다.
 * 알림 ID 는 작업 ID 다. 정리 기준으로 그 알림의 끝난 시각을 함께 둔다. 로그아웃과 계정 바꾸기 때 모두 지운다.
 */
export const createNotificationReadTable: Omit<Migration, "version"> = {
  name: "create-notification-reads",
  async up(tx) {
    await tx.exec(`CREATE TABLE notification_reads (
      notification_id TEXT PRIMARY KEY,
      finished_at TEXT NOT NULL,
      read_at TEXT NOT NULL
    )`);
  },
};

export async function listReadNotificationIds(db: SqlExecutor): Promise<Set<string>> {
  const rows = await db.all<{ notification_id: string }>(
    "SELECT notification_id FROM notification_reads",
  );
  return new Set(rows.map((row) => row.notification_id));
}

/** 읽음 줄을 ID 와 읽을 때 적은 그 줄의 시각으로 준다(소셜 좋아요 묶음의 읽음 판정에 쓴다) */
export async function listNotificationReads(
  db: SqlExecutor,
): Promise<{ id: string; finishedAt: string }[]> {
  const rows = await db.all<{ notification_id: string; finished_at: string }>(
    "SELECT notification_id, finished_at FROM notification_reads",
  );
  return rows.map((row) => ({ id: row.notification_id, finishedAt: row.finished_at }));
}

/** 알림을 읽었다고 적는다. 이미 읽은 알림의 줄은 바꾸지 않는다 */
export async function markNotificationsRead(
  db: SqlDatabase,
  notifications: readonly { id: string; finishedAt: string }[],
  now: string,
): Promise<void> {
  if (notifications.length === 0) return;
  await db.transaction(async (tx) => {
    for (const notification of notifications) {
      await tx.run(
        "INSERT OR IGNORE INTO notification_reads (notification_id, finished_at, read_at) VALUES (?, ?, ?)",
        [notification.id, notification.finishedAt, now],
      );
    }
  });
}

/**
 * 서버 목록이 거슬러 보는 기간(끝난 시각 기준) 밖으로 나간 알림의 읽음 표시만 지운다.
 * 목록 상한에 밀려 잠시 빠진 알림은 기간 안이라 읽음 표시가 남는다.
 * `since` 는 그 기간의 시작 시각(ISO 문자열)이고, 끝난 시각이 그보다 이른 줄을 지운다.
 */
export async function pruneNotificationReads(db: SqlExecutor, since: string): Promise<void> {
  await db.run("DELETE FROM notification_reads WHERE finished_at < ?", [since]);
}

/** 로그아웃과 계정 바꾸기: 이 기기의 읽음 표시를 모두 지운다 */
export async function deleteAllNotificationReads(db: SqlExecutor): Promise<void> {
  await db.run("DELETE FROM notification_reads");
}
