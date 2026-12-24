import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import { escalateOverdueReports } from "../safety/worker.ts";

// 홈 피드, 얼굴 줄, 게시물, 댓글, 숨김, 삭제, 게시물과 댓글 신고 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 결과 행 넣기, 상태 바꾸기, 스위치는 관리자로 한다. 2046년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2046-03-02T03:00:00Z");
let resultDir = "";
let clock = NOW;
let app: ReturnType<typeof createApp>;
const alerts = createMemoryOperatorAlert();

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const switchOn = async (key: string) =>
  (await admin.query<{ enabled: boolean }>("SELECT enabled FROM feature_switches WHERE key = $1", [key]))[0]
    ?.enabled;
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts", "create_share_link"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-feed-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, {
    devRoutes: true,
    now: () => clock,
    results: store,
    alerts,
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

async function newUser(visibility: "public" | "only_me" | null = "public", nickname: string | null = null) {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  const user = (await response.json()) as User;
  if (visibility) {
    const put = await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } });
    expect(put.status).toBe(200);
  }
  // 닉네임은 고유하다. 덤프 복원본으로 한 번 더 돌 때 앞선 줄과 부딪치지 않게 뒤에 난수를 붙인다.
  const name = nickname ? `${nickname}-${randomUUID().slice(0, 8)}` : null;
  if (name) await admin.query("UPDATE users SET nickname = $1 WHERE id = $2", [name, user.userId]);
  return { ...user, name };
}

const SAMPLE = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category });
const DIRECT = () => ({ id: `g:${randomUUID()}`, name: "직접 넣은 가방", category: "bag" });

/** 다 만든 결과 하나를 관리자로 넣고 「모든 룩」 에 저장한다(룩북은 비공개 기본값 그대로) */
async function savedLook(user: User, wornItems: unknown[] = [SAMPLE("w-knit", "니트", "top")]) {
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
    body: { wornItems },
  });
  expect(keep.status).toBe(200);
  return { lookId: ((await keep.json()) as { lookId: string }).lookId, resultId };
}

interface PostBody {
  lookId: string;
  body?: string;
  tags?: string[];
  sponsored?: boolean;
  visibility?: string;
  clientRequestId?: string;
}

const createPost = (user: User, body: PostBody) =>
  call("/v1/posts", user.token, {
    method: "POST",
    body: { visibility: "public", clientRequestId: randomUUID(), ...body },
  });

/** 룩 하나를 저장하고 게시물로 올린다 */
async function newPost(
  user: User,
  options: { visibility?: string; body?: string; wornItems?: unknown[] } = {},
) {
  const look = await savedLook(user, options.wornItems);
  const response = await createPost(user, {
    lookId: look.lookId,
    visibility: options.visibility ?? "public",
    body: options.body ?? "오늘 코디",
  });
  expect(response.status).toBe(201);
  return { ...look, postId: ((await response.json()) as { postId: string }).postId };
}

interface Card {
  postId: string;
  author: { userId: string; nickname: string | null; following: boolean; isMe: boolean };
  title: string;
  commentCount: number;
  sponsored: boolean;
  imageUrl: string;
}

/** 피드를 끝까지 넘겨 모든 카드를 모은다 */
async function feedCards(user: User, tab: "recommended" | "following" = "recommended"): Promise<Card[]> {
  const cards: Card[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 200; page += 1) {
    const response = await call(`/v1/feed?tab=${tab}${cursor ? `&cursor=${cursor}` : ""}`, user.token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { posts: Card[]; nextCursor: string | null };
    cards.push(...body.posts);
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return cards;
}
const feedIds = async (user: User, tab: "recommended" | "following" = "recommended") =>
  (await feedCards(user, tab)).map((card) => card.postId);

const follow = (who: User, target: string) => call(`/v1/users/${target}/follow`, who.token, { method: "PUT" });
const detail = (who: User, postId: string) => call(`/v1/posts/${postId}`, who.token);
const count = async (sql: string, params: unknown[]) =>
  (await admin.query<{ n: number }>(sql, params))[0]?.n;

describe("게시물 올리기", () => {
  it("D1: 내 룩이면 201, 같은 요청 다시 보내기는 200 과 같은 ID 이고 줄은 하나다", async () => {
    const a = await newUser("public", "리아");
    const look = await savedLook(a, [SAMPLE("w-knit", "니트", "top"), DIRECT()]);
    const clientRequestId = randomUUID();
    const body = {
      lookId: look.lookId,
      body: "주말 출근룩. 니트로 따뜻하게",
      tags: ["출근룩", "니트"],
      sponsored: true,
      clientRequestId,
    };
    const first = await createPost(a, body);
    expect(first.status).toBe(201);
    const { postId } = (await first.json()) as { postId: string };
    const again = await createPost(a, body);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ postId });
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE user_id = $1", [a.userId])).toBe(1);

    const shown = await detail(a, postId);
    expect(shown.status).toBe(200);
    const post = (await shown.json()) as Card & { body: string; tags: string[]; wornItems: unknown[] };
    expect(post.title).toBe("주말 출근룩");
    expect(post.body).toBe("주말 출근룩. 니트로 따뜻하게");
    expect(post.tags).toEqual(["출근룩", "니트"]);
    expect(post.sponsored).toBe(true);
    expect(post.author).toEqual({ userId: a.userId, nickname: a.name, following: false, isMe: true });
    // 주인이 직접 넣은 옷의 ID 는 게시물 사본에 없다.
    expect(post.wornItems).toEqual([
      { id: "s:w-knit", name: "니트", category: "top", direct: false },
      { id: null, name: "직접 넣은 가방", category: "bag", direct: true },
    ]);
    const [stored] = await admin.query<{ worn: string }>("SELECT worn_items::text AS worn FROM posts WHERE id = $1", [
      postId,
    ]);
    expect(stored?.worn).not.toContain("g:");
  });

  it("D1: 글이 없으면 제목은 「오늘의 코디」, 태그는 「오늘의코디」 다. 첫 문장은 줄바꿈 앞에서도 끊는다", async () => {
    const a = await newUser();
    const empty = await savedLook(a);
    const made = await createPost(a, { lookId: empty.lookId });
    const { postId } = (await made.json()) as { postId: string };
    const post = (await (await detail(a, postId)).json()) as { title: string; tags: string[] };
    expect(post).toMatchObject({ title: "오늘의 코디", tags: ["오늘의코디"] });

    const lined = await savedLook(a);
    const second = await createPost(a, { lookId: lined.lookId, body: "첫 줄\n둘째 줄" });
    const { postId: secondId } = (await second.json()) as { postId: string };
    expect(((await (await detail(a, secondId)).json()) as { title: string }).title).toBe("첫 줄");
  });

  it("D1: 남의 룩, 없는 룩, 숨기거나 지운 결과의 룩은 404 이고 줄이 생기지 않는다", async () => {
    const a = await newUser();
    const b = await newUser();
    const others = await savedLook(b);
    const hidden = await savedLook(a);
    await admin.query(
      "UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1",
      [hidden.resultId, NOW],
    );
    const deleted = await savedLook(a);
    await admin.query("UPDATE generation_results SET storage_state = 'deleted' WHERE id = $1", [deleted.resultId]);
    for (const lookId of [others.lookId, randomUUID(), hidden.lookId, deleted.lookId, "not-a-uuid"]) {
      const response = await createPost(a, { lookId });
      expect({ lookId, status: response.status }).toEqual({ lookId, status: 404 });
    }
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE user_id = $1", [a.userId])).toBe(0);
  });

  it("D1: 본문 301자, 태그 6개, 21자 태그, 목록 밖 공개 범위는 400 invalid_body 다", async () => {
    const a = await newUser();
    const look = await savedLook(a);
    const cases: Partial<PostBody>[] = [
      { body: "가".repeat(301) },
      { tags: ["a", "b", "c", "d", "e", "f"] },
      { tags: ["가".repeat(21)] },
      { tags: ["띄어 쓰기"] },
      { visibility: "friends" },
      { clientRequestId: "" },
    ];
    for (const extra of cases) {
      const response = await createPost(a, { lookId: look.lookId, ...extra });
      expect({ extra, status: response.status }).toEqual({ extra, status: 400 });
      expect(await response.json()).toEqual({ error: "invalid_body" });
    }
    // 경계 안쪽은 받는다.
    const ok = await createPost(a, { lookId: look.lookId, body: "가".repeat(300), tags: ["가".repeat(20)] });
    expect(ok.status).toBe(201);
  });

  it("D1: 정지나 삭제 신청 계정은 함수가 account_inactive 로 막는다(주소는 세션 단계에서 401)", async () => {
    // 두 상태의 세션은 requireUser 가 먼저 401 로 막는다. 세션이 살아 있는 사이의 경합은 함수가 막는지 nuno_api 로 바로 본다.
    for (const status of ["suspended", "deletion_pending"]) {
      const a = await newUser();
      const look = await savedLook(a);
      await admin.query("UPDATE users SET status = $2 WHERE id = $1", [a.userId, status]);
      expect((await createPost(a, { lookId: look.lookId })).status).toBe(401);
      const [row] = await api.query<{ error_code: string | null }>(
        "SELECT * FROM nuno_create_post($1, $2, 't', '', '{}', false, 'public', $3, NULL, $4::date, $5)",
        [a.userId, look.lookId, randomUUID(), "2046-03-01", NOW],
      );
      expect({ status, code: row?.error_code }).toEqual({ status, code: "account_inactive" });
    }
  });

  it("D1: 그날 21번째 게시물은 429 too_many 다. 20번째 요청을 다시 보내면 200 과 같은 ID 다", async () => {
    const a = await newUser();
    const look = await savedLook(a);
    let lastRequest = "";
    let lastId = "";
    for (let i = 0; i < 20; i += 1) {
      lastRequest = randomUUID();
      const response = await createPost(a, { lookId: look.lookId, clientRequestId: lastRequest });
      expect(response.status).toBe(201);
      lastId = ((await response.json()) as { postId: string }).postId;
    }
    const over = await createPost(a, { lookId: look.lookId });
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "too_many" });
    const retry = await createPost(a, { lookId: look.lookId, clientRequestId: lastRequest });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ postId: lastId });
    // 한국 날짜가 바뀌면 다시 올린다(2046-03-02 15:00Z 가 03-03 자정).
    clock = new Date("2046-03-02T15:00:00Z");
    try {
      expect((await createPost(a, { lookId: look.lookId })).status).toBe(201);
    } finally {
      clock = NOW;
    }
  });
});

describe("피드와 게시물 열림", () => {
  it("D2: 「추천」 은 열린 게시물만 최근 순으로 주고, 「팔로잉」 은 팔로우한 사람과 내 것만이다", async () => {
    const viewer = await newUser("public", "보는이");
    const followed = await newUser("public", "팔로우함");
    const stranger = await newUser("public", "모르는이");
    expect((await follow(viewer, followed.userId)).status).toBe(201);

    const mine = await newPost(viewer);
    const followedPublic = await newPost(followed);
    const followedFollowers = await newPost(followed, { visibility: "followers" });
    const followedOnlyMe = await newPost(followed, { visibility: "only_me" });
    const strangerPublic = await newPost(stranger);
    const strangerFollowers = await newPost(stranger, { visibility: "followers" });

    const closedAuthors: { label: string; post: string }[] = [];
    for (const [label, change] of [
      ["only_me", "UPDATE users SET profile_visibility = 'only_me' WHERE id = $1"],
      ["unset", "UPDATE users SET profile_visibility = NULL WHERE id = $1"],
      ["suspended", "UPDATE users SET status = 'suspended' WHERE id = $1"],
      ["deletion_pending", "UPDATE users SET status = 'deletion_pending' WHERE id = $1"],
    ] as const) {
      const author = await newUser();
      const { postId } = await newPost(author);
      await admin.query(change, [author.userId]);
      closedAuthors.push({ label, post: postId });
    }
    const blockedByMe = await newUser();
    const blockedPost = await newPost(blockedByMe);
    const blocksMe = await newUser();
    const blocksMePost = await newPost(blocksMe);
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [viewer.userId, blockedByMe.userId, blocksMe.userId, NOW],
    );
    const reportHidden = await newPost(stranger);
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      reportHidden.postId,
      NOW,
    ]);
    const resultHidden = await newPost(stranger);
    await admin.query(
      "UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1",
      [resultHidden.resultId, NOW],
    );
    const iHid = await newPost(stranger);
    expect((await call(`/v1/posts/${iHid.postId}/hide`, viewer.token, { method: "POST" })).status).toBe(204);

    const recommended = await feedIds(viewer);
    const open = [mine, followedPublic, followedFollowers, strangerPublic].map((post) => post.postId);
    for (const id of open) expect(recommended).toContain(id);
    const closed = [
      followedOnlyMe.postId,
      strangerFollowers.postId,
      ...closedAuthors.map((row) => row.post),
      blockedPost.postId,
      blocksMePost.postId,
      reportHidden.postId,
      resultHidden.postId,
    ];
    for (const id of [...closed, iHid.postId]) expect(recommended).not.toContain(id);
    // 「이 게시물 숨기기」 는 내 피드에서만 뺀다. 링크로 열면 상세는 열린다.
    expect((await detail(viewer, iHid.postId)).status).toBe(200);
    for (const id of closed) {
      const response = await detail(viewer, id);
      expect({ id, status: response.status }).toEqual({ id, status: 404 });
      expect(await response.json()).toEqual({ error: "not_found" });
    }

    // 최근 순이다(같은 시각이면 ID 내림차순).
    const [rows] = [
      await admin.query<{ id: string }>(
        "SELECT id FROM posts WHERE id = ANY($1) ORDER BY created_at DESC, id DESC",
        [open],
      ),
    ];
    expect(recommended.filter((id) => open.includes(id))).toEqual(rows.map((row) => row.id));

    const following = await feedIds(viewer, "following");
    expect(following.filter((id) => open.includes(id)).sort()).toEqual(
      [mine.postId, followedPublic.postId, followedFollowers.postId].sort(),
    );
    expect(following).not.toContain(strangerPublic.postId);

    // 작성자 계정을 「전체 공개」 로 되돌리면 다시 보인다.
    const back = closedAuthors.find((row) => row.label === "only_me");
    if (!back) throw new Error("only_me 작성자가 없다");
    await admin.query(
      "UPDATE users SET profile_visibility = 'public' WHERE id = (SELECT user_id FROM posts WHERE id = $1)",
      [back.post],
    );
    expect((await detail(viewer, back.post)).status).toBe(200);

    // 카드에 작성자, 팔로우 여부, 그림 주소가 있다.
    const card = (await feedCards(viewer, "following")).find((post) => post.postId === followedPublic.postId);
    expect(card).toMatchObject({
      author: { userId: followed.userId, nickname: followed.name, following: true, isMe: false },
      title: "오늘 코디",
      commentCount: 0,
      sponsored: false,
    });
    expect(card?.imageUrl).toMatch(/^http:\/\/api\.test\/v1\/files\//);
  });

  it("D2: 커서로 받은 다음 쪽은 앞 쪽과 겹치지 않고 빠지는 게시물이 없다", async () => {
    const viewer = await newUser();
    const author = await newUser();
    expect((await follow(viewer, author.userId)).status).toBe(201);
    const look = await savedLook(author);
    const made: string[] = [];
    for (let i = 0; i < 23; i += 1) {
      // 하루 상한(20건)에 걸리지 않게 하루씩 띄운다.
      clock = new Date(NOW.getTime() + (i + 10) * 24 * 60 * 60 * 1000);
      const response = await createPost(author, { lookId: look.lookId });
      expect(response.status).toBe(201);
      made.push(((await response.json()) as { postId: string }).postId);
    }
    clock = NOW;
    const first = (await (await call("/v1/feed?tab=following", viewer.token)).json()) as {
      posts: Card[];
      nextCursor: string | null;
    };
    expect(first.posts).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (
      await call(`/v1/feed?tab=following&cursor=${first.nextCursor}`, viewer.token)
    ).json()) as { posts: Card[]; nextCursor: string | null };
    const firstIds = first.posts.map((post) => post.postId);
    const secondIds = second.posts.map((post) => post.postId);
    expect(secondIds.filter((id) => firstIds.includes(id))).toEqual([]);
    expect([...firstIds, ...secondIds]).toEqual([...made].reverse());
    expect(second.nextCursor).toBeNull();
    expect((await call("/v1/feed?tab=following&cursor=xx", viewer.token)).status).toBe(400);
    expect((await call("/v1/feed?tab=popular", viewer.token)).status).toBe(400);
  });

  it("얼굴 줄은 팔로우한 사람마다 가장 최근 게시물 하나를 최근 순으로 준다", async () => {
    const viewer = await newUser();
    const older = await newUser("public", "먼저");
    const newer = await newUser("public", "나중");
    const notFollowed = await newUser();
    for (const target of [older, newer]) expect((await follow(viewer, target.userId)).status).toBe(201);
    clock = new Date(NOW.getTime() + 1000);
    await newPost(older);
    clock = new Date(NOW.getTime() + 2000);
    const olderLatest = await newPost(older);
    clock = new Date(NOW.getTime() + 3000);
    const newerOnly = await newPost(newer);
    await newPost(notFollowed);
    clock = NOW;
    const response = await call("/v1/feed/stories", viewer.token);
    expect(response.status).toBe(200);
    const { stories } = (await response.json()) as {
      stories: { postId: string; author: { userId: string; nickname: string | null } }[];
    };
    expect(stories.map((story) => [story.postId, story.author.nickname])).toEqual([
      [newerOnly.postId, newer.name],
      [olderLatest.postId, older.name],
    ]);
  });
});

describe("댓글", () => {
  it("D3: 댓글 달기, 목록, 수, 삭제, 숨기기", async () => {
    const author = await newUser("public", "작성자");
    const a = await newUser("public", "에이");
    const { postId } = await newPost(author);
    const comment = (who: User, body: unknown) =>
      call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body } });

    const firstResponse = await comment(a, "예뻐요");
    expect(firstResponse.status).toBe(201);
    const first = ((await firstResponse.json()) as { commentId: string }).commentId;
    clock = new Date(NOW.getTime() + 1000);
    const authorReply = ((await (await comment(author, "고마워요")).json()) as { commentId: string }).commentId;
    clock = NOW;
    for (const bad of ["", "   ", "가".repeat(301), 3]) {
      expect((await comment(a, bad)).status).toBe(400);
    }
    expect((await comment(a, "가".repeat(300))).status).toBe(201);

    const list = async (who: User) => {
      const response = await call(`/v1/posts/${postId}/comments`, who.token);
      expect(response.status).toBe(200);
      return ((await response.json()) as {
        comments: { commentId: string; body: string; isPostAuthor: boolean; isMine: boolean }[];
      }).comments;
    };
    const rows = await list(a);
    expect(rows).toHaveLength(3);
    // 최근 순이다.
    expect(rows[0]).toMatchObject({ commentId: authorReply, isPostAuthor: true, isMine: false });
    expect(rows.find((row) => row.commentId === first)).toMatchObject({ isPostAuthor: false, isMine: true });
    const shown = (await (await detail(a, postId)).json()) as { commentCount: number };
    expect(shown.commentCount).toBe(3);

    // 남의 댓글은 지우지 못하고, 남의 게시물 댓글은 숨기지 못한다.
    expect((await call(`/v1/comments/${authorReply}`, a.token, { method: "DELETE" })).status).toBe(404);
    expect((await call(`/v1/comments/${authorReply}/hide`, a.token, { method: "POST" })).status).toBe(404);
    expect((await call(`/v1/comments/${first}`, a.token, { method: "DELETE" })).status).toBe(204);
    const second = ((await (await comment(a, "둘째")).json()) as { commentId: string }).commentId;
    expect((await call(`/v1/comments/${second}/hide`, author.token, { method: "POST" })).status).toBe(204);
    const after = await list(a);
    expect(after.map((row) => row.commentId)).not.toContain(first);
    expect(after.map((row) => row.commentId)).not.toContain(second);
    const feedCard = (await feedCards(a)).find((post) => post.postId === postId);
    expect(feedCard?.commentCount).toBe(after.length);
  });

  it("D3: 댓글 목록은 100줄씩 나눠 주고, 총수는 상세의 댓글 수와 같다", async () => {
    const author = await newUser("public", "작성자");
    const a = await newUser("public", "에이");
    const { postId } = await newPost(author);
    const written: string[] = [];
    // 같은 시각에 단 댓글도 커서가 ID 로 이어 준다.
    for (let i = 0; i < 102; i += 1) {
      const response = await call(`/v1/posts/${postId}/comments`, a.token, { method: "POST", body: { body: `댓글 ${i}` } });
      expect(response.status).toBe(201);
      written.push(((await response.json()) as { commentId: string }).commentId);
    }
    type Page = { total: number; nextCursor: string | null; comments: { commentId: string }[] };
    const page = async (cursor?: string) => {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const response = await call(`/v1/posts/${postId}/comments${query}`, author.token);
      expect(response.status).toBe(200);
      return (await response.json()) as Page;
    };
    const first = await page();
    expect(first.total).toBe(102);
    expect(first.comments).toHaveLength(100);
    expect(first.nextCursor).not.toBeNull();
    const second = await page(first.nextCursor ?? undefined);
    expect(second.total).toBe(102);
    expect(second.comments).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const seen = [...first.comments, ...second.comments].map((row) => row.commentId);
    expect(new Set(seen).size).toBe(102);
    expect([...seen].sort()).toEqual([...written].sort());
    const shown = (await (await detail(author, postId)).json()) as { commentCount: number };
    expect(shown.commentCount).toBe(102);
    expect((await call(`/v1/posts/${postId}/comments?cursor=nope`, author.token)).status).toBe(400);
  });

  it("D3: 나만 보기 계정은 남의 게시물에 403 account_private, 내 게시물에는 단다. 닫힌 게시물은 404 다", async () => {
    const author = await newUser();
    const { postId } = await newPost(author);
    const young = await newUser("only_me");
    const denied = await call(`/v1/posts/${postId}/comments`, young.token, { method: "POST", body: { body: "안녕" } });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "account_private" });
    const own = await newPost(young);
    expect(
      (await call(`/v1/posts/${own.postId}/comments`, young.token, { method: "POST", body: { body: "내 글" } }))
        .status,
    ).toBe(201);
    const stranger = await newUser();
    expect(
      (await call(`/v1/posts/${own.postId}/comments`, stranger.token, { method: "POST", body: { body: "x" } }))
        .status,
    ).toBe(404);
    expect((await call(`/v1/posts/${own.postId}/comments`, stranger.token)).status).toBe(404);
  });

  it("D3: 차단 사이의 댓글과 나만 보기로 바꾼 사람의 댓글은 목록과 수에서 빠진다", async () => {
    const author = await newUser();
    const viewer = await newUser();
    const blocked = await newUser();
    const privateLater = await newUser();
    const { postId } = await newPost(author);
    for (const who of [blocked, privateLater, viewer]) {
      expect(
        (await call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body: "댓글" } })).status,
      ).toBe(201);
    }
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      viewer.userId,
      blocked.userId,
      NOW,
    ]);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [privateLater.userId]);
    const { comments } = (await (await call(`/v1/posts/${postId}/comments`, viewer.token)).json()) as {
      comments: { author: { userId: string } }[];
    };
    expect(comments.map((row) => row.author.userId)).toEqual([viewer.userId]);
    expect(((await (await detail(viewer, postId)).json()) as { commentCount: number }).commentCount).toBe(1);
  });

  it("D3: 그날 201번째 댓글은 429 too_many 다", async () => {
    const author = await newUser();
    const a = await newUser();
    const { postId } = await newPost(author);
    await admin.query(
      `INSERT INTO post_comments (post_id, user_id, body, created_at)
       SELECT $1, $2, 'x', $3 FROM generate_series(1, 200)`,
      [postId, a.userId, NOW],
    );
    const over = await call(`/v1/posts/${postId}/comments`, a.token, { method: "POST", body: { body: "하나 더" } });
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "too_many" });
  });
});

describe("게시물과 댓글 신고", () => {
  const report = (who: User, targetKind: string, targetId: string, reason = "other") =>
    call("/v1/reports", who.token, { method: "POST", body: { targetKind, targetId, reason } });

  it("D4: 게시물과 댓글 신고는 201, 다시 보내면 409, 보이지 않으면 404 이고 줄이 없다", async () => {
    const author = await newUser();
    const reporter = await newUser();
    const { postId } = await newPost(author);
    const commenter = await newUser();
    const commentId = (
      (await (
        await call(`/v1/posts/${postId}/comments`, commenter.token, { method: "POST", body: { body: "댓글" } })
      ).json()) as { commentId: string }
    ).commentId;

    expect((await report(reporter, "post", postId)).status).toBe(201);
    const again = await report(reporter, "post", postId, "impersonation");
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_reported" });
    expect((await report(reporter, "comment", commentId)).status).toBe(201);
    expect((await report(reporter, "comment", commentId)).status).toBe(409);
    // 신고만으로는 숨기지 않는다.
    expect((await detail(reporter, postId)).status).toBe(200);

    const followersOnly = await newPost(author, { visibility: "followers" });
    const stranger = await newUser();
    expect((await report(stranger, "post", followersOnly.postId)).status).toBe(404);
    expect((await report(stranger, "post", randomUUID())).status).toBe(404);
    expect((await report(stranger, "comment", randomUUID())).status).toBe(404);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [commenter.userId]);
    expect((await report(stranger, "comment", commentId)).status).toBe(404);
    expect(await count("SELECT count(*)::int AS n FROM reports WHERE reporter_id = $1", [stranger.userId])).toBe(0);
    expect((await report(stranger, "share_link", postId)).status).toBe(400);
  });

  it("D4: 바로 숨기는 사유의 게시물 신고는 게시물, 결과, 공유 링크를 닫고 작성자는 링크를 새로 만들지 못한다", async () => {
    const author = await newUser();
    const reporter = await newUser();
    const other = await newUser();
    const post = await newPost(author);
    const spare = await savedLook(author);
    const [link] = await admin.query<{ id: string }>(
      `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        randomUUID(),
        randomBytes(24).toString("base64url"),
        author.userId,
        post.lookId,
        post.resultId,
        randomUUID(),
        NOW,
        `u/${author.userId}/share/${randomUUID()}.jpg`,
      ],
    );
    alerts.sent.length = 0;
    const response = await report(reporter, "post", post.postId, "child_safety");
    expect(response.status).toBe(201);
    expect(alerts.sent.map((row) => [row.kind, row.message])).toEqual([
      ["report_hidden", "바로 숨기는 사유의 신고가 들어와 게시물과 그 완성 룩을 숨겼어요"],
    ]);
    const [row] = await admin.query<{ post_reason: string; result_reason: string; revoke: string }>(
      `SELECT p.hidden_reason AS post_reason, g.hidden_reason AS result_reason, s.revoke_reason AS revoke
       FROM posts p JOIN generation_results g ON g.id = p.result_id JOIN share_links s ON s.id = $2
       WHERE p.id = $1`,
      [post.postId, link?.id],
    );
    expect(row).toEqual({ post_reason: "report", result_reason: "report", revoke: "report" });
    expect(await feedIds(other)).not.toContain(post.postId);
    expect((await detail(other, post.postId)).status).toBe(404);
    // 결과 신고와 같이 작성자의 다른 룩으로도 공유 링크를 만들지 못한다.
    const share = await call("/v1/share-links", author.token, {
      method: "POST",
      body: { lookId: spare.lookId, clientRequestId: randomUUID() },
    });
    expect(share.status).toBe(403);
    expect(await share.json()).toEqual({ error: "report_blocked" });
  });

  it("D4: 바로 숨기는 사유의 댓글 신고는 그 댓글만 뺀다", async () => {
    const author = await newUser();
    const reporter = await newUser();
    const commenter = await newUser();
    const { postId } = await newPost(author);
    const add = async (who: User, body: string) =>
      (
        (await (await call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body } })).json()) as {
          commentId: string;
        }
      ).commentId;
    const bad = await add(commenter, "나쁜 댓글");
    const fine = await add(commenter, "괜찮은 댓글");
    alerts.sent.length = 0;
    expect((await report(reporter, "comment", bad, "sexual")).status).toBe(201);
    expect(alerts.sent.map((row) => row.message)).toEqual(["바로 숨기는 사유의 신고가 들어와 댓글을 숨겼어요"]);
    const { comments } = (await (await call(`/v1/posts/${postId}/comments`, author.token)).json()) as {
      comments: { commentId: string }[];
    };
    expect(comments.map((row) => row.commentId)).toEqual([fine]);
    expect((await detail(reporter, postId)).status).toBe(200);
  });

  it("D4: 24시간 밀린 게시물 신고는 feed_posts 를 끄고 create_share_link 는 그대로 둔다", async () => {
    const t0 = new Date("2046-06-01T01:00:00Z");
    // 앞선 시험이 남긴 미처리 신고를 이 시각 기준으로 먼저 알려 둔다.
    await escalateOverdueReports({ db: api, now: () => t0, alerts: createMemoryOperatorAlert() });
    for (const key of SWITCHES) await setSwitch(key, true);
    try {
      clock = t0;
      const author = await newUser();
      const reporter = await newUser();
      const { postId } = await newPost(author);
      expect((await report(reporter, "post", postId)).status).toBe(201);
      const [row] = await admin.query<{ id: string }>("SELECT id FROM reports WHERE reporter_id = $1", [
        reporter.userId,
      ]);
      // 덤프 복원본에는 앞선 판의 같은 시각 신고가 남아 있다. 이 신고만 밀리게 남은 것은 처리한 것으로 적는다.
      await admin.query(
        "UPDATE reports SET handled_at = $2 WHERE handled_at IS NULL AND escalated_at IS NULL AND id <> $1",
        [row?.id, t0],
      );
      const memory = createMemoryOperatorAlert();
      const DAY = 24 * 60 * 60 * 1000;
      expect(await escalateOverdueReports({ db: api, now: () => new Date(t0.getTime() + DAY), alerts: memory })).toBe(
        1,
      );
      expect(memory.sent).toEqual([
        {
          kind: "report_overdue",
          ref: row?.id,
          message: "24시간 넘게 처리하지 않은 신고가 있어 「피드와 게시물」 를 껐어요",
        },
      ]);
      expect(await switchOn("feed_posts")).toBe(false);
      expect(await switchOn("create_share_link")).toBe(true);
    } finally {
      clock = NOW;
      for (const key of SWITCHES) await setSwitch(key, true);
    }
  });
});

describe("숨김, 삭제, 계정 삭제", () => {
  it("D5: 숨긴 게시물은 내 두 피드에서 빠지고 다른 계정 피드에는 남는다. 내 게시물과 닫힌 게시물은 숨기지 못한다", async () => {
    const a = await newUser();
    const c = await newUser();
    const author = await newUser();
    expect((await follow(a, author.userId)).status).toBe(201);
    const { postId } = await newPost(author);
    expect((await call(`/v1/posts/${postId}/hide`, a.token, { method: "POST" })).status).toBe(204);
    expect(await feedIds(a)).not.toContain(postId);
    expect(await feedIds(a, "following")).not.toContain(postId);
    expect(await feedIds(c)).toContain(postId);
    const own = await newPost(a);
    expect((await call(`/v1/posts/${own.postId}/hide`, a.token, { method: "POST" })).status).toBe(404);
    const closed = await newPost(author, { visibility: "only_me" });
    expect((await call(`/v1/posts/${closed.postId}/hide`, c.token, { method: "POST" })).status).toBe(404);
  });

  it("D5: 내 게시물 삭제는 204 이고 댓글이 0건이며 룩북 룩은 남는다. 남의 게시물 삭제는 404 다", async () => {
    const a = await newUser();
    const b = await newUser();
    const post = await newPost(a);
    expect(
      (await call(`/v1/posts/${post.postId}/comments`, b.token, { method: "POST", body: { body: "댓글" } })).status,
    ).toBe(201);
    expect((await call(`/v1/posts/${post.postId}`, b.token, { method: "DELETE" })).status).toBe(404);
    expect((await call(`/v1/posts/${post.postId}`, a.token, { method: "DELETE" })).status).toBe(204);
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE id = $1", [post.postId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM post_comments WHERE post_id = $1", [post.postId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM looks WHERE id = $1", [post.lookId])).toBe(1);
  });

  it("D5: 계정 삭제 확정 뒤 그 사용자의 게시물, 댓글, 숨김 줄은 0건이다", async () => {
    const leaving = await newUser();
    const other = await newUser();
    const { postId } = await newPost(leaving);
    const othersPost = await newPost(other);
    expect(
      (await call(`/v1/posts/${othersPost.postId}/comments`, leaving.token, { method: "POST", body: { body: "x" } }))
        .status,
    ).toBe(201);
    expect((await call(`/v1/posts/${othersPost.postId}/hide`, leaving.token, { method: "POST" })).status).toBe(204);
    expect(
      (await call(`/v1/posts/${postId}/comments`, other.token, { method: "POST", body: { body: "y" } })).status,
    ).toBe(201);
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
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE user_id = $1", [leaving.userId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM post_comments WHERE user_id = $1", [leaving.userId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM post_comments WHERE post_id = $1", [postId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM hidden_posts WHERE user_id = $1", [leaving.userId])).toBe(0);
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE id = $1", [othersPost.postId])).toBe(1);
  });
});

describe("남의 프로필 게시물", () => {
  it("열린 프로필이면 그 사람의 열린 게시물 수와 목록을 주고, 닫힌 프로필은 404 다", async () => {
    const viewer = await newUser();
    const owner = await newUser();
    const first = await newPost(owner);
    await newPost(owner, { visibility: "followers" });
    await newPost(owner, { visibility: "only_me" });
    const response = await call(`/v1/users/${owner.userId}/posts`, viewer.token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { count: number; posts: { postId: string }[] };
    expect(body.count).toBe(1);
    expect(body.posts.map((post) => post.postId)).toEqual([first.postId]);
    expect((await follow(viewer, owner.userId)).status).toBe(201);
    expect(((await (await call(`/v1/users/${owner.userId}/posts`, viewer.token)).json()) as { count: number }).count)
      .toBe(2);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [owner.userId]);
    expect((await call(`/v1/users/${owner.userId}/posts`, viewer.token)).status).toBe(404);
    const empty = await newUser();
    expect(await (await call(`/v1/users/${empty.userId}/posts`, viewer.token)).json()).toEqual({
      count: 0,
      posts: [],
      nextCursor: null,
    });
  });

  it("31개를 올린 사람의 게시물은 30개와 1개로 나눠 오고, 겹치거나 빠지지 않는다", async () => {
    const viewer = await newUser();
    const owner = await newUser();
    const look = await savedLook(owner);
    const made: string[] = [];
    for (let i = 0; i < 31; i += 1) {
      // 하루 상한(20건)에 걸리지 않게 하루씩 띄운다.
      clock = new Date(NOW.getTime() + (i + 10) * 24 * 60 * 60 * 1000);
      const response = await createPost(owner, { lookId: look.lookId });
      expect(response.status).toBe(201);
      made.push(((await response.json()) as { postId: string }).postId);
    }
    clock = NOW;
    interface Page {
      count: number;
      posts: { postId: string }[];
      nextCursor: string | null;
    }
    const path = `/v1/users/${owner.userId}/posts`;
    const first = (await (await call(path, viewer.token)).json()) as Page;
    expect(first.posts).toHaveLength(30);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (await call(`${path}?cursor=${first.nextCursor}`, viewer.token)).json()) as Page;
    expect([...first.posts, ...second.posts].map((post) => post.postId)).toEqual([...made].reverse());
    expect(second.nextCursor).toBeNull();
    expect([first.count, second.count]).toEqual([31, 31]);
    expect((await call(`${path}?cursor=xx`, viewer.token)).status).toBe(400);

    // 올린 사람이 보는 마이 「내 게시물」 도 같은 두 쪽이다.
    const mine = (await (await call("/v1/me/posts", owner.token)).json()) as Page;
    const rest = (await (await call(`/v1/me/posts?cursor=${mine.nextCursor}`, owner.token)).json()) as Page;
    expect([mine.posts.length, rest.posts.length]).toEqual([30, 1]);
    expect([...mine.posts, ...rest.posts].map((post) => post.postId)).toEqual([...made].reverse());
    expect(rest.nextCursor).toBeNull();
  });
});

describe("내 게시물", () => {
  it("O6: 공개 범위와 상관없이 내 게시물만 최근 순으로 주고, 로그인하지 않으면 401 이다", async () => {
    const me = await newUser();
    const other = await newUser();
    const shown = await newPost(me);
    clock = new Date(NOW.getTime() + 60_000);
    const hidden = await newPost(me, { visibility: "only_me" });
    clock = NOW;
    await newPost(other);
    const response = await call("/v1/me/posts", me.token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { count: number; posts: { postId: string }[]; nextCursor: string | null };
    expect(body.count).toBe(2);
    expect(body.posts.map((post) => post.postId)).toEqual([hidden.postId, shown.postId]);
    expect(body.nextCursor).toBeNull();
    // 계정이 「나만 보기」 여도 나에게는 보인다.
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [me.userId]);
    expect(((await (await call("/v1/me/posts", me.token)).json()) as { count: number }).count).toBe(2);
    expect((await call("/v1/me/posts", "wrong-token")).status).toBe(401);
    expect((await call("/v1/me/posts?cursor=xx", me.token)).status).toBe(400);
  });
});

describe("스위치", () => {
  it("D7: feed_posts, profile_follow, lookbook_visibility 가운데 하나라도 꺼지면 피드, 게시물, 댓글, 신고 주소는 503 이고, 내 글 삭제는 받는다", async () => {
    const a = await newUser();
    const author = await newUser();
    const post = await newPost(author);
    const mine = await newPost(author);
    const look = await savedLook(a);
    const myComment = (
      (await (
        await call(`/v1/posts/${post.postId}/comments`, author.token, { method: "POST", body: { body: "지울 댓글" } })
      ).json()) as { commentId: string }
    ).commentId;
    const paths: [string, string, unknown?][] = [
      ["GET", "/v1/feed"],
      ["GET", "/v1/feed/stories"],
      ["POST", "/v1/posts", { lookId: look.lookId, visibility: "public", clientRequestId: randomUUID() }],
      ["GET", `/v1/posts/${post.postId}`],
      ["POST", `/v1/posts/${post.postId}/hide`],
      ["GET", `/v1/posts/${post.postId}/comments`],
      ["POST", `/v1/posts/${post.postId}/comments`, { body: "x" }],
      ["POST", `/v1/comments/${randomUUID()}/hide`],
      ["GET", `/v1/users/${author.userId}/posts`],
      ["GET", "/v1/me/posts"],
      ["POST", "/v1/reports", { targetKind: "post", targetId: post.postId, reason: "other" }],
      ["POST", "/v1/reports", { targetKind: "comment", targetId: randomUUID(), reason: "other" }],
    ];
    try {
      for (const key of ["feed_posts", "profile_follow", "lookbook_visibility"]) {
        for (const other of SWITCHES) await setSwitch(other, true);
        await setSwitch(key, false);
        for (const [method, path, body] of paths) {
          const response = await call(path, a.token, { method, body });
          expect({ key, method, path, status: response.status }).toEqual({ key, method, path, status: 503 });
          expect(await response.json()).toEqual({ error: "switch_off" });
        }
      }
      // 내 게시물과 내 댓글 지우기는 스위치가 꺼진 동안에도 받는다. 남의 것은 그대로 404 다.
      await setSwitch("feed_posts", false);
      expect((await call(`/v1/posts/${mine.postId}`, a.token, { method: "DELETE" })).status).toBe(404);
      expect((await call(`/v1/comments/${myComment}`, a.token, { method: "DELETE" })).status).toBe(404);
      expect((await call(`/v1/posts/${mine.postId}`, author.token, { method: "DELETE" })).status).toBe(204);
      expect((await call(`/v1/comments/${myComment}`, author.token, { method: "DELETE" })).status).toBe(204);
      expect(await count("SELECT count(*)::int AS n FROM posts WHERE id = $1", [mine.postId])).toBe(0);
      expect(await count("SELECT count(*)::int AS n FROM post_comments WHERE id = $1", [myComment])).toBe(0);
      // 결과 신고는 피드 스위치와 상관없다.
      const result = await call("/v1/reports", a.token, {
        method: "POST",
        body: { targetKind: "generation_result", targetId: randomUUID(), reason: "other" },
      });
      expect(result.status).toBe(404);
    } finally {
      for (const key of SWITCHES) await setSwitch(key, true);
    }
    expect(await count("SELECT count(*)::int AS n FROM posts WHERE user_id = $1", [a.userId])).toBe(0);
  });

  it("D7: 판만 적용한 DB 의 스위치 목록에 feed_posts 가 있다", async () => {
    const switches = (await (await app.request("/v1/feature-switches")).json()) as {
      switches: { key: string }[];
    };
    expect(switches.switches.map((row) => row.key)).toContain("feed_posts");
  });
});

describe("권한", () => {
  it("D6: nuno_api 는 세 표와 열림 판정에 닿지 못한다", async () => {
    for (const sql of [
      "SELECT count(*) FROM posts",
      "SELECT count(*) FROM post_comments",
      "SELECT count(*) FROM hidden_posts",
      "SELECT nuno_post_visible(gen_random_uuid(), gen_random_uuid())",
      "SELECT nuno_feed_on()",
    ]) {
      const error = await api.query(sql).catch((caught: unknown) => caught);
      expect({ sql, code: (error as { code?: string }).code }).toEqual({ sql, code: "42501" });
    }
  });
});
