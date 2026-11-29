import type { SqlClient } from "../db/sql-client.ts";
import type { PurchaseRecord, PurchaseSource } from "../purchase/ports.ts";

interface FakeRow {
  store_transaction_id: string;
  product_id: string;
  is_sandbox: boolean;
  purchased_at: Date;
}

/**
 * 개발과 e2e 의 구매 목록. `dev_fake_purchases` 에서 보일 시각이 지난 줄을 읽는다.
 * API 와 worker 가 같은 기록을 봐야 해서 메모리가 아니라 DB 에 둔다. NUNO_DEV_ROUTES=1 일 때만 쓴다.
 */
export function createFakePurchaseSource(db: SqlClient): PurchaseSource {
  return {
    async purchasesOf(appUserId: string, now: Date): Promise<PurchaseRecord[]> {
      const rows = await db.query<FakeRow>(
        `SELECT store_transaction_id, product_id, is_sandbox, purchased_at
         FROM dev_fake_purchases WHERE user_id = $1 AND visible_at <= $2 ORDER BY purchased_at`,
        [appUserId, now],
      );
      return rows.map((row) => ({
        storeTransactionId: row.store_transaction_id,
        productId: row.product_id,
        store: "app_store",
        isSandbox: row.is_sandbox,
        purchasedAt: row.purchased_at,
      }));
    },
  };
}
