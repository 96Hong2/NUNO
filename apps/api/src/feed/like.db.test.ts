import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 게시물과 댓글 좋아요 시험. 실제 Postgres 에 붙는다. API 는 nuno_api 로 붙고, 결과 행 넣기, 상태, 스위치는 관리자로 한다.
// 2048년 7~12월 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2048-07-02T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-like-"));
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
  const user = (await response.json()) as User;
  expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } })).status).toBe(200);
  return user;
}

/** 다 만든 결과 하나를 관리자로 넣고 저장한 뒤 게시물로 올린다 */
async function newPost(user: User) {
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
  const posted = await call("/v1/posts", user.token, {
    method: "POST",
    body: { lookId, body: "오늘 코디", visibility: "public", clientRequestId: randomUUID() },
  });
  expect(posted.status).toBe(201);
  return { lookId, resultId, postId: ((await posted.json()) as { postId: string }).postId };
}

async function newComment(who: User, postId: string): Promise<string> {
  const response = await call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body: "예뻐요" } });
  expect(response.status).toBe(201);
  return ((await response.json()) as { commentId: string }).commentId;
}

const likePost = (who: User, postId: string) => call(`/v1/posts/${postId}/like`, who.token, { method: "PUT" });
const unlikePost = (who: User, postId: string) => call(`/v1/posts/${postId}/like`, who.token, { method: "DELETE" });
const likeComment = (who: User, id: string) => call(`/v1/comments/${id}/like`, who.token, { method: "PUT" });
const count = async (sql: string, params: unknown[]) =>
  (await admin.query<{ n: number }>(sql, params))[0]?.n;
const postLikes = (postId: string) => count("SELECT count(*)::int AS n FROM post_likes WHERE post_id = $1", [postId]);
const commentLikes = (id: string) =>
  count("SELECT count(*)::int AS n FROM comment_likes WHERE comment_id = $1", [id]);

interface Liked {
  postId: string;
  likeCount: number;
  liked: boolean;
}
const detailLikes = async (who: User, postId: string) => {
  const response = await call(`/v1/posts/${postId}`, who.token);
  expect(response.status).toBe(200);
  const body = (await response.json()) as Liked;
  return { likeCount: body.likeCount, liked: body.liked };
};

describe("게시물 좋아요", () => {
  it("D2: 볼 수 있는 게시물에 201, 다시 부르면 200 이고 줄은 하나다. 끄기는 204 다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const first = await likePost(viewer, postId);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ status: "liked" });
    const again = await likePost(viewer, postId);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ status: "already" });
    expect(await postLikes(postId)).toBe(1);
    expect(await detailLikes(viewer, postId)).toEqual({ likeCount: 1, liked: true });
    expect(await detailLikes(author, postId)).toEqual({ likeCount: 1, liked: false });
    // 내 게시물도 누른다.
    expect((await likePost(author, postId)).status).toBe(201);
    expect(await detailLikes(author, postId)).toEqual({ likeCount: 2, liked: true });
    expect((await unlikePost(viewer, postId)).status).toBe(204);
    expect((await unlikePost(viewer, postId)).status).toBe(204);
    expect(await detailLikes(viewer, postId)).toEqual({ likeCount: 1, liked: false });
  });

  it("D2: 신고로 숨긴 게시물, 「나만 보기」 작성자, 어느 쪽이든 차단, 지운 게시물은 404 이고 줄이 생기지 않는다", async () => {
    const viewer = await newUser();
    const hiddenAuthor = await newUser();
    const hidden = await newPost(hiddenAuthor);
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      hidden.postId,
      NOW,
    ]);
    const privateAuthor = await newUser("only_me");
    const privatePost = await newPost(privateAuthor);
    const blockedByMe = await newUser();
    const blockedPost = await newPost(blockedByMe);
    const blocksMe = await newUser();
    const blocksMePost = await newPost(blocksMe);
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [viewer.userId, blockedByMe.userId, blocksMe.userId, NOW],
    );
    const goneAuthor = await newUser();
    const gone = await newPost(goneAuthor);
    expect((await call(`/v1/posts/${gone.postId}`, goneAuthor.token, { method: "DELETE" })).status).toBe(204);

    for (const postId of [hidden.postId, privatePost.postId, blockedPost.postId, blocksMePost.postId, gone.postId]) {
      const response = await likePost(viewer, postId);
      expect(response.status, `${postId}`).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect(await count("SELECT count(*)::int AS n FROM post_likes WHERE user_id = $1", [viewer.userId])).toBe(0);
    expect((await likePost(viewer, randomUUID())).status).toBe(404);
    expect((await likePost(viewer, "not-a-uuid")).status).toBe(404);
  });

  it("D2: 「이 게시물 숨기기」 를 누른 게시물은 상세가 열리고 좋아요도 된다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    expect((await call(`/v1/posts/${postId}/hide`, viewer.token, { method: "POST" })).status).toBe(204);
    expect((await likePost(viewer, postId)).status).toBe(201);
    expect(await detailLikes(viewer, postId)).toEqual({ likeCount: 1, liked: true });
  });

  it("D2: 피드, 상세, 남의 프로필, 탐색 게시물 카드마다 수가 있고 활성 계정 줄만 센다. 「나만 보기」 계정 좋아요도 센다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const young = await newUser("only_me");
    const leaving = await newUser();
    const { postId } = await newPost(author);
    for (const who of [viewer, young, leaving]) expect((await likePost(who, postId)).status).toBe(201);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [leaving.userId]);

    expect(await detailLikes(viewer, postId)).toEqual({ likeCount: 2, liked: true });
    let card: Liked | undefined;
    let cursor: string | null = null;
    for (let page = 0; page < 200 && !card; page += 1) {
      const response = await call(`/v1/feed?tab=recommended${cursor ? `&cursor=${cursor}` : ""}`, viewer.token);
      const body = (await response.json()) as { posts: Liked[]; nextCursor: string | null };
      card = body.posts.find((post) => post.postId === postId);
      cursor = body.nextCursor;
      if (!cursor) break;
    }
    expect(card && { likeCount: card.likeCount, liked: card.liked }).toEqual({ likeCount: 2, liked: true });
    const profile = await call(`/v1/users/${author.userId}/posts`, viewer.token);
    const { posts } = (await profile.json()) as { posts: Liked[] };
    expect(posts.map((post) => [post.postId, post.likeCount, post.liked])).toEqual([[postId, 2, true]]);

    // 탐색 「코디」 와 「추천」 카드도 같은 수를 준다.
    const exploreCard = async (path: string): Promise<Liked | undefined> => {
      let next: string | null = null;
      for (let page = 0; page < 200; page += 1) {
        const response = await call(`${path}${next ? `?cursor=${next}` : ""}`, viewer.token);
        expect(response.status).toBe(200);
        const body = (await response.json()) as { posts: Liked[]; nextCursor: string | null };
        const found = body.posts.find((post) => post.postId === postId);
        if (found) return found;
        next = body.nextCursor;
        if (!next) return undefined;
      }
      return undefined;
    };
    for (const path of ["/v1/explore/posts", "/v1/explore/recommended"]) {
      const found = await exploreCard(path);
      expect({ path, likes: found && { likeCount: found.likeCount, liked: found.liked } }).toEqual({
        path,
        likes: { likeCount: 2, liked: true },
      });
    }
  });

  it("좋아요 수 함수는 보는 사람에게 닫힌 게시물 줄을 내지 않는다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const stranger = await newUser();
    const { postId } = await newPost(author);
    expect((await likePost(viewer, postId)).status).toBe(201);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      author.userId,
      stranger.userId,
      NOW,
    ]);
    const rows = await admin.query("SELECT * FROM nuno_post_like_states($1, $2::uuid[])", [
      stranger.userId,
      [postId],
    ]);
    expect(rows).toEqual([]);
  });
});

describe("댓글 좋아요", () => {
  it("D3: 볼 수 있는 댓글에 201, 다시 200, 목록 줄마다 수가 있다. 숨긴 댓글은 404 다", async () => {
    const author = await newUser();
    const commenter = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const commentId = await newComment(commenter, postId);
    const hiddenId = await newComment(commenter, postId);
    expect((await call(`/v1/comments/${hiddenId}/hide`, author.token, { method: "POST" })).status).toBe(204);

    const first = await likeComment(viewer, commentId);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ status: "liked" });
    expect((await likeComment(viewer, commentId)).status).toBe(200);
    expect((await likeComment(author, commentId)).status).toBe(201);
    expect(await commentLikes(commentId)).toBe(2);
    const hidden = await likeComment(viewer, hiddenId);
    expect(hidden.status).toBe(404);
    expect(await commentLikes(hiddenId)).toBe(0);

    const listed = await call(`/v1/posts/${postId}/comments`, viewer.token);
    const { comments } = (await listed.json()) as {
      comments: { commentId: string; likeCount: number; liked: boolean }[];
    };
    expect(comments.map((row) => [row.commentId, row.likeCount, row.liked])).toEqual([[commentId, 2, true]]);
    expect((await call(`/v1/comments/${commentId}/like`, viewer.token, { method: "DELETE" })).status).toBe(204);
    expect(await commentLikes(commentId)).toBe(1);
  });

  it("D3: 차단한 사이의 댓글과 닫힌 게시물의 댓글은 404 다", async () => {
    const author = await newUser();
    const commenter = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const commentId = await newComment(commenter, postId);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      viewer.userId,
      commenter.userId,
      NOW,
    ]);
    expect((await likeComment(viewer, commentId)).status).toBe(404);
    const other = await newUser();
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [postId, NOW]);
    expect((await likeComment(other, commentId)).status).toBe(404);
    expect(await commentLikes(commentId)).toBe(0);
  });
});

describe("차단, 계정 삭제, 지우기", () => {
  it("D4: 프로필 차단과 공유 링크 차단 모두 두 사람이 서로 누른 좋아요를 지우고, 차단을 풀어도 0건이다", async () => {
    for (const path of ["profile", "share"] as const) {
      const a = await newUser();
      const b = await newUser();
      const third = await newUser();
      const aPost = await newPost(a);
      const bPost = await newPost(b);
      const aComment = await newComment(a, bPost.postId);
      const bComment = await newComment(b, aPost.postId);
      expect((await likePost(a, bPost.postId)).status).toBe(201);
      expect((await likePost(b, aPost.postId)).status).toBe(201);
      expect((await likeComment(a, bComment)).status).toBe(201);
      expect((await likeComment(b, aComment)).status).toBe(201);
      expect((await likePost(third, bPost.postId)).status).toBe(201);

      if (path === "profile") {
        const response = await call(`/v1/users/${a.userId}/block`, b.token, { method: "POST" });
        expect(response.status).toBe(200);
      } else {
        const token = randomBytes(24).toString("base64url");
        await admin.query(
          `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [randomUUID(), token, a.userId, aPost.lookId, aPost.resultId, randomUUID(), NOW, `u/${a.userId}/share/x.jpg`],
        );
        const response = await call(`/v1/share-links/${token}/block`, b.token, { method: "POST" });
        expect(response.status).toBe(200);
      }
      const between = await count(
        `SELECT ((SELECT count(*) FROM post_likes WHERE user_id IN ($1, $2) AND post_id IN ($3, $4))
              + (SELECT count(*) FROM comment_likes WHERE user_id IN ($1, $2) AND comment_id IN ($5, $6)))::int AS n`,
        [a.userId, b.userId, aPost.postId, bPost.postId, aComment, bComment],
      );
      expect(between, `${path}`).toBe(0);
      // 남의 좋아요는 그대로다.
      expect(await postLikes(bPost.postId)).toBe(1);
      expect((await call(`/v1/blocks/${a.userId}/remove`, b.token, { method: "POST" })).status).toBeLessThan(300);
      expect(await count("SELECT count(*)::int AS n FROM post_likes WHERE user_id = $1", [a.userId])).toBe(0);
    }
  });

  it("D4: 계정 삭제 확정은 그 사람의 찜과 좋아요, 그 사람 게시물과 댓글에 달린 남의 좋아요를 지운다", async () => {
    const leaving = await newUser();
    const other = await newUser();
    const { postId } = await newPost(leaving);
    const othersPost = await newPost(other);
    const leavingComment = await newComment(leaving, othersPost.postId);
    expect((await likePost(leaving, othersPost.postId)).status).toBe(201);
    expect((await likePost(other, postId)).status).toBe(201);
    expect((await likeComment(other, leavingComment)).status).toBe(201);
    await admin.query(
      "INSERT INTO wishlist_items (user_id, item_kind, item_key, created_at) VALUES ($1, 'sample', 'w01', $2)",
      [leaving.userId, NOW],
    );
    await admin.query(
      `UPDATE users SET status = 'deletion_pending', deletion_requested_at = $2, deletion_due_at = $2,
         deletion_started_at = $2 WHERE id = $1`,
      [leaving.userId, new Date(NOW.getTime() - 60_000)],
    );
    const [confirmed] = await admin.query<{ error_code: string | null }>(
      "SELECT * FROM nuno_deletion_confirm($1, $2)",
      [leaving.userId, NOW],
    );
    expect(confirmed?.error_code).toBeNull();
    expect(await count("SELECT count(*)::int AS n FROM wishlist_items WHERE user_id = $1", [leaving.userId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM post_likes WHERE user_id = $1", [leaving.userId])).toBe(0);
    expect(await postLikes(postId)).toBe(0);
    expect(await commentLikes(leavingComment)).toBe(0);
  });

  it("D4: 게시물과 댓글을 지우면 거기 달린 좋아요가 함께 지워진다(CASCADE)", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const commentId = await newComment(viewer, postId);
    const keptPost = await newPost(author);
    const keptComment = await newComment(viewer, keptPost.postId);
    expect((await likePost(viewer, postId)).status).toBe(201);
    expect((await likeComment(author, commentId)).status).toBe(201);
    expect((await likeComment(author, keptComment)).status).toBe(201);
    expect((await call(`/v1/comments/${keptComment}`, viewer.token, { method: "DELETE" })).status).toBe(204);
    expect(await commentLikes(keptComment)).toBe(0);
    expect((await call(`/v1/posts/${postId}`, author.token, { method: "DELETE" })).status).toBe(204);
    expect(await postLikes(postId)).toBe(0);
    expect(await commentLikes(commentId)).toBe(0);
    const actions = await admin.query<{ fk: string; action: string }>(
      `SELECT c.conrelid::regclass::text || '.' || a.attname AS fk, c.confdeltype::text AS action
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.conrelid IN ('post_likes'::regclass, 'comment_likes'::regclass)
       ORDER BY 1`,
    );
    expect(actions).toEqual([
      { fk: "comment_likes.comment_id", action: "c" },
      { fk: "comment_likes.user_id", action: "c" },
      { fk: "post_likes.post_id", action: "c" },
      { fk: "post_likes.user_id", action: "c" },
    ]);
  });
});

describe("스위치", () => {
  it("D6: feed_posts 가 꺼지면 좋아요 주소 넷이 503 switch_off 다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const commentId = await newComment(viewer, postId);
    await setSwitch("feed_posts", false);
    try {
      for (const [path, method] of [
        [`/v1/posts/${postId}/like`, "PUT"],
        [`/v1/posts/${postId}/like`, "DELETE"],
        [`/v1/comments/${commentId}/like`, "PUT"],
        [`/v1/comments/${commentId}/like`, "DELETE"],
      ] as const) {
        const response = await call(path, viewer.token, { method });
        expect(response.status, `${method} ${path}`).toBe(503);
        expect(await response.json()).toEqual({ error: "switch_off" });
      }
    } finally {
      await setSwitch("feed_posts", true);
    }
  });
});
