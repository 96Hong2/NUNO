import { createHmac, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import type { PurchaseRecord, PurchaseSource } from "./ports.ts";
import { reconcileRecentPurchasers } from "./worker.ts";

// 실제 Postgres 에 붙는 시험. 웹훅, 결제 시도, 하루 대조를 본다. 구매 대조 시험과 같은 2026 년을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl, 10);
const admin = openPostgres(adminUrl);

const NOW = new Date("2026-07-01T03:00:00Z");
const AUTH = "Bearer db-test-webhook";
const HMAC = "db-test-hmac";

const setChargeSwitch = (enabled: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = 'charge_gold'", [enabled]);
let chargeWas = false;
beforeAll(async () => {
  const [row] = await admin.query<{ enabled: boolean }>(
    "SELECT enabled FROM feature_switches WHERE key = 'charge_gold'",
  );
  chargeWas = row?.enabled ?? false;
});
afterAll(async () => {
  await setChargeSwitch(chargeWas);
  await api.close();
  await admin.close();
});

const lists = new Map<string, PurchaseRecord[]>();
const source: PurchaseSource = {
  purchasesOf: (userId) => Promise.resolve(lists.get(userId) ?? []),
};
const appAt = (at: Date, webhook: { authorization: string; hmacSecret?: string } | null) =>
  createApp(api, { devRoutes: true, now: () => at, purchases: source, webhook });
const app = appAt(NOW, { authorization: AUTH });
const signedApp = appAt(NOW, { authorization: AUTH, hmacSecret: HMAC });

async function devLogin(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

const production = (storeTransactionId: string): PurchaseRecord => ({
  storeTransactionId,
  productId: "gold_50",
  store: "app_store",
  isSandbox: false,
  purchasedAt: NOW,
});

function eventBody(type: string, userId: string, tx: string, atMs = NOW.getTime()) {
  return JSON.stringify({
    api_version: "1.0",
    event: {
      id: randomUUID(),
      type,
      app_user_id: userId,
      original_app_user_id: userId,
      aliases: [userId],
      product_id: "gold_50",
      transaction_id: tx,
      environment: "PRODUCTION",
      store: "APP_STORE",
      event_timestamp_ms: atMs,
    },
  });
}

function sendWebhook(
  target: ReturnType<typeof createApp>,
  body: string,
  headers: Record<string, string> = { Authorization: AUTH },
) {
  return target.request("/v1/purchases/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
}

async function paidGold(userId: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n FROM gold_entries e JOIN gold_accounts a ON a.id = e.account_id
     WHERE a.user_id = $1 AND a.kind = 'paid_gold'`,
    [userId],
  );
  return row?.n ?? 0;
}

async function counts() {
  const [row] = await admin.query<{ receipts: number; transactions: number }>(
    `SELECT (SELECT count(*) FROM iap_receipts)::int AS receipts,
            (SELECT count(*) FROM gold_transactions)::int AS transactions`,
  );
  return row;
}

async function kindsOf(tx: string) {
  const rows = await admin.query<{ kind: string }>(
    `SELECT t.kind FROM gold_transactions t JOIN iap_receipts r ON r.id = t.receipt_id
     WHERE r.store_transaction_id = $1 ORDER BY split_part(t.idempotency_key, ':', 3)::int`,
    [tx],
  );
  return rows.map((row) => row.kind);
}

describe("웹훅 인증", () => {
  it("D15: 인증 값이 없거나 틀린 요청은 401 이고 영수증과 원장 행이 늘지 않는다", async () => {
    const { userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    const body = eventBody("NON_RENEWING_PURCHASE", userId, tx);
    const before = await counts();
    expect((await sendWebhook(app, body, {})).status).toBe(401);
    expect((await sendWebhook(app, body, { Authorization: "Bearer wrong" })).status).toBe(401);

    const seconds = NOW.getTime() / 1000;
    const sign = (secret: string, at: number) =>
      `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;
    for (const signature of [sign("wrong", seconds), sign(HMAC, seconds - 301)]) {
      const response = await sendWebhook(signedApp, body, {
        Authorization: AUTH,
        "X-RevenueCat-Webhook-Signature": signature,
      });
      expect(response.status).toBe(401);
    }
    expect(await counts()).toEqual(before);

    const signed = await sendWebhook(signedApp, body, {
      Authorization: AUTH,
      "X-RevenueCat-Webhook-Signature": sign(HMAC, seconds),
    });
    expect(signed.status).toBe(200);
    expect(await paidGold(userId)).toBe(50);
  });

  it("인증 값을 설정하지 않은 서버는 503 webhook_not_configured 다", async () => {
    const response = await sendWebhook(appAt(NOW, null), "{}");
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "webhook_not_configured" });
  });
});

describe("웹훅 이벤트", () => {
  it("D4: 같은 구매 웹훅이 두 번 와도 골드는 한 번, 환불 웹훅이 두 번 와도 한 번만 뺀다", async () => {
    const { userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    const purchase = eventBody("NON_RENEWING_PURCHASE", userId, tx);
    expect((await sendWebhook(app, purchase)).status).toBe(200);
    expect((await sendWebhook(app, purchase)).status).toBe(200);
    expect(await paidGold(userId)).toBe(50);

    const refund = eventBody("CANCELLATION", userId, tx, NOW.getTime() + 1000);
    expect((await sendWebhook(app, refund)).status).toBe(200);
    expect((await sendWebhook(app, refund)).status).toBe(200);
    expect(await paidGold(userId)).toBe(0);
    expect(await kindsOf(tx)).toEqual(["purchase", "refund"]);
  });

  it("계정 이동, 익명 사용자, 모르는 종류는 받기만 하고 골드를 움직이지 않는다", async () => {
    const { userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    const before = await counts();
    for (const body of [
      eventBody("TRANSFER", userId, tx),
      eventBody("NON_RENEWING_PURCHASE", "$RCAnonymousID:abc", tx),
      eventBody("SOMETHING_NEW", userId, tx),
    ]) {
      const response = await sendWebhook(app, body);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ handled: false });
    }
    expect(await counts()).toEqual(before);
  });

  it("App User ID 가 익명 ID 인 환불 웹훅은 받기만 하고 골드를 빼지 않는다", async () => {
    const { userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    await sendWebhook(app, eventBody("NON_RENEWING_PURCHASE", userId, tx));
    expect(await paidGold(userId)).toBe(50);
    const response = await sendWebhook(
      app,
      eventBody("CANCELLATION", "$RCAnonymousID:abc", tx, NOW.getTime() + 1000),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ handled: false });
    expect(await paidGold(userId)).toBe(50);
    expect(await kindsOf(tx)).toEqual(["purchase"]);
  });

  it("「골드 충전」 스위치가 꺼져도 웹훅 구매와 환불은 원장에 반영된다", async () => {
    await setChargeSwitch(false);
    const { userId } = await devLogin();
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    await sendWebhook(app, eventBody("NON_RENEWING_PURCHASE", userId, tx));
    expect(await paidGold(userId)).toBe(50);
    await sendWebhook(app, eventBody("CANCELLATION", userId, tx, NOW.getTime() + 1000));
    expect(await paidGold(userId)).toBe(0);
  });
});

describe("결제 시도와 하루 대조", () => {
  const attempt = (token: string, productId = "gold_50") =>
    app.request("/v1/purchases/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ productId }),
    });

  it("「골드 충전」 스위치가 꺼지면 결제 시도는 503 switch_off, 켜지면 201 이다", async () => {
    const { token } = await devLogin();
    await setChargeSwitch(false);
    const off = await attempt(token);
    expect(off.status).toBe(503);
    expect(await off.json()).toEqual({ error: "switch_off" });
    await setChargeSwitch(true);
    expect((await attempt(token)).status).toBe(201);
    expect((await attempt(token, "gold_999")).status).toBe(400);
  });

  it("한 사용자의 결제 시도는 24시간에 20건까지이고, 넘으면 429 attempt_limit 이다", async () => {
    await setChargeSwitch(true);
    const { token, userId } = await devLogin();
    for (let i = 0; i < 20; i += 1) expect((await attempt(token)).status).toBe(201);
    const over = await attempt(token);
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "attempt_limit" });
    const [row] = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM purchase_attempts WHERE user_id = $1",
      [userId],
    );
    expect(row?.n).toBe(20);
  });

  it("D21: 웹훅이 빠진 결제를 하루 대조가 한 번만 넣고, 24시간 안에는 다시 대조하지 않는다", async () => {
    await setChargeSwitch(true);
    const { token, userId } = await devLogin();
    expect((await attempt(token)).status).toBe(201);
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);

    const clock = { now: new Date(NOW.getTime() + 60_000) };
    // 이 사용자의 구매 목록을 몇 번 다시 불렀는지 센다. 「대조가 다시 불린다」 를 호출 수로 판정한다.
    let calls = 0;
    const counted: PurchaseSource = {
      purchasesOf: (id, at) => {
        if (id === userId) calls += 1;
        return source.purchasesOf(id, at);
      },
    };
    const deps = { db: api, source: counted, now: () => clock.now };
    // 다른 시험 파일이 남긴 시도도 함께 대조될 수 있어 사용자 수 대신 이 사용자의 골드를 본다.
    await reconcileRecentPurchasers(deps);
    expect(await paidGold(userId)).toBe(50);
    expect(calls).toBe(1);
    await reconcileRecentPurchasers(deps);
    expect(await paidGold(userId)).toBe(50);
    expect(calls).toBe(1);

    const [before] = await admin.query<{ at: Date }>(
      "SELECT max(reconciled_at) AS at FROM purchase_attempts WHERE user_id = $1",
      [userId],
    );
    clock.now = new Date(NOW.getTime() + 60_000 + 24 * 3600_000);
    await reconcileRecentPurchasers(deps);
    const [after] = await admin.query<{ at: Date }>(
      "SELECT max(reconciled_at) AS at FROM purchase_attempts WHERE user_id = $1",
      [userId],
    );
    expect(after?.at.getTime()).toBeGreaterThan(before?.at.getTime() ?? 0);
    expect(calls).toBe(2);
    expect(await paidGold(userId)).toBe(50);
    expect(await kindsOf(tx)).toEqual(["purchase"]);
  });

  it("구매 목록 조회가 실패하면 그 바퀴를 멈추고, 그 사용자를 다음 바퀴에 다시 대조한다", async () => {
    await setChargeSwitch(true);
    const { token, userId } = await devLogin();
    expect((await attempt(token)).status).toBe(201);
    const tx = `rc-${randomUUID()}`;
    lists.set(userId, [production(tx)]);
    // 조회 장애: 이 시험 사용자만 실패시키고, 다른 시험 파일이 남긴 사용자는 그대로 대조한다.
    const broken = { down: true };
    const flaky: PurchaseSource = {
      purchasesOf: (id, now) =>
        broken.down && id === userId
          ? Promise.reject(new Error("RevenueCat 503"))
          : source.purchasesOf(id, now),
    };
    const at = new Date(NOW.getTime() + 2 * 3600_000);
    const deps = { db: api, source: flaky, now: () => at };
    // 실패한 사용자 뒤에 남은 사용자가 있어도 이 바퀴는 멈춘다. 실패할 때까지 바퀴를 돌린다.
    for (let i = 0; i < 10; i += 1) await reconcileRecentPurchasers(deps);
    const [row] = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM purchase_attempts WHERE user_id = $1 AND reconciled_at IS NOT NULL",
      [userId],
    );
    expect(row?.n).toBe(0);
    expect(await paidGold(userId)).toBe(0);

    broken.down = false;
    for (let i = 0; i < 10 && (await paidGold(userId)) === 0; i += 1) {
      await reconcileRecentPurchasers(deps);
    }
    expect(await paidGold(userId)).toBe(50);
  });

  it("8일 지난 결제 시도는 하루 대조가 고르지 않는다", async () => {
    await setChargeSwitch(true);
    const { token, userId } = await devLogin();
    expect((await attempt(token)).status).toBe(201);
    lists.set(userId, [production(`rc-${randomUUID()}`)]);
    const later = new Date(NOW.getTime() + 8 * 24 * 3600_000);
    await reconcileRecentPurchasers({ db: api, source, now: () => later });
    expect(await paidGold(userId)).toBe(0);
  });
});
