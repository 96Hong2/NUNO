import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 차단한 사이의 댓글 숨김, 댓글 줄 「작성자 좋아요」, 결과로 내 게시물 찾기 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 결과 행 넣기, 숨김, 스위치는 관리자로 한다. 2051년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2051-03-02T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-touchups-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, {
    devRoutes: true,
    now: () => NOW,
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
}

interface CommentRow {
  commentId: string;
  author: { userId: string };
  authorLiked: boolean;
}

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(): Promise<User> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  const user = (await response.json()) as User;
  const visibility = await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility: "public" } });
  expect(visibility.status).toBe(200);
  return user;
}

/** 다 만든 결과 하나를 관리자로 넣고 룩북에 저장한다 */
async function newLook(user: User) {
  const [job] = await admin.query<{ id: string }>(
    `INSERT INTO generation_jobs
       (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status, created_at, finished_at)
     VALUES ($1, $2, 'x', '{}', 'trial', 'succeeded', $3, $3) RETURNING id`,
    [user.userId, `db-test-${randomUUID()}`, NOW],
  );
  const resultId = randomUUID();
  await admin.query(
    `INSERT INTO generation_results (id, job_id, user_id, r2_key, storage_state, created_at)
     VALUES ($1, $2, $3, $4, 'kept', $5)`,
    [resultId, job?.id, user.userId, `u/${user.userId}/looks/${resultId}.jpg`, NOW],
  );
  const keep = await call(`/v1/generation-jobs/${job?.id}/keep`, user.token, {
    method: "POST",
    body: { wornItems: [{ id: "s:w01", name: "니트", category: "top" }] },
  });
  expect(keep.status).toBe(200);
  const { lookId } = (await keep.json()) as { lookId: string };
  return { lookId, resultId };
}

async function postLook(user: User, lookId: string): Promise<string> {
  const posted = await call("/v1/posts", user.token, {
    method: "POST",
    body: { lookId, body: "오늘 코디", visibility: "public", clientRequestId: randomUUID() },
  });
  expect(posted.status).toBe(201);
  return ((await posted.json()) as { postId: string }).postId;
}

async function newPost(user: User) {
  const look = await newLook(user);
  return { ...look, postId: await postLook(user, look.lookId) };
}

async function newComment(who: User, postId: string): Promise<string> {
  const response = await call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body: "예뻐요" } });
  expect(response.status).toBe(201);
  return ((await response.json()) as { commentId: string }).commentId;
}

async function comments(who: User, postId: string): Promise<{ total: number; rows: CommentRow[] }> {
  const response = await call(`/v1/posts/${postId}/comments`, who.token);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { total: number; comments: CommentRow[] };
  return { total: body.total, rows: body.comments };
}

async function commentCount(who: User, postId: string): Promise<number> {
  const response = await call(`/v1/posts/${postId}`, who.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { commentCount: number }).commentCount;
}

const authorsOf = (rows: CommentRow[]) => rows.map((row) => row.author.userId).sort();

const hiddenReasons = async (ids: string[]) =>
  (
    await admin.query<{ hidden_reason: string | null }>(
      "SELECT hidden_reason FROM post_comments WHERE id = ANY ($1::uuid[]) ORDER BY id",
      [ids],
    )
  ).map((row) => row.hidden_reason);

async function shareBlock(owner: User, look: { lookId: string; resultId: string }, blocker: User) {
  const token = randomBytes(24).toString("base64url");
  await admin.query(
    `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [randomUUID(), token, owner.userId, look.lookId, look.resultId, randomUUID(), NOW, `u/${owner.userId}/share/x.jpg`],
  );
  const response = await call(`/v1/share-links/${token}/block`, blocker.token, { method: "POST" });
  expect(response.status).toBe(200);
}

describe("차단한 사이의 댓글", () => {
  it("D1, D2: 프로필 차단은 두 사람이 서로의 게시물에 단 댓글을 제3자에게도 숨기고, 풀어도 되살리지 않는다", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    const d = await newUser();
    const aPost = await newPost(a);
    const bPost = await newPost(b);
    const dPost = await newPost(d);
    const bOnA = await newComment(b, aPost.postId);
    const cOnA = await newComment(c, aPost.postId);
    const aOnB = await newComment(a, bPost.postId);
    const cOnB = await newComment(c, bPost.postId);
    const aOnD = await newComment(a, dPost.postId);
    const bOnD = await newComment(b, dPost.postId);

    expect((await call(`/v1/users/${b.userId}/block`, a.token, { method: "POST" })).status).toBe(200);

    const onA = await comments(c, aPost.postId);
    expect(onA.rows.map((row) => row.commentId)).toEqual([cOnA]);
    expect(onA.total).toBe(1);
    const onB = await comments(c, bPost.postId);
    expect(onB.rows.map((row) => row.commentId)).toEqual([cOnB]);
    expect(onB.total).toBe(1);
    expect(await commentCount(c, aPost.postId)).toBe(1);
    expect(await commentCount(c, bPost.postId)).toBe(1);
    // 두 사람 사이가 아닌 게시물의 댓글은 그대로다.
    const onD = await comments(c, dPost.postId);
    expect(authorsOf(onD.rows)).toEqual([a.userId, b.userId].sort());
    expect(onD.rows.map((row) => row.commentId).sort()).toEqual([aOnD, bOnD].sort());

    expect((await call(`/v1/blocks/${b.userId}/remove`, a.token, { method: "POST" })).status).toBe(204);
    expect((await comments(c, aPost.postId)).rows.map((row) => row.commentId)).toEqual([cOnA]);
    expect((await comments(c, bPost.postId)).rows.map((row) => row.commentId)).toEqual([cOnB]);
    expect(await commentCount(c, aPost.postId)).toBe(1);
    expect(await commentCount(c, bPost.postId)).toBe(1);
    expect(await hiddenReasons([bOnA, aOnB])).toEqual(["block", "block"]);

    // 풀고 난 뒤 새로 단 댓글은 보인다.
    const fresh = await newComment(b, aPost.postId);
    const after = await comments(c, aPost.postId);
    expect(after.rows.map((row) => row.commentId).sort()).toEqual([cOnA, fresh].sort());
    expect(after.total).toBe(2);
  });

  it("D2: 공유 링크 차단도 두 사람 사이의 댓글을 숨긴다", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    const aPost = await newPost(a);
    const bPost = await newPost(b);
    const bOnA = await newComment(b, aPost.postId);
    const aOnB = await newComment(a, bPost.postId);
    const cOnA = await newComment(c, aPost.postId);

    // 공유 링크를 받은 b 가 링크 주인 a 를 차단한다.
    await shareBlock(a, aPost, b);
    expect((await comments(c, aPost.postId)).rows.map((row) => row.commentId)).toEqual([cOnA]);
    expect(await commentCount(c, bPost.postId)).toBe(0);
    expect(await hiddenReasons([bOnA, aOnB])).toEqual(["block", "block"]);
  });

  it("D3: 차단 줄이 있는 사이에 직접 넣은 댓글은 처음부터 숨김이고, 차단이 없는 사이는 보인다", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    const aPost = await newPost(a);
    expect((await call(`/v1/users/${b.userId}/block`, a.token, { method: "POST" })).status).toBe(200);
    const insert = async (who: User) =>
      (
        await admin.query<{ id: string; hidden_at: Date | null; hidden_reason: string | null }>(
          `INSERT INTO post_comments (post_id, user_id, body, created_at)
           VALUES ($1, $2, '직접', $3) RETURNING id, hidden_at, hidden_reason`,
          [aPost.postId, who.userId, NOW],
        )
      )[0];
    const blocked = await insert(b);
    expect(blocked?.hidden_reason).toBe("block");
    expect(blocked?.hidden_at).toEqual(NOW);
    const open = await insert(c);
    expect(open?.hidden_at).toBeNull();
    expect(open?.hidden_reason).toBeNull();
    // 작성자 자신의 댓글은 차단과 상관없다.
    const own = await insert(a);
    expect(own?.hidden_at).toBeNull();
  });

  it("D1: 신고로 이미 숨긴 댓글은 차단해도 사유가 그대로다", async () => {
    const a = await newUser();
    const b = await newUser();
    const aPost = await newPost(a);
    const bOnA = await newComment(b, aPost.postId);
    await admin.query("UPDATE post_comments SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [bOnA, NOW]);
    expect((await call(`/v1/users/${b.userId}/block`, a.token, { method: "POST" })).status).toBe(200);
    expect(await hiddenReasons([bOnA])).toEqual(["report"]);
  });
});

describe("댓글 줄 작성자 좋아요", () => {
  it("D4: 게시물 작성자가 남의 댓글에 누른 좋아요만 authorLiked 를 켠다", async () => {
    const author = await newUser();
    const c = await newUser();
    const other = await newUser();
    const { postId } = await newPost(author);
    const cComment = await newComment(c, postId);
    const ownComment = await newComment(author, postId);
    const otherComment = await newComment(other, postId);
    const liked = (rows: CommentRow[]) =>
      Object.fromEntries(rows.map((row) => [row.commentId, row.authorLiked]));

    expect(liked((await comments(other, postId)).rows)).toEqual({
      [cComment]: false,
      [ownComment]: false,
      [otherComment]: false,
    });
    expect((await call(`/v1/comments/${cComment}/like`, author.token, { method: "PUT" })).status).toBe(201);
    expect((await call(`/v1/comments/${ownComment}/like`, author.token, { method: "PUT" })).status).toBe(201);
    expect((await call(`/v1/comments/${otherComment}/like`, c.token, { method: "PUT" })).status).toBe(201);
    const expected = { [cComment]: true, [ownComment]: false, [otherComment]: false };
    expect(liked((await comments(other, postId)).rows)).toEqual(expected);
    expect(liked((await comments(author, postId)).rows)).toEqual(expected);

    expect((await call(`/v1/comments/${cComment}/like`, author.token, { method: "DELETE" })).status).toBe(204);
    expect(liked((await comments(other, postId)).rows)[cComment]).toBe(false);
  });
});

describe("결과로 내 게시물 찾기", () => {
  const byResult = async (who: User, resultId: string) => {
    const response = await call(`/v1/me/posts/by-result/${resultId}`, who.token);
    return { status: response.status, body: (await response.json()) as { postId?: string | null } };
  };

  it("D5: 그 결과로 올린 내 게시물 가운데 가장 최근 것을 주고, 없거나 숨겼거나 남의 결과면 null 이다", async () => {
    const me = await newUser();
    const other = await newUser();
    const look = await newLook(me);
    expect(await byResult(me, look.resultId)).toEqual({ status: 200, body: { postId: null } });

    const first = await postLook(me, look.lookId);
    const second = await postLook(me, look.lookId);
    await admin.query("UPDATE posts SET created_at = $2 WHERE id = $1", [second, new Date(NOW.getTime() + 60_000)]);
    expect(await byResult(me, look.resultId)).toEqual({ status: 200, body: { postId: second } });
    await admin.query("UPDATE posts SET created_at = $2 WHERE id = $1", [first, new Date(NOW.getTime() + 120_000)]);
    expect(await byResult(me, look.resultId)).toEqual({ status: 200, body: { postId: first } });

    // 남의 결과는 그 사람 게시물이 있어도 null 이다.
    expect(await byResult(other, look.resultId)).toEqual({ status: 200, body: { postId: null } });

    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = ANY ($1::uuid[])", [
      [first, second],
      NOW,
    ]);
    expect(await byResult(me, look.resultId)).toEqual({ status: 200, body: { postId: null } });
  });

  it("D5: 꼴이 틀린 ID 는 404, 피드 스위치가 꺼지면 503 이다", async () => {
    const me = await newUser();
    const { resultId } = await newPost(me);
    expect((await byResult(me, "not-a-uuid")).status).toBe(404);
    await setSwitch("feed_posts", false);
    try {
      expect((await byResult(me, resultId)).status).toBe(503);
    } finally {
      await setSwitch("feed_posts", true);
    }
    expect((await byResult(me, resultId)).status).toBe(200);
  });
});
