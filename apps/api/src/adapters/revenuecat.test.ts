import { describe, expect, it } from "vitest";
import { toPurchaseRecords } from "./revenuecat.ts";

describe("RevenueCat 구매 목록 변환", () => {
  it("스토어 거래 ID 와 샌드박스 여부가 분명한 구매만 넣는다", () => {
    const records = toPurchaseRecords({
      subscriber: {
        non_subscriptions: {
          gold_50: [
            {
              store_transaction_id: "1000",
              is_sandbox: false,
              purchase_date: "2026-06-01T00:00:00Z",
              store: "app_store",
            },
            {
              store_transaction_id: 2000,
              is_sandbox: true,
              purchase_date: "2026-06-01T00:00:00Z",
              store: "app_store",
            },
            { id: "rc-only", is_sandbox: false, store: "app_store" },
            { store_transaction_id: "3000", store: "app_store" },
            { store_transaction_id: "4000", is_sandbox: "true", store: "app_store" },
          ],
        },
      },
    });
    expect(records.map((row) => [row.storeTransactionId, row.isSandbox])).toEqual([
      ["1000", false],
      ["2000", true],
    ]);
    expect(records[0]?.purchasedAt.toISOString()).toBe("2026-06-01T00:00:00.000Z");
  });

  it("구매가 없으면 빈 목록이다", () => {
    expect(toPurchaseRecords({})).toEqual([]);
  });
});
