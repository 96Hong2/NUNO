import type { PurchaseRecord, PurchaseSource } from "../purchase/ports.ts";

const API_URL = "https://api.revenuecat.com/v1/subscribers/";
const TIMEOUT_MS = 10_000;

interface NonSubscription {
  id?: unknown;
  store_transaction_id?: unknown;
  is_sandbox?: unknown;
  purchase_date?: unknown;
  store?: unknown;
}

export interface SubscriberBody {
  subscriber?: { non_subscriptions?: Record<string, NonSubscription[]> };
}

/**
 * RevenueCat V1 고객 조회 응답의 `non_subscriptions`(소모성 상품 구매)를 구매 목록으로 바꾼다.
 * 대조 키는 스토어 거래 ID 다. 그 값이 없거나 샌드박스 여부가 참, 거짓으로 오지 않은 구매는 건너뛴다.
 * 샌드박스 여부를 모르는 구매를 운영 구매로 넣으면 유상 골드가 생기므로 막는 쪽으로 둔다.
 */
export function toPurchaseRecords(body: SubscriberBody): PurchaseRecord[] {
  const records: PurchaseRecord[] = [];
  for (const [productId, items] of Object.entries(body.subscriber?.non_subscriptions ?? {})) {
    for (const item of items) {
      const transactionId = item.store_transaction_id;
      if (typeof transactionId !== "string" && typeof transactionId !== "number") {
        console.warn(`RevenueCat 구매에 스토어 거래 ID 가 없다(상품 ${productId})`);
        continue;
      }
      if (typeof item.is_sandbox !== "boolean") {
        console.warn(`RevenueCat 구매에 is_sandbox 가 없다(상품 ${productId})`);
        continue;
      }
      records.push({
        storeTransactionId: String(transactionId),
        productId,
        store: typeof item.store === "string" ? item.store : "unknown",
        isSandbox: item.is_sandbox,
        purchasedAt: new Date(typeof item.purchase_date === "string" ? item.purchase_date : 0),
      });
    }
  }
  return records;
}

/**
 * RevenueCat 고객 조회로 구매 목록을 읽는다.
 * 샌드박스 구매 한 건으로 store_transaction_id 가 오는지 확인하기 전에는 출시 서버의 충전 스위치를 켜지 않는다.
 */
export function createRevenueCatSource(secretKey: string): PurchaseSource {
  return {
    async purchasesOf(appUserId: string): Promise<PurchaseRecord[]> {
      const response = await fetch(`${API_URL}${encodeURIComponent(appUserId)}`, {
        headers: { Authorization: `Bearer ${secretKey}`, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`RevenueCat 고객 조회 ${response.status}`);
      return toPurchaseRecords((await response.json()) as SubscriberBody);
    },
  };
}
