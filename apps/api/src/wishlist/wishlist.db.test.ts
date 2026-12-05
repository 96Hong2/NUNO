import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 찜 시험. 실제 Postgres 에 붙는다. API 는 nuno_api 로 붙고, 상태와 스위치는 관리자로 바꾼다. 2048년 1~6월 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

let clock = new Date("2048-01-10T03:00:00Z");
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["wishlist", "twin_market"];

beforeAll(async () => {
  app = createApp(api, { devRoutes: true, now: () => clock });
  for (const key of SWITCHES) await setSwitch(key, true);
});

afterAll(async () => {
  for (const key of SWITCHES) await setSwitch(key, false);
  await api.close();
  await admin.close();
});

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

const wish = (token: string, kind: string, key: string) =>
  call(`/v1/me/wishlist/${kind}/${encodeURIComponent(key)}`, token, { method: "PUT" });
const unwish = (token: string, kind: string, key: string) =>
  call(`/v1/me/wishlist/${kind}/${encodeURIComponent(key)}`, token, { method: "DELETE" });
const list = async (token: string) => {
  const response = await call("/v1/me/wishlist", token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { items: { kind: string; key: string }[] }).items.map(
    (item) => `${item.kind}/${item.key}`,
  );
};
const state = async (token: string, kind: string, key: string) =>
  (await (await call(`/v1/wishlist/${kind}/${encodeURIComponent(key)}`, token)).json()) as {
    count: number;
    wished: boolean;
  };
const rows = async (userId: string) =>
  (
    await admin.query<{ n: number }>("SELECT count(*)::int AS n FROM wishlist_items WHERE user_id = $1", [userId])
  )[0]?.n;

describe("찜 넣기와 빼기", () => {
  it("D1: 새로 찜하면 201, 다시 부르면 200 이고 줄은 하나다. 꼴이 틀리면 400, 없는 마켓 상품은 404 다", async () => {
    const a = await newUser();
    const first = await wish(a.token, "sample", "w01");
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ status: "wished" });
    const again = await wish(a.token, "sample", "w01");
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ status: "already" });
    expect(await rows(a.userId)).toBe(1);

    for (const [kind, key] of [
      ["sample", "abc"],
      ["shoe", "w01"],
      ["sample", "w1"],
      ["market", "shoe:x"],
    ] as const) {
      const response = await wish(a.token, kind, key);
      expect(response.status, `${kind}/${key}`).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_item" });
    }
    const missing = await wish(a.token, "market", "hair:none");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "not_found" });
    expect((await wish(a.token, "market", "hair:side-braid")).status).toBe(201);
    expect(await rows(a.userId)).toBe(2);
  });

  it("D1: 「찜 N」 한 번에 찜하기는 새로 찜한 수와 이미 찜한 수를 준다", async () => {
    const a = await newUser();
    expect((await wish(a.token, "sample", "w01")).status).toBe(201);
    const batch = await call("/v1/me/wishlist/batch", a.token, {
      method: "POST",
      body: { kind: "sample", keys: ["w01", "w02", "w03"] },
    });
    expect(batch.status).toBe(200);
    expect(await batch.json()).toEqual({ added: 2, already: 1 });
    expect(await rows(a.userId)).toBe(3);
    for (const body of [
      { kind: "sample", keys: [] },
      { kind: "sample", keys: ["w01", "bad"] },
      { kind: "market", keys: ["hair:side-braid"] },
      { kind: "sample", keys: Array.from({ length: 21 }, (_, i) => `w${String(i + 10)}`) },
    ]) {
      const response = await call("/v1/me/wishlist/batch", a.token, { method: "POST", body });
      expect(response.status).toBe(400);
    }
    expect(await rows(a.userId)).toBe(3);
  });

  it("D1: 목록은 찜한 시각 최근 순이고, 지우기는 204 이며 없는 줄도 204 다", async () => {
    const a = await newUser();
    clock = new Date("2048-02-01T03:00:00Z");
    await wish(a.token, "sample", "w05");
    clock = new Date("2048-02-02T03:00:00Z");
    await wish(a.token, "market", "makeup:natural");
    clock = new Date("2048-02-03T03:00:00Z");
    await wish(a.token, "sample", "w07");
    expect(await list(a.token)).toEqual(["sample/w07", "market/makeup:natural", "sample/w05"]);
    expect((await unwish(a.token, "sample", "w07")).status).toBe(204);
    expect((await unwish(a.token, "sample", "w07")).status).toBe(204);
    expect((await unwish(a.token, "sample", "w99")).status).toBe(204);
    expect(await list(a.token)).toEqual(["market/makeup:natural", "sample/w05"]);
  });
});

describe("찜한 사람 수", () => {
  it("D1: 찜한 사람 수는 활성 계정만 세고, 누가 찜했는지는 내지 않는다", async () => {
    clock = new Date("2048-03-01T03:00:00Z");
    // 같은 DB 를 쓰는 다른 시험과 섞이지 않게 아무도 쓰지 않는 키를 고른다.
    const key = `w${String(100 + Math.floor(Math.random() * 900))}`;
    await admin.query("DELETE FROM wishlist_items WHERE item_kind = 'sample' AND item_key = $1", [key]);
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    for (const who of [a, b, c]) expect((await wish(who.token, "sample", key)).status).toBe(201);
    expect(await state(a.token, "sample", key)).toEqual({ count: 3, wished: true });
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [c.userId]);
    const viewer = await newUser();
    expect(await state(viewer.token, "sample", key)).toEqual({ count: 2, wished: false });
    expect(Object.keys(await state(viewer.token, "sample", key)).sort()).toEqual(["count", "wished"]);
  });

  it("정지 계정은 세션이 막혀 401 이고, 함수도 account_inactive 로 줄을 넣지 않는다", async () => {
    const a = await newUser();
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [a.userId]);
    expect((await wish(a.token, "sample", "w01")).status).toBe(401);
    const [direct] = await admin.query<{ outcome: string }>(
      "SELECT nuno_wish_add($1, 'sample', 'w01', $2) AS outcome",
      [a.userId, clock],
    );
    expect(direct?.outcome).toBe("account_inactive");
    expect(await rows(a.userId)).toBe(0);
  });
});

describe("스위치", () => {
  it("D6: wishlist 가 꺼지면 찜 주소 다섯이 503 switch_off 다", async () => {
    const a = await newUser();
    await setSwitch("wishlist", false);
    try {
      const responses = await Promise.all([
        call("/v1/me/wishlist", a.token),
        wish(a.token, "sample", "w01"),
        call("/v1/me/wishlist/batch", a.token, { method: "POST", body: { kind: "sample", keys: ["w01"] } }),
        unwish(a.token, "sample", "w01"),
        call("/v1/wishlist/sample/w01", a.token),
      ]);
      for (const response of responses) {
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: "switch_off" });
      }
    } finally {
      await setSwitch("wishlist", true);
    }
  });

  it("D6: twin_market 이 꺼지면 마켓 상품 찜 넣기와 수는 503 이고 목록에서 빠지며, 지우기는 받는다", async () => {
    clock = new Date("2048-04-01T03:00:00Z");
    const a = await newUser();
    await wish(a.token, "sample", "w02");
    await wish(a.token, "market", "hair:layered");
    await setSwitch("twin_market", false);
    try {
      expect((await wish(a.token, "market", "hair:wave-bang")).status).toBe(503);
      expect((await call("/v1/wishlist/market/hair%3Alayered", a.token)).status).toBe(503);
      expect(await list(a.token)).toEqual(["sample/w02"]);
      clock = new Date("2048-04-02T03:00:00Z");
      expect((await wish(a.token, "sample", "w03")).status).toBe(201);
      expect((await unwish(a.token, "market", "hair:layered")).status).toBe(204);
    } finally {
      await setSwitch("twin_market", true);
    }
    expect(await list(a.token)).toEqual(["sample/w03", "sample/w02"]);
  });
});
