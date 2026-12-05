import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 게시물 저장과 「저장」 화면 두 목록 시험. 실제 Postgres 에 붙는다. API 는 nuno_api 로 붙고,
// 결과 행 넣기, 상태, 스위치는 관리자로 한다. 2052년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const START = new Date("2052-03-02T03:00:00Z");
let clock = START;
/** 저장과 좋아요 순서를 가르려고 부를 때마다 1초씩 민다 */
const tick = () => {
  clock = new Date(clock.getTime() + 1000);
};
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-save-"));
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
  await setVisibility(user, visibility);
  return user;
}

async function setVisibility(user: User, visibility: "public" | "only_me") {
  expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } })).status).toBe(200);
}

/** 다 만든 결과 하나를 관리자로 넣고 저장한 뒤 게시물로 올린다 */
async function newPost(user: User, visibility: "public" | "followers" = "public") {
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
    body: { lookId, body: "오늘 코디", visibility, clientRequestId: randomUUID() },
  });
  expect(posted.status).toBe(201);
  tick();
  return { lookId, resultId, postId: ((await posted.json()) as { postId: string }).postId };
}

const savePost = async (who: User, postId: string) => {
  const response = await call(`/v1/posts/${postId}/save`, who.token, { method: "PUT" });
  tick();
  return response;
};
const unsavePost = (who: User, postId: string) => call(`/v1/posts/${postId}/save`, who.token, { method: "DELETE" });
const likePost = async (who: User, postId: string) => {
  const response = await call(`/v1/posts/${postId}/like`, who.token, { method: "PUT" });
  tick();
  return response;
};
const count = async (sql: string, params: unknown[]) =>
  (await admin.query<{ n: number }>(sql, params))[0]?.n;
const savesOf = (userId: string) => count("SELECT count(*)::int AS n FROM post_saves WHERE user_id = $1", [userId]);
const postSaves = (postId: string) => count("SELECT count(*)::int AS n FROM post_saves WHERE post_id = $1", [postId]);

interface Listed {
  total: number | null;
  posts: { postId: string; saved: boolean; saveCount: number; liked: boolean; likeCount: number }[];
  nextCursor: string | null;
}
const list = async (who: User, kind: "saved" | "liked", query = ""): Promise<Listed> => {
  const response = await call(`/v1/me/${kind}-posts${query}`, who.token);
  expect(response.status).toBe(200);
  return (await response.json()) as Listed;
};
const listIds = async (who: User, kind: "saved" | "liked") => (await list(who, kind)).posts.map((p) => p.postId);

interface Saved {
  postId: string;
  saveCount: number;
  saved: boolean;
}
const detailSaves = async (who: User, postId: string) => {
  const response = await call(`/v1/posts/${postId}`, who.token);
  expect(response.status).toBe(200);
  const body = (await response.json()) as Saved;
  return { saveCount: body.saveCount, saved: body.saved };
};

describe("게시물 저장", () => {
  it("D1: 열린 게시물에 201, 다시 부르면 200 이고 줄은 하나다. 내 게시물도 저장하고 해제는 204 다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    const first = await savePost(viewer, postId);
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ status: "saved" });
    const again = await savePost(viewer, postId);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ status: "already" });
    expect(await postSaves(postId)).toBe(1);
    expect(await detailSaves(viewer, postId)).toEqual({ saveCount: 1, saved: true });
    expect(await detailSaves(author, postId)).toEqual({ saveCount: 1, saved: false });
    expect((await savePost(author, postId)).status).toBe(201);
    expect(await detailSaves(author, postId)).toEqual({ saveCount: 2, saved: true });
    expect((await unsavePost(viewer, postId)).status).toBe(204);
    expect((await unsavePost(viewer, postId)).status).toBe(204);
    expect(await detailSaves(viewer, postId)).toEqual({ saveCount: 1, saved: false });
  });

  it("D1: 나만 보기, 정지, 삭제 신청 작성자, 어느 쪽이든 차단, 팔로우하지 않은 「팔로워만」, 신고로 숨긴 게시물은 404 다", async () => {
    const viewer = await newUser();
    const privateAuthor = await newUser("only_me");
    const suspended = await newUser();
    const leaving = await newUser();
    const blockedByMe = await newUser();
    const blocksMe = await newUser();
    const followersAuthor = await newUser();
    const reported = await newUser();
    const posts = {
      private: (await newPost(privateAuthor)).postId,
      suspended: (await newPost(suspended)).postId,
      leaving: (await newPost(leaving)).postId,
      blockedByMe: (await newPost(blockedByMe)).postId,
      blocksMe: (await newPost(blocksMe)).postId,
      followers: (await newPost(followersAuthor, "followers")).postId,
      reported: (await newPost(reported)).postId,
    };
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    await admin.query(
      `UPDATE users SET status = 'deletion_pending', deletion_requested_at = $2, deletion_due_at = $2
       WHERE id = $1`,
      [leaving.userId, new Date(clock.getTime() + 7 * 86_400_000)],
    );
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [viewer.userId, blockedByMe.userId, blocksMe.userId, clock],
    );
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      posts.reported,
      clock,
    ]);
    for (const [name, postId] of Object.entries(posts)) {
      const response = await savePost(viewer, postId);
      expect(response.status, `${name}`).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
    }
    expect(await savesOf(viewer.userId)).toBe(0);
    expect((await savePost(viewer, randomUUID())).status).toBe(404);
    expect((await savePost(viewer, "not-a-uuid")).status).toBe(404);
    // 팔로우하면 「팔로워만」 게시물도 저장한다.
    expect((await call(`/v1/users/${followersAuthor.userId}/follow`, viewer.token, { method: "PUT" })).status).toBe(
      201,
    );
    expect((await savePost(viewer, posts.followers)).status).toBe(201);
  });

  it("D1: 저장한 뒤 닫힌 게시물도 해제하면 내 줄이 지워진다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    expect((await savePost(viewer, postId)).status).toBe(201);
    await setVisibility(author, "only_me");
    expect((await unsavePost(viewer, postId)).status).toBe(204);
    expect(await savesOf(viewer.userId)).toBe(0);
  });

  it("정지 계정은 세션에서 401 이고, 저장 함수도 account_inactive 로 줄을 만들지 않는다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [viewer.userId]);
    expect((await savePost(viewer, postId)).status).toBe(401);
    const [row] = await admin.query<{ outcome: string }>("SELECT nuno_save_post($1, $2, $3) AS outcome", [
      viewer.userId,
      postId,
      clock,
    ]);
    expect(row?.outcome).toBe("account_inactive");
    expect(await savesOf(viewer.userId)).toBe(0);
  });
});

describe("「저장」 탭 목록", () => {
  it("D2: 저장한 시각 최근 순이고 30장을 넘으면 다음 쪽으로 빠짐과 겹침 없이 이어진다. 둘째 쪽 total 도 같다", async () => {
    // 한 사람은 하루에 게시물 20개까지라 작성자 둘이 나눠 올린다.
    const authors = [await newUser(), await newUser()];
    const viewer = await newUser();
    const ids: string[] = [];
    for (let i = 0; i < 32; i += 1) ids.push((await newPost(authors[i % 2] as User)).postId);
    // 만든 순서와 다르게 저장한다: 뒤에서부터.
    const order = [...ids].reverse();
    for (const postId of order) expect((await savePost(viewer, postId)).status).toBe(201);

    const first = await list(viewer, "saved");
    expect(first.total).toBe(32);
    expect(first.posts).toHaveLength(30);
    expect(first.nextCursor).not.toBeNull();
    const second = await list(viewer, "saved", `?cursor=${first.nextCursor}`);
    expect(second.total).toBe(32);
    expect(second.nextCursor).toBeNull();
    const all = [...first.posts, ...second.posts].map((post) => post.postId);
    expect(all).toEqual([...order].reverse());
    expect(first.posts.every((post) => post.saved)).toBe(true);
  });

  it("D2: 나만 보기, 차단, 신고 숨김, 「이 게시물 숨기기」 한 게시물은 목록과 total 에서 빠지고, 다시 전체 공개면 돌아온다", async () => {
    const viewer = await newUser();
    const turnsPrivate = await newUser();
    const blocked = await newUser();
    const reported = await newUser();
    const hiddenByMe = await newUser();
    const stays = await newUser();
    const p = {
      private: (await newPost(turnsPrivate)).postId,
      blocked: (await newPost(blocked)).postId,
      reported: (await newPost(reported)).postId,
      hidden: (await newPost(hiddenByMe)).postId,
      stays: (await newPost(stays)).postId,
    };
    for (const postId of Object.values(p)) expect((await savePost(viewer, postId)).status).toBe(201);
    expect((await list(viewer, "saved")).total).toBe(5);

    await setVisibility(turnsPrivate, "only_me");
    expect((await call(`/v1/users/${blocked.userId}/block`, viewer.token, { method: "POST" })).status).toBe(200);
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [p.reported, clock]);
    expect((await call(`/v1/posts/${p.hidden}/hide`, viewer.token, { method: "POST" })).status).toBe(204);
    const closed = await list(viewer, "saved");
    expect(closed.posts.map((post) => post.postId)).toEqual([p.stays]);
    expect(closed.total).toBe(1);

    await setVisibility(turnsPrivate, "public");
    expect(await listIds(viewer, "saved")).toEqual([p.stays, p.private]);
  });

  it("빈 목록은 total 0 이고, 꼴이 틀린 커서와 쪽 크기는 400 이다. limit=1 은 한 장과 전체 수를 준다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    expect(await list(viewer, "saved")).toEqual({ total: 0, posts: [], nextCursor: null });
    for (const query of ["?cursor=abc", "?limit=0", "?limit=31", "?limit=x"]) {
      const response = await call(`/v1/me/saved-posts${query}`, viewer.token);
      expect(response.status, `${query}`).toBe(400);
    }
    const a = (await newPost(author)).postId;
    const b = (await newPost(author)).postId;
    expect((await savePost(viewer, a)).status).toBe(201);
    expect((await savePost(viewer, b)).status).toBe(201);
    const one = await list(viewer, "saved", "?limit=1");
    expect(one.total).toBe(2);
    expect(one.posts.map((post) => post.postId)).toEqual([b]);
    expect(one.nextCursor).not.toBeNull();
  });
});

describe("「좋아요」 탭 목록", () => {
  it("D3: 누른 시각 최근 순이고 닫힘 조건이 같다. 남이 누른 좋아요와 저장은 내 목록에 없다", async () => {
    const viewer = await newUser();
    const other = await newUser();
    const author = await newUser();
    const blocked = await newUser();
    const a = (await newPost(author)).postId;
    const b = (await newPost(author)).postId;
    const c = (await newPost(blocked)).postId;
    const othersOnly = (await newPost(author)).postId;
    for (const postId of [b, c, a]) expect((await likePost(viewer, postId)).status).toBe(201);
    expect((await likePost(other, othersOnly)).status).toBe(201);
    expect((await savePost(other, othersOnly)).status).toBe(201);
    const liked = await list(viewer, "liked");
    expect(liked.posts.map((post) => post.postId)).toEqual([a, c, b]);
    expect(liked.total).toBe(3);
    expect(liked.posts.every((post) => post.liked)).toBe(true);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      blocked.userId,
      viewer.userId,
      clock,
    ]);
    expect((await list(viewer, "liked")).posts.map((post) => post.postId)).toEqual([a, b]);
    expect(await listIds(viewer, "saved")).toEqual([]);
  });
});

describe("카드의 저장 상태", () => {
  it("D4: 피드, 상세, 남의 프로필, 탐색, 검색 카드에 saved, saveCount 가 있고 활성 계정 줄만 센다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const young = await newUser("only_me");
    const leaving = await newUser();
    const { postId } = await newPost(author);
    for (const who of [viewer, young, leaving]) expect((await savePost(who, postId)).status).toBe(201);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [leaving.userId]);
    const stranger = await newUser();

    expect(await detailSaves(viewer, postId)).toEqual({ saveCount: 2, saved: true });
    expect(await detailSaves(stranger, postId)).toEqual({ saveCount: 2, saved: false });

    const findCard = async (path: string, joiner: string): Promise<Saved | undefined> => {
      let next: string | null = null;
      for (let page = 0; page < 200; page += 1) {
        const response = await call(`${path}${next ? `${joiner}cursor=${next}` : ""}`, viewer.token);
        expect(response.status, `${path}`).toBe(200);
        const body = (await response.json()) as { posts: Saved[]; nextCursor: string | null };
        const found = body.posts.find((post) => post.postId === postId);
        if (found) return found;
        next = body.nextCursor;
        if (!next) return undefined;
      }
      return undefined;
    };
    for (const [path, joiner] of [
      ["/v1/feed?tab=recommended", "&"],
      ["/v1/explore/posts", "?"],
      ["/v1/explore/recommended", "?"],
      [`/v1/users/${author.userId}/posts`, "?"],
      ["/v1/me/saved-posts", "?"],
    ] as const) {
      const found = await findCard(path, joiner);
      expect({ path, saves: found && { saveCount: found.saveCount, saved: found.saved } }).toEqual({
        path,
        saves: { saveCount: 2, saved: true },
      });
    }
  });

  it("저장 수 함수는 보는 사람에게 닫힌 게시물 줄을 내지 않는다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const stranger = await newUser();
    const { postId } = await newPost(author);
    expect((await savePost(viewer, postId)).status).toBe(201);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      author.userId,
      stranger.userId,
      clock,
    ]);
    const rows = await admin.query("SELECT * FROM nuno_post_save_states($1, $2::uuid[])", [stranger.userId, [postId]]);
    expect(rows).toEqual([]);
  });
});

describe("차단, 계정 삭제, 지우기", () => {
  it("D5: 프로필 차단과 공유 링크 차단 모두 두 사람이 서로 둔 저장을 지우고, 차단을 풀어도 0건이다", async () => {
    for (const path of ["profile", "share"] as const) {
      const a = await newUser();
      const b = await newUser();
      const third = await newUser();
      const aPost = await newPost(a);
      const bPost = await newPost(b);
      expect((await savePost(a, bPost.postId)).status).toBe(201);
      expect((await savePost(b, aPost.postId)).status).toBe(201);
      expect((await savePost(third, bPost.postId)).status).toBe(201);
      if (path === "profile") {
        expect((await call(`/v1/users/${a.userId}/block`, b.token, { method: "POST" })).status).toBe(200);
      } else {
        const token = randomBytes(24).toString("base64url");
        await admin.query(
          `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [randomUUID(), token, a.userId, aPost.lookId, aPost.resultId, randomUUID(), clock, `u/${a.userId}/share/x.jpg`],
        );
        expect((await call(`/v1/share-links/${token}/block`, b.token, { method: "POST" })).status).toBe(200);
      }
      const between = await count(
        "SELECT count(*)::int AS n FROM post_saves WHERE user_id IN ($1, $2) AND post_id IN ($3, $4)",
        [a.userId, b.userId, aPost.postId, bPost.postId],
      );
      expect(between, `${path}`).toBe(0);
      expect(await postSaves(bPost.postId)).toBe(1);
      expect((await call(`/v1/blocks/${a.userId}/remove`, b.token, { method: "POST" })).status).toBeLessThan(300);
      expect(await savesOf(a.userId)).toBe(0);
      expect(await savesOf(b.userId)).toBe(0);
    }
  });

  it("D5: 계정 삭제 확정과 게시물 지우기는 저장 줄을 함께 지운다(CASCADE)", async () => {
    const leaving = await newUser();
    const other = await newUser();
    const { postId } = await newPost(leaving);
    const othersPost = await newPost(other);
    expect((await savePost(leaving, othersPost.postId)).status).toBe(201);
    expect((await savePost(other, postId)).status).toBe(201);
    await admin.query(
      `UPDATE users SET status = 'deletion_pending', deletion_requested_at = $2, deletion_due_at = $2,
         deletion_started_at = $2 WHERE id = $1`,
      [leaving.userId, new Date(clock.getTime() - 60_000)],
    );
    const [confirmed] = await admin.query<{ error_code: string | null }>(
      "SELECT * FROM nuno_deletion_confirm($1, $2)",
      [leaving.userId, clock],
    );
    expect(confirmed?.error_code).toBeNull();
    expect(await savesOf(leaving.userId)).toBe(0);
    expect(await postSaves(postId)).toBe(0);

    const kept = await newPost(other);
    expect((await savePost(other, kept.postId)).status).toBe(201);
    expect((await call(`/v1/posts/${kept.postId}`, other.token, { method: "DELETE" })).status).toBe(204);
    expect(await postSaves(kept.postId)).toBe(0);
    const actions = await admin.query<{ fk: string; action: string }>(
      `SELECT c.conrelid::regclass::text || '.' || a.attname AS fk, c.confdeltype::text AS action
       FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.conrelid = 'post_saves'::regclass
       ORDER BY 1`,
    );
    expect(actions).toEqual([
      { fk: "post_saves.post_id", action: "c" },
      { fk: "post_saves.user_id", action: "c" },
    ]);
  });
});

describe("스위치", () => {
  it("D7: feed_posts, profile_follow, lookbook_visibility 가운데 하나라도 꺼지면 저장 주소 넷이 503 switch_off 다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const { postId } = await newPost(author);
    expect((await savePost(viewer, postId)).status).toBe(201);
    for (const key of SWITCHES) {
      await setSwitch(key, false);
      try {
        for (const [path, method] of [
          [`/v1/posts/${postId}/save`, "PUT"],
          [`/v1/posts/${postId}/save`, "DELETE"],
          ["/v1/me/saved-posts", "GET"],
          ["/v1/me/liked-posts", "GET"],
        ] as const) {
          const response = await call(path, viewer.token, { method });
          expect(response.status, `${key} ${method} ${path}`).toBe(503);
          expect(await response.json()).toEqual({ error: "switch_off" });
        }
      } finally {
        await setSwitch(key, true);
      }
    }
    // 꺼진 동안 해제를 받지 않았으므로 줄은 그대로다.
    expect(await savesOf(viewer.userId)).toBe(1);
  });
});
