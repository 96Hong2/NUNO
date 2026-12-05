import type { Migration, SqlExecutor } from "@nuno/device-db";

/**
 * 트윈 마켓 장바구니 표. 결제 전 메모라 기기에 두고 계정과 묶지 않는다. 가입 전에도 담을 수 있다.
 * 같은 상품은 한 줄이다. 줄 순서는 담은 시각이다.
 */
export const createMarketCartTable: Omit<Migration, "version"> = {
  name: "create-market-cart",
  async up(tx) {
    await tx.exec(`CREATE TABLE market_cart (
      item_id TEXT PRIMARY KEY,
      added_at TEXT NOT NULL
    )`);
  },
};

/** 담은 상품 ID. 먼저 담은 것이 앞이다 */
export async function listCartItems(db: SqlExecutor): Promise<string[]> {
  const rows = await db.all<{ item_id: string }>(
    "SELECT item_id FROM market_cart ORDER BY added_at, item_id",
  );
  return rows.map((row) => row.item_id);
}

/** 담는다. 이미 담았으면 처음 담은 시각을 그대로 둔다 */
export async function addCartItem(db: SqlExecutor, itemId: string, now: string): Promise<void> {
  await db.run("INSERT OR IGNORE INTO market_cart (item_id, added_at) VALUES (?, ?)", [
    itemId,
    now,
  ]);
}

export async function removeCartItems(db: SqlExecutor, itemIds: readonly string[]): Promise<void> {
  for (const id of itemIds) await db.run("DELETE FROM market_cart WHERE item_id = ?", [id]);
}
