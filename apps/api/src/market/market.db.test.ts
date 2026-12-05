import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 실제 Postgres 에 붙는 시험. API 는 nuno_api 로 붙고, 원장 세기, 스위치, 값 바꾸기는 관리자로 한다.
// 기대값은 plan_T22 결정 2(헤어 20골드, 메이크업 10골드), 결정 6(구매 순서와 거절), 결정 7(HTTP 상태)이다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
// 동시 요청 다섯 건을 연결 여럿으로 보낸다.
const api = openPostgres(apiUrl, 6);
const admin = openPostgres(adminUrl);

const NOW = new Date("2041-03-01T03:00:00Z");
const app = createApp(api, { devRoutes: true, now: () => NOW });

const setSwitch = (enabled: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = 'twin_market'", [enabled]);

beforeAll(async () => {
  await setSwitch(true);
});
afterAll(async () => {
  await setSwitch(false);
  await api.close();
  await admin.close();
});

async function devLogin(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-market-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

function call(path: string, token: string | null, body?: object) {
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  if (body) headers["Content-Type"] = "application/json";
  return app.request(path, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

const buy = (
  token: string,
  itemIds: string[],
  expectedTotal: number,
  requestId = `market-${randomUUID()}`,
) => call("/v1/market/purchases", token, { requestId, itemIds, expectedTotal });

async function testGold(token: string, amount: number) {
  const response = await call("/v1/dev/gold", token, { amount });
  expect(await response.json()).toEqual({ granted: true });
}

async function balance(userId: string, kind: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n
     FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
     WHERE a.user_id = $1 AND a.kind = $2`,
    [userId, kind],
  );
  return row?.n ?? 0;
}

/** 그 사용자의 원장 거래 수(종류 무관). 거절이 줄을 늘리지 않았는지 본다. */
async function transactionCount(userId: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM gold_transactions WHERE user_id = $1",
    [userId],
  );
  return row?.n ?? 0;
}

async function marketTransactions(userId: string) {
  return admin.query<{ id: string; lines: number; total: number }>(
    `SELECT t.id, count(e.id)::int AS lines, coalesce(sum(e.amount), 0)::int AS total
     FROM gold_transactions t LEFT JOIN gold_entries e ON e.transaction_id = t.id
     WHERE t.user_id = $1 AND t.kind = 'market_purchase'
     GROUP BY t.id`,
    [userId],
  );
}

async function ownerships(userId: string): Promise<string[]> {
  const rows = await admin.query<{ item_id: string }>(
    "SELECT item_id FROM market_ownerships WHERE user_id = $1 ORDER BY item_id",
    [userId],
  );
  return rows.map((row) => row.item_id);
}

/** 관리자가 한 거래로 사용자 계정 하나와 시스템 계정 하나 사이에 골드를 옮긴다. */
async function adminMove(userId: string, userKind: string, systemKind: string, amount: number) {
  await admin.transaction(async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO gold_transactions (user_id, kind, idempotency_key, memo, created_at)
       VALUES ($1, 'adjustment', $2, '시험 조정', $3) RETURNING id`,
      [userId, `db-test-adjust:${randomUUID()}`, NOW],
    );
    await tx.query(
      `INSERT INTO gold_entries (transaction_id, account_id, amount, created_at)
       SELECT $1, a.id, CASE WHEN a.user_id IS NULL THEN -$5::int ELSE $5::int END, $6
       FROM gold_accounts a
       WHERE (a.user_id = $2 AND a.kind = $3) OR (a.user_id IS NULL AND a.kind = $4)`,
      [row?.id, userId, userKind, systemKind, amount, NOW],
    );
  });
}

/** 다른 연결이 그 거래 번호의 잠금을 기다리는 상태가 될 때까지 기다린다. 10초 안에 안 되면 실패다. */
async function waitForLockWaiter(xid: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const rows = await admin.query(
      `SELECT 1 FROM pg_locks
       WHERE locktype = 'transactionid' AND NOT granted AND transactionid::text = $1`,
      [xid],
    );
    if (rows.length > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`거래 ${xid} 를 기다리는 요청이 10초 안에 생기지 않았다`);
}

interface ItemView {
  id: string;
  kind: string;
  code: string;
  priceGold: number;
  owned: boolean;
}

describe("트윈 마켓 상품", () => {
  it("D1: 판 0030 뒤 헤어 8개는 20골드, 메이크업 5개는 10골드이고 스위치 줄이 있다", async () => {
    const rows = await admin.query<{ kind: string; n: number; price: number }>(
      `SELECT kind, count(*)::int AS n, min(price_gold) AS price
       FROM market_items WHERE on_sale GROUP BY kind ORDER BY kind`,
    );
    expect(rows).toEqual([
      { kind: "hair", n: 8, price: 20 },
      { kind: "makeup", n: 5, price: 10 },
    ]);
    const [max] = await admin.query<{ hair: number; makeup: number }>(
      `SELECT max(price_gold) FILTER (WHERE kind = 'hair') AS hair,
              max(price_gold) FILTER (WHERE kind = 'makeup') AS makeup FROM market_items`,
    );
    expect(max).toEqual({ hair: 20, makeup: 10 });
    const switches = await admin.query(
      "SELECT key FROM feature_switches WHERE key = 'twin_market'",
    );
    expect(switches).toHaveLength(1);
  });

  it("D5: 로그인 없이 13개를 보유 아님으로 주고, 로그인하면 산 상품만 보유로 준다", async () => {
    const anonymous = await call("/v1/market/items", null);
    expect(anonymous.status).toBe(200);
    const list = (await anonymous.json()) as { signedIn: boolean; items: ItemView[] };
    expect(list.signedIn).toBe(false);
    expect(list.items).toHaveLength(13);
    expect(list.items.every((item) => !item.owned)).toBe(true);
    expect(list.items[0]).toEqual({
      id: "hair:side-braid",
      kind: "hair",
      code: "side-braid",
      priceGold: 20,
      owned: false,
    });

    const user = await devLogin();
    await testGold(user.token, 50);
    expect((await buy(user.token, ["hair:layered"], 20)).status).toBe(200);
    const mine = (await (await call("/v1/market/items", user.token)).json()) as {
      signedIn: boolean;
      items: ItemView[];
    };
    expect(mine.signedIn).toBe(true);
    expect(mine.items.filter((item) => item.owned).map((item) => item.id)).toEqual([
      "hair:layered",
    ]);
  });

  it("스위치가 꺼지면 상품 목록 주소도 503 switch_off 이고 값을 주지 않는다", async () => {
    await setSwitch(false);
    try {
      const closed = await call("/v1/market/items", null);
      expect(closed.status).toBe(503);
      expect(await closed.json()).toEqual({ error: "switch_off" });
    } finally {
      await setSwitch(true);
    }
  });
});

describe("트윈 마켓 구매", () => {
  it("D2: 성공하면 무상 골드부터 빠진 거래 하나와 보유 줄이 생기고, 같은 요청 ID 는 다시 빼지 않는다", async () => {
    const user = await devLogin();
    await testGold(user.token, 20);
    await adminMove(user.userId, "paid_gold", "purchase_clearing", 30);
    const requestId = `market-d2-${randomUUID()}`;

    const response = await buy(user.token, ["hair:wave-bang", "makeup:pink-blush"], 30, requestId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      owned: ["hair:wave-bang", "makeup:pink-blush"],
      spent: 30,
    });
    const rows = await marketTransactions(user.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.total).toBe(0);
    expect(rows[0]?.lines).toBe(4);
    expect(await balance(user.userId, "free_gold")).toBe(0);
    expect(await balance(user.userId, "paid_gold")).toBe(20);
    expect(await balance(user.userId, "trial")).toBe(8);
    expect(await ownerships(user.userId)).toEqual(["hair:wave-bang", "makeup:pink-blush"]);
    const [link] = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM market_ownerships WHERE user_id = $1 AND transaction_id = $2",
      [user.userId, rows[0]?.id],
    );
    expect(link?.n).toBe(2);

    const again = await buy(user.token, ["hair:wave-bang", "makeup:pink-blush"], 30, requestId);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({
      owned: ["hair:wave-bang", "makeup:pink-blush"],
      spent: 0,
    });
    expect(await marketTransactions(user.userId)).toHaveLength(1);
    expect(await balance(user.userId, "paid_gold")).toBe(20);

    const gold = (await (await call("/v1/gold", user.token)).json()) as {
      balance: number;
      entries: { label: string; amount: number }[];
    };
    expect(gold.balance).toBe(20);
    expect(gold.entries.map(({ label, amount }) => ({ label, amount }))).toContainEqual({
      label: "트윈 마켓 구매",
      amount: -30,
    });
  });

  it("D3: 거절은 결정 7 의 상태로 오고 원장 줄이 늘지 않는다", async () => {
    const user = await devLogin();
    await testGold(user.token, 40);
    expect((await buy(user.token, ["hair:messy-bun"], 20)).status).toBe(200);
    const before = await transactionCount(user.userId);

    const expectRejected = async (response: Response, status: number, error: string) => {
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
      expect(await transactionCount(user.userId)).toBe(before);
    };
    await expectRejected(await buy(user.token, ["hair:messy-bun"], 20), 409, "already_owned");
    await expectRejected(
      await buy(user.token, ["hair:messy-bun", "makeup:natural"], 30),
      409,
      "already_owned",
    );
    await expectRejected(await buy(user.token, ["makeup:natural"], 20), 409, "price_changed");
    await expectRejected(await buy(user.token, ["hair:no-such"], 20), 400, "invalid_items");
    await expectRejected(
      await buy(user.token, ["makeup:natural", "makeup:natural"], 20),
      400,
      "invalid_items",
    );
    await expectRejected(
      await buy(user.token, ["hair:side-braid", "hair:wave-bang"], 40),
      402,
      "insufficient_gold",
    );
    expect((await buy(user.token, [], 10)).status).toBe(400);

    await setSwitch(false);
    try {
      await expectRejected(await buy(user.token, ["makeup:natural"], 10), 503, "switch_off");
    } finally {
      await setSwitch(true);
    }
    expect(await balance(user.userId, "free_gold")).toBe(20);
  });

  it("D3: 무료 장만 있거나 유상 잔액이 음수면 insufficient_gold 이다", async () => {
    const trialOnly = await devLogin();
    const response = await buy(trialOnly.token, ["makeup:natural"], 10);
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: "insufficient_gold" });
    expect(await balance(trialOnly.userId, "trial")).toBe(8);

    const refunded = await devLogin();
    await testGold(refunded.token, 50);
    await adminMove(refunded.userId, "paid_gold", "refund_clearing", -5);
    const before = await transactionCount(refunded.userId);
    const negative = await buy(refunded.token, ["makeup:natural"], 10);
    expect(negative.status).toBe(402);
    expect(await negative.json()).toEqual({ error: "insufficient_gold" });
    expect(await transactionCount(refunded.userId)).toBe(before);
    expect(await balance(refunded.userId, "free_gold")).toBe(50);
  });

  it("D3: 다른 계정의 요청 ID 를 보내면 409 request_mismatch 이고, 먼저 커밋한 쪽만 거래가 된다", async () => {
    const first = await devLogin();
    const second = await devLogin();
    await testGold(first.token, 10);
    await testGold(second.token, 10);
    const requestId = `market-mismatch-${randomUUID()}`;
    expect((await buy(first.token, ["makeup:wine-mood"], 10, requestId)).status).toBe(200);
    const mismatch = await buy(second.token, ["makeup:wine-mood"], 10, requestId);
    expect(mismatch.status).toBe(409);
    expect(await mismatch.json()).toEqual({ error: "request_mismatch" });
    expect(await balance(second.userId, "free_gold")).toBe(10);

    // 다른 계정이 같은 요청 ID 를 아직 커밋하지 않은 채 보내면, 늦은 쪽은 커밋을 기다린 뒤 request_mismatch 다.
    const third = await devLogin();
    const fourth = await devLogin();
    await testGold(third.token, 10);
    await testGold(fourth.token, 10);
    const raceId = `market-race-${randomUUID()}`;
    const late: Promise<Response>[] = [];
    await api.transaction(async (tx) => {
      const [row] = await tx.query<{ error_code: string | null }>(
        "SELECT error_code FROM nuno_buy_market_items($1, $2, $3, $4, $5)",
        [third.userId, raceId, ["makeup:glossy-rose"], 10, NOW],
      );
      expect(row?.error_code).toBeNull();
      const [xact] = await tx.query<{ xid: string }>("SELECT txid_current()::text AS xid");
      late.push(Promise.resolve(buy(fourth.token, ["makeup:glossy-rose"], 10, raceId)));
      // 늦은 요청이 같은 요청 ID 의 거래 줄 INSERT 에서 이 거래를 기다릴 때까지 커밋하지 않는다.
      // 그래야 늦은 쪽이 앞의 멱등 조회가 아니라 거래 줄을 만들지 못한 분기에서 request_mismatch 를 낸다.
      await waitForLockWaiter(xact?.xid ?? "");
    });
    const [response] = await Promise.all(late);
    expect(response?.status).toBe(409);
    expect(await response?.json()).toEqual({ error: "request_mismatch" });
    expect(await ownerships(fourth.userId)).toEqual([]);
    expect(await balance(fourth.userId, "free_gold")).toBe(10);
    expect(await ownerships(third.userId)).toEqual(["makeup:glossy-rose"]);
  });

  it("D4: 같은 상품을 다른 요청 ID 로 동시에 5번 사면 한 번만 성공하고 나머지는 already_owned 다", async () => {
    const user = await devLogin();
    await testGold(user.token, 100);
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => Promise.resolve(buy(user.token, ["hair:ribbon-bun"], 20))),
    );
    const results = await Promise.all(
      responses.map(async (response) => ({
        status: response.status,
        body: (await response.json()) as { error?: string },
      })),
    );
    expect(results.filter((result) => result.status === 200)).toHaveLength(1);
    const rejected = results.filter((result) => result.status !== 200);
    expect(rejected).toHaveLength(4);
    expect(rejected.every((result) => result.status === 409)).toBe(true);
    expect(rejected.every((result) => result.body.error === "already_owned")).toBe(true);
    expect(await marketTransactions(user.userId)).toHaveLength(1);
    expect(await balance(user.userId, "free_gold")).toBe(80);
  });

  it("D4: 계정 삭제 확정 뒤 보유 줄은 지워지고 원장 거래는 사용자 연결만 끊긴다", async () => {
    const user = await devLogin();
    await testGold(user.token, 30);
    expect((await buy(user.token, ["hair:hime-bang", "makeup:purple-point"], 30)).status).toBe(200);
    const [tx] = await marketTransactions(user.userId);
    expect(tx).toBeDefined();

    const [requested] = await admin.query<{ error_code: string | null }>(
      "SELECT error_code FROM nuno_request_account_deletion($1, $2)",
      [user.userId, NOW],
    );
    expect(requested?.error_code).toBeNull();
    // 확정 시작은 worker 단계가 하는 일이다. 다른 시험의 삭제 대기 사용자를 고르지 않게 이 사용자만 직접 표시한다.
    const due = new Date(NOW.getTime() + 8 * 24 * 60 * 60 * 1000);
    await admin.query("UPDATE users SET deletion_started_at = $2 WHERE id = $1", [
      user.userId,
      due,
    ]);
    const [confirmed] = await admin.query<{ error_code: string | null }>(
      "SELECT error_code FROM nuno_deletion_confirm($1, $2)",
      [user.userId, due],
    );
    expect(confirmed?.error_code).toBeNull();

    expect(await ownerships(user.userId)).toEqual([]);
    const [left] = await admin.query<{ user_id: string | null; total: number }>(
      `SELECT t.user_id, coalesce(sum(e.amount), 0)::int AS total
       FROM gold_transactions t JOIN gold_entries e ON e.transaction_id = t.id
       WHERE t.id = $1 GROUP BY t.user_id`,
      [tx?.id],
    );
    expect(left).toEqual({ user_id: null, total: 0 });
  });

  it("로그인하지 않거나 본문이 틀리면 401, 400 이다", async () => {
    expect((await buy("x".repeat(20), ["makeup:natural"], 10)).status).toBe(401);
    const user = await devLogin();
    const bad = await call("/v1/market/purchases", user.token, {
      requestId: "short",
      itemIds: ["makeup:natural"],
      expectedTotal: 10,
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_body" });
  });
});
