import type { SqlClient } from "../db/sql-client.ts";
import type { PurchaseSource } from "./ports.ts";
import { goldOfProduct } from "./products.ts";

export interface ReconcileResult {
  /** 이번 대조로 새로 들어간 골드. */
  granted: number;
  /** 찾는 거래 ID 가 아직 구매 목록에 없다. 앱은 잠시 뒤 다시 부른다. */
  pending: boolean;
  /** 찾는 거래가 다른 계정의 영수증이다. */
  ownedByOther: boolean;
  /** 샌드박스 골드 상한에 걸려 넣지 못한 구매가 있다. */
  sandboxLimit: boolean;
}

interface GrantRow {
  granted: number;
  result: string;
}

/**
 * 세션 사용자의 구매 목록을 영수증과 원장에 맞춘다. transactionId 를 주면 그 거래만 본다.
 * 사용자 ID 는 세션에서 얻은 값만 받는다. 다른 계정의 거래 ID 를 줘도 그 사용자 목록에 없으면 아무것도 넣지 않는다.
 */
export async function reconcilePurchases(
  db: SqlClient,
  source: PurchaseSource,
  userId: string,
  now: Date,
  transactionId?: string,
): Promise<ReconcileResult> {
  const purchases = await source.purchasesOf(userId, now);
  const targets =
    transactionId === undefined
      ? purchases
      : purchases.filter((purchase) => purchase.storeTransactionId === transactionId);
  let granted = 0;
  let ownedByOther = false;
  let sandboxLimit = false;
  for (const purchase of targets) {
    const [row] = await db.query<GrantRow>(
      "SELECT granted, result FROM nuno_iap_grant($1, $2, $3, $4, $5, $6, $7, $8)",
      [
        userId,
        purchase.store,
        purchase.isSandbox ? "sandbox" : "production",
        purchase.storeTransactionId,
        purchase.productId,
        goldOfProduct(purchase.productId),
        purchase.purchasedAt,
        now,
      ],
    );
    granted += row?.granted ?? 0;
    if (row?.result === "owned_by_other") ownedByOther = true;
    if (row?.result === "sandbox_limit") {
      sandboxLimit = true;
      console.warn(`샌드박스 골드 상한에 걸려 넣지 못했다(거래 ${purchase.storeTransactionId})`);
    }
  }
  return {
    granted,
    pending: transactionId !== undefined && targets.length === 0,
    ownedByOther,
    sandboxLimit,
  };
}
