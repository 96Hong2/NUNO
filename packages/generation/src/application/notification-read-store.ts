import type { Migration, SqlDatabase, SqlExecutor } from "@nuno/device-db";

/**
 * 읽은 알림 표를 만드는 옮기기 단계. 알림은 서버가 끝난 작업으로 만들고, 읽음 표시만 기기에 둔다.
 * 알림 ID 는 작업 ID 다. 로그아웃과 계정 바꾸기 때 모두 지운다.
 */
export const createNotificationReadTable: Omit<Migration, "version"> = {
  name: "create-notification-reads",
  async up(tx) {
    await tx.exec(`CREATE TABLE notification_reads (
      notification_id TEXT PRIMARY KEY,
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

/** 알림을 읽었다고 적는다. 이미 읽은 알림의 시각은 바꾸지 않는다 */
export async function markNotificationsRead(
  db: SqlDatabase,
  ids: readonly string[],
  now: string,
): Promise<void> {
  if (ids.length === 0) return;
  await db.transaction(async (tx) => {
    for (const id of ids) {
      await tx.run(
        "INSERT OR IGNORE INTO notification_reads (notification_id, read_at) VALUES (?, ?)",
        [id, now],
      );
    }
  });
}

/**
 * 서버 목록에서 빠진 알림(30일이 지났거나 숨긴 결과)의 읽음 표시를 지운다.
 * 표가 서버 목록 크기를 넘어 자라지 않는다.
 */
export async function keepNotificationReads(
  db: SqlDatabase,
  listedIds: readonly string[],
): Promise<void> {
  const listed = new Set(listedIds);
  const stale = [...(await listReadNotificationIds(db))].filter((id) => !listed.has(id));
  if (stale.length === 0) return;
  await db.transaction(async (tx) => {
    for (const id of stale) {
      await tx.run("DELETE FROM notification_reads WHERE notification_id = ?", [id]);
    }
  });
}

/** 로그아웃과 계정 바꾸기: 이 기기의 읽음 표시를 모두 지운다 */
export async function deleteAllNotificationReads(db: SqlExecutor): Promise<void> {
  await db.run("DELETE FROM notification_reads");
}
