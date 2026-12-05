import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 실제 Postgres 에 붙는 시험. API 는 nuno_api 로 붙고, 차단 행 넣기와 행 수 확인은 관리자로 한다.
// 차단을 만드는 주소가 아직 없어(T9) 차단 행은 관리자가 넣는다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);
afterAll(async () => {
  await api.close();
  await admin.close();
});

const NOW = new Date("2030-05-01T09:00:00Z");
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

const call = (path: string, token: string | null, method = "GET") =>
  app.request(path, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} });

async function block(blocker: string, blocked: string, at: string) {
  await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
    blocker,
    blocked,
    at,
  ]);
}

const blockCount = async (blocker: string) =>
  Number(
    (
      await admin.query<{ n: string }>("SELECT count(*) AS n FROM blocks WHERE blocker_id = $1", [
        blocker,
      ])
    )[0]?.n,
  );

describe("차단 목록과 차단 풀기", () => {
  it("D8: 내가 차단한 사람이 최근 순으로 이름과 함께 보이고, 「차단 풀기」 를 하면 행이 없다", async () => {
    const me = await devLogin();
    const named = await devLogin();
    const unnamed = await devLogin();
    // 닉네임은 겹치지 않아야 한다(판 27). 덤프 복원본에서 다시 돌아도 겹치지 않게 실행마다 다르게 짓는다.
    const name = `차단 대상 ${randomUUID().slice(0, 8)}`;
    await admin.query("UPDATE users SET nickname = $2 WHERE id = $1", [named.userId, name]);
    await block(me.userId, unnamed.userId, "2030-04-01T00:00:00Z");
    await block(me.userId, named.userId, "2030-04-02T00:00:00Z");

    const list = await call("/v1/blocks", me.token);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({
      blocks: [
        { userId: named.userId, name },
        { userId: unnamed.userId, name: null },
      ],
    });

    const removed = await call(`/v1/blocks/${named.userId}/remove`, me.token, "POST");
    expect(removed.status).toBe(204);
    expect(await blockCount(me.userId)).toBe(1);
    const after = (await (await call("/v1/blocks", me.token)).json()) as {
      blocks: { userId: string }[];
    };
    expect(after.blocks.map((row) => row.userId)).toEqual([unnamed.userId]);
  });

  it("남의 차단은 목록에 없고 풀지 못한다. 없는 차단과 꼴이 틀린 ID 도 같은 204 다", async () => {
    const owner = await devLogin();
    const other = await devLogin();
    const target = await devLogin();
    await block(owner.userId, target.userId, "2030-04-03T00:00:00Z");

    expect(await (await call("/v1/blocks", other.token)).json()).toEqual({ blocks: [] });
    expect((await call(`/v1/blocks/${target.userId}/remove`, other.token, "POST")).status).toBe(
      204,
    );
    expect((await call(`/v1/blocks/${randomUUID()}/remove`, other.token, "POST")).status).toBe(204);
    expect((await call("/v1/blocks/abc/remove", other.token, "POST")).status).toBe(204);
    expect(await blockCount(owner.userId)).toBe(1);
  });

  it("로그인하지 않으면 401 이고, nuno_api 는 차단 표를 직접 읽거나 쓰지 못한다", async () => {
    expect((await call("/v1/blocks", null)).status).toBe(401);
    expect((await call(`/v1/blocks/${randomUUID()}/remove`, null, "POST")).status).toBe(401);
    for (const sql of [
      "SELECT * FROM blocks",
      "DELETE FROM blocks",
      `INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ('${randomUUID()}', '${randomUUID()}', now())`,
    ]) {
      const error = await api.query(sql).catch((caught: unknown) => caught);
      expect({ sql, code: pgError(error) }).toEqual({ sql, code: "42501" });
    }
  });

  it("자기 자신은 차단하지 못하고, 차단 행은 두 쪽 계정 어느 쪽이 지워져도 함께 지워진다", async () => {
    const a = await devLogin();
    const self = await admin
      .query("INSERT INTO blocks VALUES ($1, $1, now())", [a.userId])
      .catch((caught: unknown) => caught);
    expect(pgError(self)).toBe("23514");

    // 계정 삭제 확정은 T8-4 에서 만든다. 그 함수가 차단 행을 따로 지우지 않아도 되게 외래 키가 맡는다.
    const keys = await admin.query<{ column: string; action: string }>(
      `SELECT a.attname AS column, c.confdeltype AS action
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       WHERE c.conrelid = 'blocks'::regclass AND c.contype = 'f' ORDER BY a.attname`,
    );
    expect(keys).toEqual([
      { column: "blocked_id", action: "c" },
      { column: "blocker_id", action: "c" },
    ]);
  });
});
