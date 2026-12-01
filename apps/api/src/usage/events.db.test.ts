import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmDueDeletions } from "../account/worker.ts";
import { createFakeAppleAuth } from "../adapters/fake-apple-auth.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp, MAX_BODY_BYTES } from "../app.ts";
import { EVENTS_PER_DAY, EVENTS_PER_REQUEST } from "./events.ts";

// 사용 이벤트 시험. 기대값은 개발 계획 확인 항목 S7-12 와 「서버로 올리는 사용 이벤트 여덟과 올리는 규칙」 이다.
// API 는 nuno_api 로 붙고, 행 수 확인은 관리자로 한다.
// 계정 삭제 확정 단계는 기한이 지난 모든 삭제 대기 사용자를 훑으므로, 다른 시험의 사용자가 대상이 되지 않게
// 다른 DB 시험보다 이른 2019년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);
const SECRET = "db-test";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
let resultDir = "";
let store: LocalResultStore;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-events-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
});

afterAll(async () => {
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

const pgError = (error: unknown) => (error as { code?: string }).code;
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);

function appAt(at: Date) {
  const app = createApp(api, { devRoutes: true, now: () => at });
  return (path: string, token: string | null, body?: unknown) =>
    app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
}

async function signIn(at: Date): Promise<{ token: string; userId: string }> {
  const response = await appAt(at)("/v1/dev/login", null, { subject: `db-test-${randomUUID()}` });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

/** 앱이 기기에 쌓았다가 올리는 이벤트 한 건 */
const appOpened = (date: string, occurredAt: string) => ({
  id: randomUUID(),
  name: "app_opened",
  props: { date, fromNotification: false },
  occurredAt,
});
const outfitSaved = (occurredAt: string) => ({
  id: randomUUID(),
  name: "outfit_saved",
  props: { mine: 2, wanted: 1 },
  occurredAt,
});

const post = (at: Date, token: string | null, events: unknown[]) =>
  appAt(at)("/v1/events", token, { events });

const eventCount = async (userId: string) =>
  Number(
    (
      await admin.query<{ n: string }>("SELECT count(*) AS n FROM events WHERE user_id = $1", [
        userId,
      ])
    )[0]?.n,
  );

describe("사용 이벤트 받기", () => {
  it("S7-12: 세션 없이 보낸 이벤트는 401 이고 표에 남지 않는다", async () => {
    const at = new Date("2019-03-01T01:00:00Z");
    const event = appOpened("2019-03-01", "2019-03-01T00:59:00.000Z");
    const response = await post(at, null, [event]);
    expect(response.status).toBe(401);
    const rows = await admin.query("SELECT 1 FROM events WHERE id = $1", [event.id]);
    expect(rows).toHaveLength(0);
  });

  it("S7-12: 가입한 뒤 기기에 쌓인 이벤트를 올리면 한 번만 들어가고, 같은 묶음을 다시 올려도 행이 늘지 않는다", async () => {
    const at = new Date("2019-03-02T01:00:00Z");
    const user = await signIn(at);
    // 가입 전에 기기에 쌓인 이벤트 셋: 생년월일 입력, 트윈 선택, 앱 열기.
    const events = [
      {
        id: randomUUID(),
        name: "birth_date_entered",
        props: {},
        occurredAt: "2019-02-28T10:00:00.000Z",
      },
      {
        id: randomUUID(),
        name: "twin_chosen",
        props: { preset: "harin" },
        occurredAt: "2019-02-28T10:00:30.000Z",
      },
      appOpened("2019-03-01", "2019-03-01T00:00:00.000Z"),
    ];
    const first = await post(at, user.token, events);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ accepted: 3 });

    const again = await post(later(at, 60_000), user.token, events);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ accepted: 0 });
    expect(await eventCount(user.userId)).toBe(3);

    const rows = await admin.query<{
      name: string;
      props: unknown;
      occurred_at: Date;
      received_at: Date;
    }>(
      "SELECT name, props, occurred_at, received_at FROM events WHERE user_id = $1 ORDER BY occurred_at",
      [user.userId],
    );
    expect(rows.map((row) => row.name)).toEqual([
      "birth_date_entered",
      "twin_chosen",
      "app_opened",
    ]);
    expect(rows[1]?.props).toEqual({ preset: "harin" });
    expect(rows[0]?.occurred_at.toISOString()).toBe("2019-02-28T10:00:00.000Z");
    expect(rows.every((row) => row.received_at.getTime() === at.getTime())).toBe(true);
  });

  it("기기 시계가 앞서 간 이벤트는 받은 시각으로 적는다", async () => {
    const at = new Date("2019-03-03T01:00:00Z");
    const user = await signIn(at);
    const event = outfitSaved("2019-03-05T00:00:00.000Z");
    expect((await post(at, user.token, [event])).status).toBe(200);
    const [row] = await admin.query<{ occurred_at: Date }>(
      "SELECT occurred_at FROM events WHERE id = $1",
      [event.id],
    );
    expect(row?.occurred_at.toISOString()).toBe(at.toISOString());
  });

  it("정한 이름과 속성 칸 밖의 값(옷 이름 같은 자유 글자, 모르는 이름, 모르는 칸)은 400 이고 묶음 전체를 넣지 않는다", async () => {
    const at = new Date("2019-03-04T01:00:00Z");
    const user = await signIn(at);
    const ok = outfitSaved("2019-03-04T00:00:00.000Z");
    const bad = [
      {
        ...outfitSaved("2019-03-04T00:00:00.000Z"),
        props: { mine: 1, wanted: 0, title: "출근 코디" },
      },
      {
        id: randomUUID(),
        name: "garment_added",
        props: { closet: "mine", seconds: 40, name: "그레이 더블 울 하프코트" },
        occurredAt: "2019-03-04T00:00:00.000Z",
      },
      {
        id: randomUUID(),
        name: "garment_added",
        props: { closet: "mine", seconds: "file:///photos/coat.jpg" },
        occurredAt: "2019-03-04T00:00:00.000Z",
      },
      {
        id: randomUUID(),
        name: "twin_chosen",
        props: { preset: "홍길동" },
        occurredAt: "2019-03-04T00:00:00.000Z",
      },
      { id: randomUUID(), name: "birth_date", props: {}, occurredAt: "2019-03-04T00:00:00.000Z" },
      { ...outfitSaved("2019-03-04T00:00:00.000Z"), id: "not-a-uuid" },
      { ...outfitSaved("2019-03-04T00:00:00.000Z"), occurredAt: "어제" },
      { ...outfitSaved("2019-03-04T00:00:00.000Z"), userId: randomUUID() },
    ];
    const answers = [];
    for (const event of bad) {
      const response = await post(at, user.token, [ok, event]);
      answers.push({ status: response.status, body: await response.json() });
    }
    expect(answers).toEqual(bad.map(() => ({ status: 400, body: { error: "invalid_body" } })));
    expect(await eventCount(user.userId)).toBe(0);
  });

  it("한 요청은 100건까지다. 101건과 빈 묶음은 400, 앱 전체 본문 상한(64KB)을 넘으면 413 이다", async () => {
    const at = new Date("2019-03-05T01:00:00Z");
    const user = await signIn(at);
    expect(EVENTS_PER_REQUEST).toBe(100);
    const many = Array.from({ length: 101 }, () => outfitSaved("2019-03-05T00:00:00.000Z"));
    expect((await post(at, user.token, many)).status).toBe(400);
    expect((await post(at, user.token, [])).status).toBe(400);
    const big = JSON.stringify({
      events: [outfitSaved("2019-03-05T00:00:00.000Z")],
      pad: "x".repeat(MAX_BODY_BYTES),
    });
    const response = await appAt(at)("/v1/events", user.token, big);
    expect(response.status).toBe(413);
    expect((await post(at, user.token, many.slice(0, 100))).status).toBe(200);
    expect(await eventCount(user.userId)).toBe(100);
  });

  it("한 사용자가 24시간에 새로 넣는 이벤트는 1000건까지다. 넘기는 묶음은 429 이고, 이미 받은 ID 는 세지 않으며, 24시간 뒤에는 다시 받는다", async () => {
    const at = new Date("2019-03-06T01:00:00Z");
    const user = await signIn(at);
    expect(EVENTS_PER_DAY).toBe(1000);
    const sent: { id: string }[] = [];
    for (let i = 0; i < 10; i += 1) {
      const batch = Array.from({ length: 100 }, () => outfitSaved("2019-03-06T00:00:00.000Z"));
      sent.push(...batch);
      expect((await post(later(at, i * 1000), user.token, batch)).status).toBe(200);
    }
    expect(await eventCount(user.userId)).toBe(1000);

    const extra = outfitSaved("2019-03-06T00:30:00.000Z");
    const limited = await post(later(at, HOUR_MS), user.token, [extra]);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "event_limit" });
    // 앱이 이미 받은 묶음을 다시 보내면 상한과 상관없이 성공이고 행이 늘지 않는다.
    const resent = await post(later(at, HOUR_MS), user.token, sent.slice(0, 100));
    expect(resent.status).toBe(200);
    expect(await resent.json()).toEqual({ accepted: 0 });
    expect(await eventCount(user.userId)).toBe(1000);

    // 첫 묶음을 받은 지 24시간 1초 뒤에는 첫 묶음 100건이 창 밖이라 다시 받는다.
    const nextDay = await post(later(at, DAY_MS + 1000), user.token, [extra]);
    expect(nextDay.status).toBe(200);
    expect(await eventCount(user.userId)).toBe(1001);
  });

  it("nuno_api 는 events 를 읽거나 고치거나 지우거나 직접 넣지 못한다", async () => {
    const at = new Date("2019-03-07T01:00:00Z");
    const user = await signIn(at);
    const event = outfitSaved("2019-03-07T00:00:00.000Z");
    expect((await post(at, user.token, [event])).status).toBe(200);
    const denied = [
      () => api.query("SELECT count(*) FROM events"),
      () => api.query("UPDATE events SET props = '{}' WHERE id = $1", [event.id]),
      () => api.query("DELETE FROM events WHERE id = $1", [event.id]),
      () =>
        api.query(
          "INSERT INTO events (id, user_id, name, props, occurred_at, received_at) VALUES ($1, $2, 'app_opened', '{}', now(), now())",
          [randomUUID(), user.userId],
        ),
    ];
    for (const attempt of denied) {
      await expect(attempt()).rejects.toSatisfy((error) => pgError(error) === "42501");
    }
    expect(await eventCount(user.userId)).toBe(1);
  });
});

describe("계정 삭제 확정과 사용 이벤트", () => {
  it("확정이 users 행을 지우면 그 사용자의 events 도 외래 키 동작으로 함께 지워지고, 다른 사용자의 이벤트는 남는다", async () => {
    const at = new Date("2019-04-01T01:00:00Z");
    const leaving = await signIn(at);
    const staying = await signIn(at);
    const leavingEvents = [
      outfitSaved("2019-04-01T00:00:00.000Z"),
      appOpened("2019-04-01", "2019-04-01T00:01:00.000Z"),
    ];
    expect((await post(at, leaving.token, leavingEvents)).status).toBe(200);
    expect((await post(at, staying.token, [outfitSaved("2019-04-01T00:00:00.000Z")])).status).toBe(
      200,
    );

    const [fk] = await admin.query<{ action: string }>(
      `SELECT c.confdeltype::text AS action FROM pg_constraint c
       WHERE c.contype = 'f' AND c.conrelid = 'events'::regclass AND c.confrelid = 'users'::regclass`,
    );
    expect(fk?.action).toBe("c");

    const requested = await appAt(at)("/v1/account/deletion-request", leaving.token, {});
    expect(requested.status).toBe(200);
    // 신청만으로는 지우지 않는다. 기한(7일) 1초 전 확정 단계를 돌려도 이벤트가 남는다.
    const deps = (now: Date) => ({
      db: api,
      now: () => now,
      store,
      purchases: null,
      apple: createFakeAppleAuth(),
      alerts: createMemoryOperatorAlert(),
    });
    expect(await confirmDueDeletions(deps(later(at, 7 * DAY_MS - 1000)))).toBe(0);
    expect(await eventCount(leaving.userId)).toBe(2);

    expect(await confirmDueDeletions(deps(later(at, 7 * DAY_MS)))).toBe(1);
    const users = await admin.query("SELECT 1 FROM users WHERE id = $1", [leaving.userId]);
    expect(users).toHaveLength(0);
    expect(await eventCount(leaving.userId)).toBe(0);
    const left = await admin.query("SELECT 1 FROM events WHERE id = ANY($1::uuid[])", [
      leavingEvents.map((event) => event.id),
    ]);
    expect(left).toHaveLength(0);
    expect(await eventCount(staying.userId)).toBe(1);
  });
});
