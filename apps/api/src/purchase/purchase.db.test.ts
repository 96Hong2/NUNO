import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createFakePurchaseSource } from "../adapters/fake-purchase-source.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import type { PurchaseRecord, PurchaseSource } from "./ports.ts";

// 실제 Postgres 에 붙는 시험. API 는 nuno_api 로 붙고, 잔액과 행 확인은 관리자로 한다.
// 구매 목록은 두 가지로 준다. 개발 서버와 같은 가짜 구매 기록(DB), 그리고 RevenueCat 자리에 두는 시험용 목록이다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl, 10);
const admin = openPostgres(adminUrl);
afterAll(async () => {
  await api.close();
  await admin.close();
});

// 구매 대조 시험은 2026 년을 쓴다(plan_T8 결정 6).
const NOW = new Date("2026-06-01T03:00:00Z");
const pgError = (error: unknown) => (error as { code?: string }).code;

/** RevenueCat 자리에 두는 구매 목록. 사용자마다 시험이 정한 구매를 돌려준다. */
function listSource(): PurchaseSource & { set(userId: string, records: PurchaseRecord[]): void } {
  const lists = new Map<string, PurchaseRecord[]>();
  return {
    set: (userId, records) => lists.set(userId, records),
    purchasesOf: (userId) => Promise.resolve(lists.get(userId) ?? []),
  };
}

const listed = listSource();
const app = createApp(api, { devRoutes: true, now: () => NOW, purchases: listed });
const fakeApp = createApp(api, {
  devRoutes: true,
  now: () => NOW,
  purchases: createFakePurchaseSource(api),
});

async function devLogin(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

const post = (
  target: ReturnType<typeof createApp>,
  path: string,
  token: string | null,
  body: unknown,
) =>
  target.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

const reconcile = async (token: string, transactionId?: string, target = app) => {
  const response = await post(
    target,
    "/v1/purchases/reconcile",
    token,
    transactionId ? { transactionId } : {},
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { granted: number; pending: boolean; ownedByOther: boolean };
};

const production = (storeTransactionId: string, productId = "gold_50"): PurchaseRecord => ({
  storeTransactionId,
  productId,
  store: "app_store",
  isSandbox: false,
  purchasedAt: NOW,
});

async function balance(userId: string, kind: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n FROM gold_entries e JOIN gold_accounts a ON a.id = e.account_id
     WHERE a.user_id = $1 AND a.kind = $2`,
    [userId, kind],
  );
  return row?.n ?? 0;
}

async function systemBalance(kind: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n FROM gold_entries e JOIN gold_accounts a ON a.id = e.account_id
     WHERE a.user_id IS NULL AND a.kind = $1`,
    [kind],
  );
  return row?.n ?? 0;
}

/** 웹훅이 부를 환불 함수. 웹훅 주소는 다음 PR 에서 단다. */
async function refundEvent(userId: string | null, tx: string, event: "refund" | "refund_reversal") {
  const [row] = await api.query<{ granted: number; result: string }>(
    "SELECT granted, result FROM nuno_iap_refund($1, 'app_store', 'production', $2, 'gold_50', 50, $3, $4)",
    [userId, tx, event, NOW],
  );
  return row;
}

async function receiptTransactions(tx: string) {
  // 거래 시각이 모두 같아서, 멱등 키 끝의 영수증 판 번호로 적은 순서를 본다.
  return admin.query<{ id: string; kind: string; sum: number; lines: number }>(
    `SELECT t.id, t.kind, sum(e.amount)::int AS sum, count(e.id)::int AS lines
     FROM iap_receipts r JOIN gold_transactions t ON t.receipt_id = r.id JOIN gold_entries e ON e.transaction_id = t.id
     WHERE r.store_transaction_id = $1
     GROUP BY t.id, t.kind, t.idempotency_key
     ORDER BY split_part(t.idempotency_key, ':', 3)::int`,
    [tx],
  );
}

describe("구매 대조", () => {
  it("로그인하지 않으면 401 이고 영수증과 원장 행이 늘지 않는다", async () => {
    const before = await admin.query<{ r: number; t: number }>(
      "SELECT (SELECT count(*) FROM iap_receipts)::int AS r, (SELECT count(*) FROM gold_transactions)::int AS t",
    );
    expect((await post(app, "/v1/purchases/reconcile", null, {})).status).toBe(401);
    const after = await admin.query<{ r: number; t: number }>(
      "SELECT (SELECT count(*) FROM iap_receipts)::int AS r, (SELECT count(*) FROM gold_transactions)::int AS t",
    );
    expect(after).toEqual(before);
  });

  it("구매 목록 설정이 없으면 503 purchases_not_configured 다", async () => {
    const bare = createApp(api, { devRoutes: true, now: () => NOW });
    const { token } = await devLogin();
    const response = await post(bare, "/v1/purchases/reconcile", token, {});
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "purchases_not_configured" });
  });

  it("D22: 샌드박스 50골드는 무상 골드로만 들어가고 유상 잔액, revenue, purchase_clearing 은 그대로다", async () => {
    const { token, userId } = await devLogin();
    const before = {
      revenue: await systemBalance("revenue"),
      clearing: await systemBalance("purchase_clearing"),
    };
    const made = await post(fakeApp, "/v1/dev/fake-purchases", token, { productId: "gold_50" });
    expect(made.status).toBe(201);
    const { transactionId } = (await made.json()) as { transactionId: string };

    expect(await reconcile(token, transactionId, fakeApp)).toEqual({
      granted: 50,
      pending: false,
      ownedByOther: false,
    });
    expect(await balance(userId, "free_gold")).toBe(50);
    expect(await balance(userId, "paid_gold")).toBe(0);
    expect(await systemBalance("revenue")).toBe(before.revenue);
    expect(await systemBalance("purchase_clearing")).toBe(before.clearing);

    const gold = await app.request("/v1/gold", { headers: { Authorization: `Bearer ${token}` } });
    const summary = (await gold.json()) as {
      balance: number;
      entries: { label: string; amount: number }[];
    };
    expect(summary.balance).toBe(50);
    expect(summary.entries[0]).toMatchObject({ label: "충전", amount: 50 });
  });

  it("D3: 「구매 내역 복원」 을 두 번 불러도 골드가 한 번만 들어온다", async () => {
    const { token, userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    listed.set(userId, [production(tx)]);
    expect((await reconcile(token)).granted).toBe(50);
    expect((await reconcile(token)).granted).toBe(0);
    expect(await balance(userId, "paid_gold")).toBe(50);
  });

  it("같은 거래를 동시에 다섯 번 대조해도 영수증 하나, 충전 거래 하나다", async () => {
    const { token, userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    listed.set(userId, [production(tx, "gold_100")]);
    const results = await Promise.all(Array.from({ length: 5 }, () => reconcile(token, tx)));
    expect(results.reduce((sum, row) => sum + row.granted, 0)).toBe(100);
    expect(await balance(userId, "paid_gold")).toBe(100);
    const txs = await receiptTransactions(tx);
    expect(txs.map((row) => row.kind)).toEqual(["purchase"]);
  });

  it("D20: 다른 계정의 거래 ID 로 대조하면 골드가 들어가지 않는다", async () => {
    const a = await devLogin();
    const b = await devLogin();
    const tx = `rc-${randomUUID()}`;
    listed.set(a.userId, [production(tx)]);
    expect((await reconcile(a.token, tx)).granted).toBe(50);

    // B 의 목록에 없는 거래 ID 를 주면 찾지 못한 것으로 끝난다.
    expect(await reconcile(b.token, tx)).toEqual({
      granted: 0,
      pending: true,
      ownedByOther: false,
    });
    // RevenueCat 이 그 거래를 B 에게도 보여 줘도(계정 이동) 영수증 주인이 A 라 넣지 않는다.
    listed.set(b.userId, [production(tx)]);
    expect(await reconcile(b.token, tx)).toEqual({
      granted: 0,
      pending: false,
      ownedByOther: true,
    });
    expect(await balance(b.userId, "paid_gold")).toBe(0);
    expect(await balance(a.userId, "paid_gold")).toBe(50);
  });

  it("D20: 환불이 구매보다 먼저 와도, 구매 뒤 환불이 와도 최종 유상 잔액이 같다", async () => {
    const early = await devLogin();
    const earlyTx = `rc-${randomUUID()}`;
    expect(await refundEvent(early.userId, earlyTx, "refund")).toEqual({
      granted: 0,
      result: "settled",
    });
    listed.set(early.userId, [production(earlyTx)]);
    expect((await reconcile(early.token)).granted).toBe(0);

    const late = await devLogin();
    const lateTx = `rc-${randomUUID()}`;
    listed.set(late.userId, [production(lateTx)]);
    expect((await reconcile(late.token)).granted).toBe(50);
    expect(await refundEvent(null, lateTx, "refund")).toEqual({ granted: -50, result: "settled" });

    expect(await balance(early.userId, "paid_gold")).toBe(0);
    expect(await balance(late.userId, "paid_gold")).toBe(0);
  });

  it("D4, D19: 같은 환불이 두 번 와도 한 번만 빼고, 기존 원장 행은 그대로이며 거래마다 줄 합이 0 이다", async () => {
    const { token, userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    listed.set(userId, [production(tx)]);
    await reconcile(token);
    const purchaseRows = await admin.query(
      `SELECT e.* FROM gold_entries e JOIN gold_transactions t ON t.id = e.transaction_id
       JOIN iap_receipts r ON r.id = t.receipt_id WHERE r.store_transaction_id = $1 ORDER BY e.id`,
      [tx],
    );

    await refundEvent(null, tx, "refund");
    await refundEvent(null, tx, "refund");
    expect(await balance(userId, "paid_gold")).toBe(0);
    await refundEvent(null, tx, "refund_reversal");
    await refundEvent(null, tx, "refund_reversal");
    expect(await balance(userId, "paid_gold")).toBe(50);
    await refundEvent(null, tx, "refund");
    expect(await balance(userId, "paid_gold")).toBe(0);

    const txs = await receiptTransactions(tx);
    expect(txs.map((row) => row.kind)).toEqual(["purchase", "refund", "refund_reversal", "refund"]);
    expect(txs.every((row) => row.sum === 0 && row.lines === 2)).toBe(true);
    const stillThere = await admin.query(
      `SELECT e.* FROM gold_entries e WHERE e.id = ANY ($1::uuid[]) ORDER BY e.id`,
      [purchaseRows.map((row) => (row as { id: string }).id)],
    );
    expect(stillThere).toEqual(purchaseRows);
  });

  it("D20: 「환불, 구매, 환불 취소」 순서면 최종 유상 잔액이 상품 골드 수다", async () => {
    const { token, userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    await refundEvent(userId, tx, "refund");
    listed.set(userId, [production(tx)]);
    await reconcile(token);
    expect(await balance(userId, "paid_gold")).toBe(0);
    await refundEvent(null, tx, "refund_reversal");
    expect(await balance(userId, "paid_gold")).toBe(50);
  });

  it("모르는 상품과 다른 스토어의 구매는 영수증만 ignored 로 남기고 골드를 넣지 않는다", async () => {
    const { token, userId } = await devLogin();
    const unknown = `rc-${randomUUID()}`;
    const playStore = `rc-${randomUUID()}`;
    listed.set(userId, [
      production(unknown, "gold_999"),
      { ...production(playStore), store: "play_store" },
    ]);
    expect((await reconcile(token)).granted).toBe(0);
    const rows = await admin.query<{ status: string }>(
      "SELECT status FROM iap_receipts WHERE store_transaction_id = ANY ($1::text[])",
      [[unknown, playStore]],
    );
    expect(rows.map((row) => row.status)).toEqual(["ignored", "ignored"]);
    expect(await balance(userId, "paid_gold")).toBe(0);
  });

  it("「시험 결제」 확인 지연이 지나기 전에는 대조가 기다리라고 하고, 지나면 한 번 넣는다", async () => {
    const { token } = await devLogin();
    const made = await post(fakeApp, "/v1/dev/fake-purchases", token, {
      productId: "gold_20",
      confirmDelayMs: 1500,
    });
    const { transactionId } = (await made.json()) as { transactionId: string };
    expect(await reconcile(token, transactionId, fakeApp)).toEqual({
      granted: 0,
      pending: true,
      ownedByOther: false,
    });
    const later = createApp(api, {
      devRoutes: true,
      now: () => new Date(NOW.getTime() + 2000),
      purchases: createFakePurchaseSource(api),
    });
    expect(await reconcile(token, transactionId, later)).toEqual({
      granted: 20,
      pending: false,
      ownedByOther: false,
    });
  });

  it("nuno_api 는 영수증 표를 읽거나 쓰지 못하고, 원장에 줄 하나뿐인 거래는 커밋되지 않는다", async () => {
    for (const sql of ["SELECT * FROM iap_receipts", "DELETE FROM iap_receipts"]) {
      const error = await api.query(sql).catch((caught: unknown) => caught);
      expect({ sql, code: pgError(error) }).toEqual({ sql, code: "42501" });
    }
    const { userId } = await devLogin();
    const error = await admin
      .transaction(async (tx) => {
        const [row] = await tx.query<{ id: string }>(
          `INSERT INTO gold_transactions (user_id, kind, idempotency_key, created_at)
           VALUES ($1, 'adjustment', $2, $3) RETURNING id`,
          [userId, `db-test-${randomUUID()}`, NOW],
        );
        expect(row?.id).toBeTruthy();
      })
      .catch((caught: unknown) => caught);
    expect(pgError(error)).toBe("23514");
  });
});
