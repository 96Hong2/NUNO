import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 소셜 알림(팔로우, 게시물 댓글, 게시물 좋아요) 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 결과 행 넣기, 상태, 스위치, 표 세기는 관리자로 한다. 2050년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2050-03-02T03:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
let clock = NOW;
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-social-notification-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, {
    devRoutes: true,
    now: () => clock,
    results: store,
    share: {
      labeler: createFakeAiLabeler(),
      newToken: () => randomBytes(24).toString("base64url"),
      newId: randomUUID,
      publicUrl: "http://share.test",
    },
  });
  for (const key of SWITCHES) await setSwitch(key, true);
});

afterAll(async () => {
  for (const key of SWITCHES) await setSwitch(key, false);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

interface User {
  token: string;
  userId: string;
  name: string;
}

interface Row {
  id: string;
  kind: "follow" | "comment" | "like";
  actorId: string;
  actorName: string | null;
  othersCount: number;
  postId: string | null;
  createdAt: string;
}

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(visibility: "public" | "only_me" = "public"): Promise<User> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  const user = (await response.json()) as Omit<User, "name">;
  expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } })).status).toBe(200);
  const name = `알림-${randomUUID().slice(0, 8)}`;
  await admin.query("UPDATE users SET nickname = $1 WHERE id = $2", [name, user.userId]);
  return { ...user, name };
}

/** 다 만든 결과 하나를 관리자로 넣고 저장한 뒤 게시물로 올린다 */
async function newPost(user: User) {
  const [job] = await admin.query<{ id: string }>(
    `INSERT INTO generation_jobs
       (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status, created_at, finished_at)
     VALUES ($1, $2, 'x', '{}', 'trial', 'succeeded', $3, $3) RETURNING id`,
    [user.userId, `db-test-${randomUUID()}`, clock],
  );
  const resultId = randomUUID();
  await admin.query(
    `INSERT INTO generation_results (id, job_id, user_id, r2_key, storage_state, created_at)
     VALUES ($1, $2, $3, $4, 'kept', $5)`,
    [resultId, job?.id, user.userId, `u/${user.userId}/looks/${resultId}.jpg`, clock],
  );
  const keep = await call(`/v1/generation-jobs/${job?.id}/keep`, user.token, {
    method: "POST",
    body: { wornItems: [{ id: "s:w01", name: "니트", category: "top" }] },
  });
  expect(keep.status).toBe(200);
  const { lookId } = (await keep.json()) as { lookId: string };
  const posted = await call("/v1/posts", user.token, {
    method: "POST",
    body: { lookId, body: "오늘 코디", visibility: "public", clientRequestId: randomUUID() },
  });
  expect(posted.status).toBe(201);
  return { resultId, postId: ((await posted.json()) as { postId: string }).postId };
}

const follow = async (who: User, target: User) =>
  expect((await call(`/v1/users/${target.userId}/follow`, who.token, { method: "PUT" })).status).toBe(201);
const unfollow = async (who: User, target: User) =>
  expect((await call(`/v1/users/${target.userId}/follow`, who.token, { method: "DELETE" })).status).toBe(204);
const like = async (who: User, postId: string) =>
  expect((await call(`/v1/posts/${postId}/like`, who.token, { method: "PUT" })).status).toBe(201);
const unlike = async (who: User, postId: string) =>
  expect((await call(`/v1/posts/${postId}/like`, who.token, { method: "DELETE" })).status).toBe(204);
async function comment(who: User, postId: string): Promise<string> {
  const response = await call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body: "예뻐요" } });
  expect(response.status).toBe(201);
  return ((await response.json()) as { commentId: string }).commentId;
}

async function list(who: User): Promise<Row[]> {
  const response = await call("/v1/social-notifications", who.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { notifications: Row[] }).notifications;
}

const withoutId = ({ id, ...row }: Row) => {
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return row;
};
const stored = async (where: string, params: unknown[]) =>
  (await admin.query<{ n: number }>(`SELECT count(*)::int AS n FROM social_notifications WHERE ${where}`, params))[0]
    ?.n;
const between = (a: User, b: User) =>
  stored("(recipient_id = $1 AND actor_id = $2) OR (recipient_id = $2 AND actor_id = $1)", [a.userId, b.userId]);
const block = (blocker: User, blocked: User) =>
  admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
    blocker.userId,
    blocked.userId,
    clock,
  ]);
const at = (offsetMs: number) => {
  clock = new Date(NOW.getTime() + offsetMs);
};

describe("팔로우 알림", () => {
  it("D1: 팔로우하면 받는 사람 목록에 한 줄, 끊으면 0줄, 다시 하면 1줄이다. 나중에 나만 보기로 바꾸면 빠진다", async () => {
    at(0);
    const a = await newUser();
    const b = await newUser();
    await follow(a, b);
    expect((await list(b)).map(withoutId)).toEqual([
      {
        kind: "follow",
        actorId: a.userId,
        actorName: a.name,
        othersCount: 0,
        postId: null,
        createdAt: NOW.toISOString(),
      },
    ]);
    // 팔로우한 사람 쪽에는 줄이 없다.
    expect(await list(a)).toEqual([]);
    await unfollow(a, b);
    expect(await list(b)).toEqual([]);
    expect(await stored("recipient_id = $1", [b.userId])).toBe(0);
    await follow(a, b);
    expect((await list(b)).map((row) => row.kind)).toEqual(["follow"]);

    const e = await newUser();
    await follow(e, b);
    expect(await list(b)).toHaveLength(2);
    expect((await call("/v1/me/visibility", e.token, { method: "PUT", body: { visibility: "only_me" } })).status).toBe(
      200,
    );
    expect((await list(b)).map((row) => row.actorId)).toEqual([a.userId]);
  });
});

describe("댓글 알림", () => {
  it("D2: 남의 게시물 댓글은 한 줄이고, 자기 게시물 댓글은 줄을 만들지 않는다. 지우면 0건, 숨긴 댓글은 목록에 없다", async () => {
    at(DAY_MS);
    const a = await newUser();
    const b = await newUser();
    const { postId } = await newPost(b);
    const commentId = await comment(a, postId);
    expect((await list(b)).map(withoutId)).toEqual([
      {
        kind: "comment",
        actorId: a.userId,
        actorName: a.name,
        othersCount: 0,
        postId,
        createdAt: clock.toISOString(),
      },
    ]);
    await comment(b, postId);
    expect(await stored("actor_id = $1", [b.userId])).toBe(0);

    expect((await call(`/v1/comments/${commentId}`, a.token, { method: "DELETE" })).status).toBe(204);
    expect(await list(b)).toEqual([]);
    expect(await stored("recipient_id = $1", [b.userId])).toBe(0);

    // 신고로 숨긴 댓글과 게시물 작성자가 「숨기기」 한 댓글
    const reported = await comment(a, postId);
    const hiddenByOwner = await comment(a, postId);
    expect(await list(b)).toHaveLength(2);
    await admin.query("UPDATE post_comments SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      reported,
      clock,
    ]);
    expect((await call(`/v1/comments/${hiddenByOwner}/hide`, b.token, { method: "POST" })).status).toBe(204);
    expect(await list(b)).toEqual([]);
    expect(await stored("recipient_id = $1", [b.userId])).toBe(2);
  });
});

describe("좋아요 알림", () => {
  it("D3: 13명이 누르면 한 줄로 묶이고 한 명 더 누르면 ID 가 바뀐다. 마지막 사람이 끄면 그 앞 사람으로 돌아간다", async () => {
    const b = await newUser();
    const { postId } = await newPost(b);
    const likers: User[] = [];
    for (let i = 0; i < 13; i += 1) {
      at(2 * DAY_MS + i * 1000);
      const liker = await newUser();
      await like(liker, postId);
      likers.push(liker);
    }
    const last = likers[12] as User;
    const [first] = await list(b);
    expect(first).toMatchObject({
      kind: "like",
      actorId: last.userId,
      actorName: last.name,
      othersCount: 12,
      postId,
      createdAt: clock.toISOString(),
    });
    expect(await list(b)).toHaveLength(1);
    expect(first?.id).toMatch(new RegExp(`^like:${postId}:[0-9a-f-]{36}$`));

    at(2 * DAY_MS + 20_000);
    const extra = await newUser();
    await like(extra, postId);
    const [second] = await list(b);
    expect(second).toMatchObject({ actorId: extra.userId, othersCount: 13 });
    expect(second?.id).not.toBe(first?.id);

    await unlike(extra, postId);
    const [third] = await list(b);
    expect(third).toMatchObject({ actorId: last.userId, othersCount: 12 });
    expect(third?.id).toBe(first?.id);

    // 자기 게시물 좋아요와 나만 보기 계정의 좋아요는 줄을 만들지 않는다.
    await like(b, postId);
    const young = await newUser("only_me");
    await like(young, postId);
    expect(await stored("actor_id = ANY ($1)", [[b.userId, young.userId]])).toBe(0);
    expect((await list(b))[0]).toMatchObject({ actorId: last.userId, othersCount: 12 });
  });
});

describe("좋아요 묶음 시각", () => {
  it("W4F D5: 묶음 시각은 남은 가장 최근 좋아요 시각이다. B 가 끄면 A 의 시각으로 돌아가고, C 가 누르면 C 의 시각이다", async () => {
    const r = await newUser();
    const { postId } = await newPost(r);
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    at(3 * DAY_MS);
    await like(a, postId);
    const aTime = clock.toISOString();
    at(3 * DAY_MS + 60_000);
    await like(b, postId);
    const bTime = clock.toISOString();
    expect(await list(r)).toEqual([
      expect.objectContaining({ kind: "like", actorId: b.userId, othersCount: 1, postId, createdAt: bTime }),
    ]);

    at(3 * DAY_MS + 120_000);
    await unlike(b, postId);
    expect(await list(r)).toEqual([
      expect.objectContaining({ kind: "like", actorId: a.userId, othersCount: 0, postId, createdAt: aTime }),
    ]);

    at(3 * DAY_MS + 180_000);
    await like(c, postId);
    const cTime = clock.toISOString();
    expect(await list(r)).toEqual([
      expect.objectContaining({ kind: "like", actorId: c.userId, othersCount: 1, postId, createdAt: cTime }),
    ]);
  });
});

describe("닫힌 사이와 닫힌 게시물", () => {
  it("D4: 어느 쪽이든 차단하면 둘 사이 알림이 0건이고 차단을 풀어도 0건이다", async () => {
    at(3 * DAY_MS);
    for (const direction of ["recipient_blocks", "actor_blocks"] as const) {
      const a = await newUser();
      const b = await newUser();
      const other = await newUser();
      const { postId } = await newPost(b);
      await follow(a, b);
      await comment(a, postId);
      await like(a, postId);
      await follow(other, b);
      expect(await between(a, b)).toBe(3);
      if (direction === "recipient_blocks") await block(b, a);
      else await block(a, b);
      expect(await between(a, b)).toBe(0);
      expect((await list(b)).map((row) => row.actorId)).toEqual([other.userId]);
      await admin.query("DELETE FROM blocks WHERE blocker_id = ANY ($1) AND blocked_id = ANY ($1)", [
        [a.userId, b.userId],
      ]);
      expect(await between(a, b)).toBe(0);
      expect((await list(b)).map((row) => row.actorId)).toEqual([other.userId]);
    }
  });

  it("D4: 차단과 동시에 들어온 댓글이 차단 뒤에 커밋돼도 알림 줄이 남지 않는다", async () => {
    at(3 * DAY_MS + 1000);
    const a = await newUser();
    const b = await newUser();
    const { postId } = await newPost(b);
    const pending: { comment?: Promise<string> } = {};
    await admin.transaction(async (tx) => {
      await tx.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
        b.userId,
        a.userId,
        clock,
      ]);
      // 차단 트랜잭션이 쌍 잠금을 쥔 채로 댓글을 보낸다. 댓글 함수의 열림 판정은 차단 커밋 전이라 지나간다.
      pending.comment = comment(a, postId);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(await pending.comment).toEqual(expect.any(String));
    expect(await stored("post_id = $1", [postId])).toBe(0);
    await admin.query("DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2", [b.userId, a.userId]);
    expect(await list(b)).toEqual([]);
  });

  it("D4: 정지나 삭제 신청 상태인 사람의 줄, 숨긴 게시물과 숨긴 결과의 줄은 목록에 없다. 게시물을 지우면 0건이다", async () => {
    at(4 * DAY_MS);
    const b = await newUser();
    const suspended = await newUser();
    const leaving = await newUser();
    await follow(suspended, b);
    await follow(leaving, b);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    await admin.query("UPDATE users SET status = 'deletion_pending' WHERE id = $1", [leaving.userId]);
    expect(await list(b)).toEqual([]);

    const a = await newUser();
    const reported = await newPost(b);
    const hiddenResult = await newPost(b);
    const gone = await newPost(b);
    for (const { postId } of [reported, hiddenResult, gone]) {
      await comment(a, postId);
      await like(a, postId);
    }
    expect(await list(b)).toHaveLength(6);
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      reported.postId,
      clock,
    ]);
    await admin.query("UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      hiddenResult.resultId,
      clock,
    ]);
    expect((await list(b)).map((row) => row.postId)).toEqual([gone.postId, gone.postId]);
    expect((await call(`/v1/posts/${gone.postId}`, b.token, { method: "DELETE" })).status).toBe(204);
    expect(await stored("post_id = $1", [gone.postId])).toBe(0);
    expect(await list(b)).toEqual([]);
  });
});

describe("기간, 상한, 스위치", () => {
  it("D5: 30일 안의 줄만 최근 순으로 50줄까지 주고, 묶은 좋아요는 한 줄로 센다", async () => {
    at(5 * DAY_MS);
    const b = await newUser();
    const { postId } = await newPost(b);
    const old = await newUser();
    await admin.query(
      "INSERT INTO social_notifications (recipient_id, actor_id, kind, created_at) VALUES ($1, $2, 'follow', $3)",
      [b.userId, old.userId, new Date(clock.getTime() - 31 * DAY_MS)],
    );
    for (let i = 0; i < 2; i += 1) {
      at(5 * DAY_MS + i * 1000);
      await like(await newUser(), postId);
    }
    for (let i = 0; i < 50; i += 1) {
      at(5 * DAY_MS + 10_000 + i * 1000);
      await follow(await newUser(), b);
    }
    const rows = await list(b);
    expect(rows).toHaveLength(50);
    const times = rows.map((row) => row.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(rows.every((row) => row.kind === "follow")).toBe(true);
    expect(rows.some((row) => row.actorId === old.userId)).toBe(false);

    // 팔로우 한 줄을 끊으면 51번째였던 좋아요 묶음 한 줄이 들어온다.
    const newestFollower = rows[0]?.actorId ?? "";
    await admin.query("DELETE FROM follows WHERE follower_id = $1 AND followee_id = $2", [newestFollower, b.userId]);
    const after = await list(b);
    expect(after).toHaveLength(50);
    expect(after.at(-1)).toMatchObject({ kind: "like", othersCount: 1, postId });
  });

  it("D5: feed_posts 가 꺼지면 503 switch_off 다", async () => {
    const b = await newUser();
    await setSwitch("feed_posts", false);
    try {
      const response = await call("/v1/social-notifications", b.token);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "switch_off" });
    } finally {
      await setSwitch("feed_posts", true);
    }
    expect((await app.request("/v1/social-notifications")).status).toBe(401);
  });
});
