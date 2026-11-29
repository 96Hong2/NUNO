import type { SqlClient } from "../db/sql-client.ts";
import type { PurchaseSource } from "./ports.ts";
import { reconcilePurchases } from "./reconcile.ts";

export interface PurchaseWorkerDeps {
  db: SqlClient;
  source: PurchaseSource | null;
  now: () => Date;
}

/** 한 바퀴에 다시 대조할 사용자 상한. 남은 사용자는 다음 바퀴가 이어서 한다. */
export const RECONCILE_USERS_PER_SWEEP = 50;

/**
 * 하루 대조. 7일 안에 결제 창을 열었고 24시간 안에 대조하지 않은 사용자를 한 명씩 다시 대조한다.
 * 웹훅이 빠진 결제의 골드가 앱을 열지 않아도 들어온다. 한 사용자의 대조가 실패해도 다음 사용자로 넘어간다.
 * 대조한 사용자 수를 돌려준다.
 */
export async function reconcileRecentPurchasers(deps: PurchaseWorkerDeps): Promise<number> {
  const { db, source, now } = deps;
  if (!source) return 0;
  let done = 0;
  for (let i = 0; i < RECONCILE_USERS_PER_SWEEP; i += 1) {
    const at = now();
    const [row] = await db.query<{ user_id: string | null }>(
      "SELECT nuno_next_purchase_reconcile($1) AS user_id",
      [at],
    );
    if (!row?.user_id) break;
    try {
      await reconcilePurchases(db, source, row.user_id, at);
      done += 1;
    } catch (caught) {
      console.error("하루 대조 실패", caught instanceof Error ? caught.message : caught);
    }
  }
  return done;
}
