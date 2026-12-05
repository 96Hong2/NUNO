import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 기대값은 닉네임 계획의 완료 기준과 결정에서 가져온다. 실제 Postgres 에 nuno_api 로 붙는다.
// 시각은 2036년이다. 덤프 복원본에서 다시 돌므로 닉네임은 실행마다 다르게 짓는다.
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

const NOW = new Date("2036-06-01T09:00:00Z");
const app = createApp(api, { devRoutes: true, now: () => NOW });
const pgError = (error: unknown) => (error as { code?: string }).code;
/** 실행마다 다른 닉네임. 12자라 앞뒤에 글자를 붙여도 20자 안이다. */
const uniqueName = () => `닉${randomUUID().slice(0, 11)}`;

async function devLogin(): Promise<{ token: string; userId: string }> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

const check = (token: string, name: string) =>
  app.request(`/v1/nicknames/availability?name=${encodeURIComponent(name)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
const save = (token: string, nickname: unknown) =>
  app.request("/v1/me/nickname", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ nickname }),
  });
const available = async (token: string, name: string) => {
  const response = await check(token, name);
  expect(response.status).toBe(200);
  return ((await response.json()) as { available: boolean }).available;
};
const storedNickname = async (userId: string) =>
  (
    await admin.query<{ nickname: string | null }>("SELECT nickname FROM users WHERE id = $1", [
      userId,
    ])
  )[0]?.nickname;

describe("D4: 닉네임 중복 확인과 저장", () => {
  it("다른 사용자가 쓰는 닉네임은 대소문자, 앞뒤 공백을 무시하고 쓸 수 없고, 자기 닉네임은 쓸 수 있다", async () => {
    const owner = await devLogin();
    const other = await devLogin();
    const name = `Ab${uniqueName()}`;
    const saved = await save(owner.token, `  ${name}  `);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({ nickname: name });
    expect(await storedNickname(owner.userId)).toBe(name);

    for (const variant of [
      name,
      name.toLowerCase(),
      name.toUpperCase(),
      ` ${name.toLowerCase()} `,
    ]) {
      expect({ variant, available: await available(other.token, variant) }).toEqual({
        variant,
        available: false,
      });
    }
    expect(await available(owner.token, name.toUpperCase())).toBe(true);
    expect(await available(other.token, uniqueName())).toBe(true);

    const taken = await save(other.token, name.toLowerCase());
    expect(taken.status).toBe(409);
    expect(await taken.json()).toEqual({ error: "nickname_taken" });
    expect(await storedNickname(other.userId)).toBeNull();
  });

  it("두 사람이 같은 닉네임을 동시에 저장하면 한 사람만 성공하고 다른 사람은 409 nickname_taken 이다", async () => {
    for (let round = 0; round < 5; round += 1) {
      const a = await devLogin();
      const b = await devLogin();
      const name = uniqueName();
      const responses = await Promise.all([save(a.token, name), save(b.token, name.toUpperCase())]);
      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([200, 409]);
      const loser = responses.find((response) => response.status === 409);
      expect(await loser?.json()).toEqual({ error: "nickname_taken" });
      const rows = await admin.query(
        "SELECT 1 FROM users WHERE lower(btrim(nickname)) = lower($1)",
        [name],
      );
      expect(rows).toHaveLength(1);
    }
  });

  it("빈 값, 공백뿐인 값, 21자 넘는 닉네임은 400 invalid_nickname 이고 20자는 받는다", async () => {
    const user = await devLogin();
    const twenty = `${uniqueName()}가나다라마바사아`;
    expect([...twenty]).toHaveLength(20);
    for (const bad of ["", "   ", `${twenty}자`]) {
      const checked = await check(user.token, bad);
      expect(checked.status).toBe(400);
      expect(await checked.json()).toEqual({ error: "invalid_nickname" });
      const saved = await save(user.token, bad);
      expect(saved.status).toBe(400);
      expect(await saved.json()).toEqual({ error: "invalid_nickname" });
    }
    expect((await save(user.token, 12345)).status).toBe(400);
    expect((await save(user.token, twenty)).status).toBe(200);
  });

  it("내 정보(GET /v1/me)는 저장한 닉네임을 주고, 정하지 않았으면 null 이다", async () => {
    const user = await devLogin();
    const me = async () =>
      (
        (await (
          await app.request("/v1/me", { headers: { Authorization: `Bearer ${user.token}` } })
        ).json()) as { user: { id: string; nickname: string | null } }
      ).user;
    expect(await me()).toEqual({ id: user.userId, nickname: null });
    const name = uniqueName();
    expect((await save(user.token, name)).status).toBe(200);
    expect(await me()).toEqual({ id: user.userId, nickname: name });
  });

  it("로그인하지 않으면 두 주소 모두 401 이다", async () => {
    expect((await app.request("/v1/nicknames/availability?name=a")).status).toBe(401);
    expect(
      (
        await app.request("/v1/me/nickname", {
          method: "PUT",
          body: JSON.stringify({ nickname: "a" }),
        })
      ).status,
    ).toBe(401);
  });

  it("nuno_api 는 사용자 표의 닉네임을 직접 읽거나 고치지 못하고 함수로만 닿는다", async () => {
    const user = await devLogin();
    for (const sql of [
      "SELECT nickname FROM users WHERE id = $1",
      "UPDATE users SET nickname = 'x' WHERE id = $1",
    ]) {
      const error = await api.query(sql, [user.userId]).catch((caught: unknown) => caught);
      expect(pgError(error)).toBe("42501");
    }
    const [row] = await api.query<{ saved: boolean }>("SELECT nuno_set_nickname($1, $2) AS saved", [
      user.userId,
      uniqueName(),
    ]);
    expect(row?.saved).toBe(true);
  });
});
