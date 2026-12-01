import type { Migration, SqlExecutor } from "@nuno/device-db";

/**
 * 공유 전 안내를 본 시각 표. 줄은 많아야 하나다. 안내 화면을 여는 순간 적고, 이 기기에서는 다시 열지 않는다.
 * 계정과 묶지 않는다. 안내는 기기를 쓰는 사람에게 한 번 보이면 된다.
 */
export const createShareNoticeTable: Omit<Migration, "version"> = {
  name: "create-share-notice",
  async up(tx) {
    await tx.exec(`CREATE TABLE share_notice (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      seen_at TEXT NOT NULL
    )`);
  },
};

export async function hasSeenShareNotice(db: SqlExecutor): Promise<boolean> {
  const rows = await db.all<{ id: number }>("SELECT id FROM share_notice");
  return rows.length > 0;
}

/** 안내를 봤다고 적는다. 이미 적었으면 처음 본 시각을 그대로 둔다 */
export async function markShareNoticeSeen(db: SqlExecutor, now: string): Promise<void> {
  await db.run("INSERT OR IGNORE INTO share_notice (id, seen_at) VALUES (1, ?)", [now]);
}
