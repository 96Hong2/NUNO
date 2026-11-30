import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 실제 Postgres 에 붙는 시험. API 는 nuno_api 로 붙고, 원장 줄 세기와 유상 골드 넣기는 관리자로 한다.
// 기대값은 로드맵 T8 DoD D32 와 plan_T8 「옷장 칸」 설계(기본 100칸, 한 번에 20칸 4골드, 무상 골드 먼저)다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
// 서로 다른 요청 두 건을 연결 둘로 동시에 보낸다.
const api = openPostgres(apiUrl, 4);
const admin = openPostgres(adminUrl);
afterAll(async () => {
  await api.close();
  await admin.close();
});

const NOW = new Date("2030-06-01T03:00:00Z");
const app = createApp(api, { devRoutes: true, now: () => NOW });
const pgError = (error: unknown) => (error as { code?: string }).code;

async function devLogin(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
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

const buy = (token: string, requestId = `slots-${randomUUID()}`) =>
  call("/v1/closet-slots", token, { requestId });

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

async function closetSlotTransactions(userId: string) {
  return admin.query<{ id: string; lines: number; total: number }>(
    `SELECT t.id, count(e.id)::int AS lines, coalesce(sum(e.amount), 0)::int AS total
     FROM gold_transactions t LEFT JOIN gold_entries e ON e.transaction_id = t.id
     WHERE t.user_id = $1 AND t.kind = 'closet_slot'
     GROUP BY t.id`,
    [userId],
  );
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

describe("옷장 칸 상한과 옷장 칸 추가", () => {
  it("가입한 계정의 옷장 칸은 100칸이고, 로그인하지 않으면 401 이다", async () => {
    const user = await devLogin();
    const response = await call("/v1/closet-slots", user.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ limit: 100, added: 0 });
    expect((await call("/v1/closet-slots", null)).status).toBe(401);
    expect((await call("/v1/closet-slots", null, { requestId: "slots-anonymous" })).status).toBe(
      401,
    );
  });

  it("D32: 「4골드 사용」 한 번이면 closet_slot 거래 1건이 생기고 그 거래의 원장 줄 합은 0이다", async () => {
    const user = await devLogin();
    await testGold(user.token, 20);

    const response = await buy(user.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ limit: 120, added: 20 });

    const rows = await closetSlotTransactions(user.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.total).toBe(0);
    expect(rows[0]?.lines).toBeGreaterThanOrEqual(2);
    expect(await balance(user.userId, "free_gold")).toBe(16);
    expect(await balance(user.userId, "trial")).toBe(8);

    expect(await (await call("/v1/closet-slots", user.token)).json()).toEqual({
      limit: 120,
      added: 20,
    });
    const gold = (await (await call("/v1/gold", user.token)).json()) as {
      balance: number;
      entries: { label: string; amount: number }[];
    };
    expect(gold.balance).toBe(16);
    expect(gold.entries.map(({ label, amount }) => ({ label, amount }))).toContainEqual({
      label: "옷장 칸 추가",
      amount: -4,
    });
  });

  it("같은 요청 ID 를 다시 보내면 골드를 다시 쓰지 않고, 다른 계정이 같은 요청 ID 를 보내면 409 다", async () => {
    const user = await devLogin();
    await testGold(user.token, 20);
    const requestId = `slots-again-${randomUUID()}`;
    expect((await buy(user.token, requestId)).status).toBe(200);
    const again = await buy(user.token, requestId);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ limit: 120, added: 20 });
    expect(await closetSlotTransactions(user.userId)).toHaveLength(1);
    expect(await balance(user.userId, "free_gold")).toBe(16);

    const other = await devLogin();
    await testGold(other.token, 20);
    const mismatch = await buy(other.token, requestId);
    expect(mismatch.status).toBe(409);
    expect(await mismatch.json()).toEqual({ error: "request_mismatch" });
    expect(await balance(other.userId, "free_gold")).toBe(20);
  });

  it("다른 두 계정이 같은 요청 ID 를 동시에 보내면 먼저 커밋한 쪽만 거래가 되고 늦은 쪽은 409 request_mismatch 다", async () => {
    const first = await devLogin();
    const second = await devLogin();
    await testGold(first.token, 4);
    await testGold(second.token, 4);
    const requestId = `slots-race-${randomUUID()}`;
    // 첫 계정의 거래를 커밋하지 않은 채 둘째 계정의 요청을 보낸다. 둘째는 같은 멱등 키에서 기다렸다가 커밋 뒤에 이어 간다.
    const late: Promise<Response>[] = [];
    await api.transaction(async (tx) => {
      const [row] = await tx.query<{ error_code: string | null }>(
        "SELECT error_code FROM nuno_buy_closet_slots($1, $2, $3)",
        [first.userId, requestId, NOW],
      );
      expect(row?.error_code).toBeNull();
      late.push(Promise.resolve(buy(second.token, requestId)));
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    const [response] = await Promise.all(late);
    expect(response).toBeDefined();
    expect(response?.status).toBe(409);
    expect(await response?.json()).toEqual({ error: "request_mismatch" });
    const rows = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM gold_transactions WHERE idempotency_key = $1",
      [`closet_slot:${requestId}`],
    );
    expect(rows[0]?.n).toBe(1);
    expect(await balance(first.userId, "free_gold")).toBe(0);
    expect(await balance(second.userId, "free_gold")).toBe(4);
  });

  it("D32: 잔액 4골드에서 서로 다른 요청 두 건을 동시에 보내면 하나만 성공한다", async () => {
    const user = await devLogin();
    await testGold(user.token, 4);
    const responses = await Promise.all([buy(user.token), buy(user.token)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 402]);
    expect(await closetSlotTransactions(user.userId)).toHaveLength(1);
    expect(await balance(user.userId, "free_gold")).toBe(0);
    expect(await (await call("/v1/closet-slots", user.token)).json()).toEqual({
      limit: 120,
      added: 20,
    });
  });

  it("무료 장만 있으면 402 insufficient_gold 이고, 무료 장과 상한은 그대로다", async () => {
    const user = await devLogin();
    const response = await buy(user.token);
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: "insufficient_gold" });
    expect(await balance(user.userId, "trial")).toBe(8);
    expect(await closetSlotTransactions(user.userId)).toHaveLength(0);
    expect(await (await call("/v1/closet-slots", user.token)).json()).toEqual({
      limit: 100,
      added: 0,
    });
  });

  it("무상 골드를 먼저 쓰고 모자란 몫은 유상 골드에서 뺀다. 무상 몫은 promo_used, 유상 몫은 revenue 로 간다", async () => {
    const user = await devLogin();
    await testGold(user.token, 2);
    await adminMove(user.userId, "paid_gold", "purchase_clearing", 10);

    expect((await buy(user.token)).status).toBe(200);
    const [tx] = await closetSlotTransactions(user.userId);
    const lines = await admin.query<{ kind: string; amount: number }>(
      `SELECT a.kind, e.amount FROM gold_entries e JOIN gold_accounts a ON a.id = e.account_id
       WHERE e.transaction_id = $1 ORDER BY a.kind`,
      [tx?.id],
    );
    expect(lines).toEqual([
      { kind: "free_gold", amount: -2 },
      { kind: "paid_gold", amount: -2 },
      { kind: "promo_used", amount: 2 },
      { kind: "revenue", amount: 2 },
    ]);
    expect(await balance(user.userId, "free_gold")).toBe(0);
    expect(await balance(user.userId, "paid_gold")).toBe(8);
  });

  it("환불로 유상 잔액이 음수면 무상 골드가 넉넉해도 402 다", async () => {
    const user = await devLogin();
    await testGold(user.token, 20);
    await adminMove(user.userId, "paid_gold", "refund_clearing", -1);
    const response = await buy(user.token);
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual({ error: "insufficient_gold" });
    expect(await balance(user.userId, "free_gold")).toBe(20);
  });

  it("정지된 계정은 account_inactive 로 막히고, 꼴이 틀린 요청 ID 는 400 이다", async () => {
    const user = await devLogin();
    await testGold(user.token, 20);
    expect((await call("/v1/closet-slots", user.token, {})).status).toBe(400);
    expect((await buy(user.token, "short")).status).toBe(400);

    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [user.userId]);
    // 세션은 active 사용자만 받으므로 주소는 401 이다. 함수도 따로 막는지 nuno_api 로 바로 불러 본다.
    expect((await buy(user.token)).status).toBe(401);
    const [row] = await api.query<{ slot_limit: number | null; error_code: string | null }>(
      "SELECT slot_limit, error_code FROM nuno_buy_closet_slots($1, $2, $3)",
      [user.userId, `slots-${randomUUID()}`, NOW],
    );
    expect(row).toEqual({ slot_limit: null, error_code: "account_inactive" });
    expect(await balance(user.userId, "free_gold")).toBe(20);
    expect(await closetSlotTransactions(user.userId)).toHaveLength(0);
  });

  it("nuno_api 는 함수 밖에서 원장에 closet_slot 거래를 넣지 못하고, 줄 없는 거래는 커밋 때 23514 로 막힌다", async () => {
    const user = await devLogin();
    const direct = await api
      .query(
        `INSERT INTO gold_transactions (user_id, kind, idempotency_key, created_at)
         VALUES ($1, 'closet_slot', $2, $3)`,
        [user.userId, `db-test-direct:${randomUUID()}`, NOW],
      )
      .catch((caught: unknown) => caught);
    expect(pgError(direct)).toBe("42501");

    const empty = await admin
      .query(
        `INSERT INTO gold_transactions (user_id, kind, idempotency_key, created_at)
         VALUES ($1, 'closet_slot', $2, $3)`,
        [user.userId, `db-test-empty:${randomUUID()}`, NOW],
      )
      .catch((caught: unknown) => caught);
    expect(pgError(empty)).toBe("23514");
    expect(await closetSlotTransactions(user.userId)).toHaveLength(0);
  });
});
