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

// 하단 탭 「탐색」 과 탐색 검색 주소 시험. 실제 Postgres 에 붙고 2047년 시각을 쓴다.
// 같은 DB 에 다른 시험 파일과 덤프 복원 전 첫 회의 줄이 남아 있다. 그래서 이 회의 닉네임과 검색어에 RUN 글자를 넣고,
// 순서는 이 회에 만든 줄끼리만 비교한다. 시각은 앞 회의 2047년 줄보다 10일 뒤에서 시작해 7일 창에 앞 회 줄이 들지 않게 한다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const RUN = randomBytes(3).toString("hex");
const BASE = new Date("2047-02-01T03:00:00Z");
let clock = BASE;
let resultDir = "";
let app: ReturnType<typeof createApp>;
const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];
const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const tick = (minutes = 1) => {
  clock = new Date(clock.getTime() + minutes * 60_000);
};

beforeAll(async () => {
  const [latest] = await admin.query<{ at: Date | null }>(
    `SELECT max(at) AS at FROM (
       SELECT max(created_at) AS at FROM posts WHERE created_at >= $1
       UNION ALL SELECT max(created_at) FROM follows WHERE created_at >= $1
     ) s`,
    [BASE],
  );
  if (latest?.at) clock = new Date(new Date(latest.at).getTime() + 10 * 24 * 3_600_000);
  resultDir = await mkdtemp(join(tmpdir(), "nuno-explore-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, {
    devRoutes: true,
    now: () => clock,
    results: store,
    alerts: createMemoryOperatorAlert(),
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

const call = async (path: string, token: string | null, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function json<T>(path: string, who: User): Promise<T> {
  const response = await call(path, who.token);
  expect({ path, status: response.status }).toEqual({ path, status: 200 });
  return (await response.json()) as T;
}

async function newUser(nickname: string, styleTags: string[] = []): Promise<User> {
  const response = await call("/v1/dev/login", null, { method: "POST", body: { subject: `db-test-${randomUUID()}` } });
  expect(response.status).toBe(200);
  const user = (await response.json()) as Omit<User, "name">;
  expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility: "public" } })).status).toBe(200);
  const name = `${RUN}${nickname}-${randomUUID().slice(0, 4)}`;
  await admin.query("UPDATE users SET nickname = $1 WHERE id = $2", [name, user.userId]);
  if (styleTags.length > 0) {
    const put = await call("/v1/me/public-profile", user.token, { method: "PUT", body: { bio: "", links: [], styleTags } });
    expect(put.status).toBe(200);
  }
  return { ...user, name };
}

const SAMPLE = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category });

async function savedLook(user: User, wornItems: unknown[] = [SAMPLE("w-knit", "니트", "top")]) {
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
  const keep = await call(`/v1/generation-jobs/${job?.id}/keep`, user.token, { method: "POST", body: { wornItems } });
  expect(keep.status).toBe(200);
  return { lookId: ((await keep.json()) as { lookId: string }).lookId, resultId };
}

async function newPost(
  user: User,
  options: { visibility?: string; body?: string; tags?: string[] } = {},
): Promise<{ postId: string; resultId: string; lookId: string }> {
  tick();
  const look = await savedLook(user);
  const response = await call("/v1/posts", user.token, {
    method: "POST",
    body: {
      lookId: look.lookId,
      body: options.body ?? "오늘 코디",
      tags: options.tags ?? [],
      visibility: options.visibility ?? "public",
      clientRequestId: randomUUID(),
    },
  });
  expect(response.status).toBe(201);
  return { ...look, postId: ((await response.json()) as { postId: string }).postId };
}

/** 룩 하나를 저장하고 그 룩만 든 공개 룩북을 만든다 */
async function publicLook(owner: User, visibility: "public" | "private" = "public") {
  tick();
  const look = await savedLook(owner, [SAMPLE("w05", "아이보리 니트", "top"), SAMPLE("w21", "그레이 코트", "outer")]);
  const made = await call("/v1/lookbooks", owner.token, { method: "POST", body: { title: "공개" } });
  expect(made.status).toBe(201);
  const bookId = ((await made.json()) as { id: string }).id;
  const copy = await call(`/v1/looks/${look.lookId}/copy`, owner.token, { method: "POST", body: { lookbookId: bookId } });
  expect(copy.status).toBe(201);
  if (visibility === "public") {
    const put = await call(`/v1/lookbooks/${bookId}/visibility`, owner.token, { method: "PUT", body: { visibility } });
    expect(put.status).toBe(200);
  }
  return { ...look, bookId };
}

const follow = (who: User, target: User) => call(`/v1/users/${target.userId}/follow`, who.token, { method: "PUT" });
const comment = (who: User, postId: string, body = "좋아요") =>
  call(`/v1/posts/${postId}/comments`, who.token, { method: "POST", body: { body } });

interface Card {
  postId: string;
  author: { userId: string; nickname: string | null; following: boolean; isMe: boolean };
  title: string;
  imageUrl: string;
}

/** 「코디」 칸(검색 「코디」) 주소를 끝까지 넘긴다 */
async function findAll(who: User, query: string): Promise<{ total: number; ids: string[] }> {
  const ids: string[] = [];
  let cursor: string | null = null;
  let total = -1;
  for (let page = 0; page < 100; page += 1) {
    const body: { total: number | null; posts: Card[]; nextCursor: string | null } = await json(
      `/v1/explore/posts?${query}${cursor ? `&cursor=${cursor}` : ""}`,
      who,
    );
    if (page === 0) total = body.total ?? -1;
    ids.push(...body.posts.map((post) => post.postId));
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return { total, ids };
}

interface Recommended {
  posts: Card[];
  looks: { ownerId: string; nickname: string | null; resultId: string; imageUrl: string; wornNames: string[] }[];
  nextCursor: string | null;
}

async function recommendedAll(who: User) {
  const pages: Recommended[] = [];
  let cursor: string | null = null;
  for (let page = 0; page <= 50; page += 1) {
    const body: Recommended = await json(`/v1/explore/recommended${cursor ? `?cursor=${cursor}` : ""}`, who);
    pages.push(body);
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return pages;
}

interface UserRow {
  userId: string;
  nickname: string | null;
  followerCount: number;
  styleTags: string[];
  following: boolean;
  sharedTags: number;
  latestPost: { postId: string; imageUrl: string } | null;
}
const users = async (who: User, query: string) =>
  (await json<{ users: UserRow[] }>(`/v1/explore/users?${query}`, who)).users;
const userTotal = async (who: User, query: string) =>
  (await json<{ total: number }>(`/v1/explore/users?${query}`, who)).total;
const q = (value: string) => encodeURIComponent(value);

/** 열린 게시물 조건을 깨는 다섯 꼴: 작성자 계정 상태와 공개 범위 */
async function closedAuthorPosts(): Promise<string[]> {
  const ids: string[] = [];
  for (const change of [
    "UPDATE users SET profile_visibility = 'only_me' WHERE id = $1",
    "UPDATE users SET profile_visibility = NULL WHERE id = $1",
    "UPDATE users SET status = 'suspended' WHERE id = $1",
    "UPDATE users SET status = 'deletion_pending' WHERE id = $1",
  ]) {
    const author = await newUser("닫힘");
    const { postId } = await newPost(author, { body: `니트${RUN} 닫힌 작성자` });
    await admin.query(change, [author.userId]);
    ids.push(postId);
  }
  return ids;
}

describe("탐색 「코디」 와 검색 「코디」", () => {
  it("D1: 열린 게시물만 최근 순으로 주고 커서 쪽이 겹치지 않는다. 검색어와 태그로 거른다", async () => {
    const viewer = await newUser("보는이");
    const followed = await newUser("팔로우함");
    const stranger = await newUser("모르는이");
    expect((await follow(viewer, followed)).status).toBe(201);

    const word = `니트${RUN}`;
    const mine = await newPost(viewer, { body: `${word} 내 코디`, tags: ["오피스룩"] });
    const followedPublic = await newPost(followed, { body: `오늘 코디`, tags: ["미니멀룩", word] });
    const followedFollowers = await newPost(followed, { body: `${word.toUpperCase()} 팔로워만`, visibility: "followers" });
    const strangerPublic = await newPost(stranger, { body: `${word} 전체`, tags: ["Y2K"] });
    const byNickname = await newPost(await newUser(`작가${word}`), { body: "닉네임으로 찾기" });
    const followedOnlyMe = await newPost(followed, { body: `${word} 나만`, visibility: "only_me" });
    const strangerFollowers = await newPost(stranger, { body: `${word} 팔로워만`, visibility: "followers" });
    const closedAuthors = await closedAuthorPosts();
    const blockedByMe = await newUser("차단함");
    const blockedPost = await newPost(blockedByMe, { body: `${word} 차단` });
    const blocksMe = await newUser("나를차단");
    const blocksMePost = await newPost(blocksMe, { body: `${word} 나를 차단` });
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [viewer.userId, blockedByMe.userId, blocksMe.userId, clock],
    );
    const reportHidden = await newPost(stranger, { body: `${word} 신고 숨김` });
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      reportHidden.postId,
      clock,
    ]);
    const resultHidden = await newPost(stranger, { body: `${word} 결과 숨김` });
    await admin.query("UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      resultHidden.resultId,
      clock,
    ]);
    const iHid = await newPost(stranger, { body: `${word} 내가 숨김` });
    expect((await call(`/v1/posts/${iHid.postId}/hide`, viewer.token, { method: "POST" })).status).toBe(204);

    const open = [mine, followedPublic, followedFollowers, strangerPublic, byNickname].map((post) => post.postId);
    const closed = [
      followedOnlyMe.postId,
      strangerFollowers.postId,
      ...closedAuthors,
      blockedPost.postId,
      blocksMePost.postId,
      reportHidden.postId,
      resultHidden.postId,
      iHid.postId,
    ];

    // 검색어는 제목, 글, 태그, 작성자 닉네임 가운데 하나에 들면 맞고 대소문자를 가리지 않는다. 최근 순이다.
    const found = await findAll(viewer, `q=${q(word.toLowerCase())}`);
    expect(found.ids).toEqual([...open].reverse());
    expect(found.total).toBe(open.length);
    for (const id of closed) expect(found.ids).not.toContain(id);

    // 검색어 없이 모두 받아도 같은 조건이다. 쪽마다 겹치지 않는다.
    const all = await findAll(viewer, "");
    expect(new Set(all.ids).size).toBe(all.ids.length);
    for (const id of open) expect(all.ids).toContain(id);
    for (const id of closed) expect(all.ids).not.toContain(id);
    expect(all.total).toBe(all.ids.length);

    // 태그는 하나라도 같으면 맞는다. 대소문자를 가리지 않는다(칩 「Y2K」 는 게시물 「Y2K」 와 같은 줄).
    const tagged = await findAll(viewer, `q=${q(word)}&tags=${q("미니멀룩,오피스룩")}`);
    expect(tagged.ids.sort()).toEqual([mine.postId, followedPublic.postId].sort());
    expect(tagged.total).toBe(2);
    await admin.query("UPDATE posts SET tags = '{y2k}' WHERE id = $1", [strangerPublic.postId]);
    expect((await findAll(viewer, `q=${q(word)}&tags=Y2K`)).ids).toEqual([strangerPublic.postId]);

    // 꼴이 틀리면 400 이다.
    for (const bad of [`q=${q("가".repeat(41))}`, `tags=${q("니트")}`, "cursor=xyz"]) {
      const response = await call(`/v1/explore/posts?${bad}`, viewer.token);
      expect({ bad, status: response.status }).toEqual({ bad, status: 400 });
      expect(await response.json()).toEqual({ error: "invalid_query" });
    }
  });
});

describe("탐색 「추천」", () => {
  it("D2: 남의 열린 게시물을 좋아요 순으로, 열린 프로필의 공개 룩을 결과마다 한 번 준다. 쪽이 겹치지 않는다", async () => {
    const viewer = await newUser("추천보는이");
    const author = await newUser("추천작가");
    const fans = [await newUser("좋아요1"), await newUser("좋아요2"), await newUser("좋아요3")];
    const like = async (who: User, postId: string) =>
      expect((await call(`/v1/posts/${postId}/like`, who.token, { method: "PUT" })).status).toBe(201);
    const later = () => {
      clock = new Date(clock.getTime() + 60_000);
    };

    clock = new Date(clock.getTime() - 40 * 24 * 3_600_000);
    const old = await newPost(author, { body: "40일 전 게시물" });
    clock = new Date(clock.getTime() + 40 * 24 * 3_600_000);
    for (const fan of fans) await like(fan, old.postId);
    later();
    const oneLike = await newPost(author, { body: "좋아요 하나" });
    await like(fans[0] as User, oneLike.postId);
    later();
    // 댓글은 순서에 들지 않는다. 셋이 댓글을 달아도 좋아요가 없으면 좋아요 하나보다 뒤다.
    const commented = await newPost(author, { body: "댓글만 셋" });
    for (const fan of fans) await comment(fan, commented.postId);
    later();
    // 셋 가운데 한 사람이 정지되면 활성 좋아요는 둘이다. 같은 둘이면 최근 게시물이 앞이다.
    const withSuspended = await newPost(author, { body: "정지 계정 좋아요 섞임" });
    const suspendedFan = await newUser("정지될사람");
    for (const who of [fans[0] as User, fans[1] as User, suspendedFan]) await like(who, withSuspended.postId);
    later();
    const twoLikes = await newPost(author, { body: "좋아요 둘" });
    await like(fans[1] as User, twoLikes.postId);
    await like(fans[2] as User, twoLikes.postId);
    later();
    const selfLike = await newPost(author, { body: "작성자만 좋아요" });
    await like(author, selfLike.postId);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspendedFan.userId]);
    const mine = await newPost(viewer, { body: "내 게시물" });
    for (const fan of fans) await like(fan, mine.postId);

    // 공개 룩: 같은 결과를 두 공개 룩북에 넣어도 한 번만 나온다. 비공개 룩북, 내 룩, 나만 보기 계정의 룩은 없다.
    const shared = await publicLook(author);
    const again = await call(`/v1/looks/${shared.lookId}/copy`, author.token, {
      method: "POST",
      body: { lookbookId: (await publicLook(author)).bookId },
    });
    expect(again.status).toBe(201);
    const privateLook = await publicLook(author, "private");
    const myLook = await publicLook(viewer);
    const hiddenOwner = await newUser("나만보기룩");
    const hiddenOwnerLook = await publicLook(hiddenOwner);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [hiddenOwner.userId]);

    const pages = await recommendedAll(viewer);
    const posts = pages.flatMap((page) => page.posts.map((post) => post.postId));
    expect(new Set(posts).size).toBe(posts.length);
    expect(posts).not.toContain(mine.postId);
    // 30일 안 게시물은 활성 계정 좋아요 수 순, 같으면 최근 순이다. 30일보다 오래된 게시물은 그 뒤다.
    const ours = [old, oneLike, commented, withSuspended, twoLikes, selfLike].map((post) => post.postId);
    expect(posts.filter((id) => ours.includes(id))).toEqual([
      twoLikes.postId,
      withSuspended.postId,
      selfLike.postId,
      oneLike.postId,
      commented.postId,
      old.postId,
    ]);

    const looks = pages.flatMap((page) => page.looks);
    const resultIds = looks.map((look) => look.resultId);
    expect(new Set(resultIds).size).toBe(resultIds.length);
    const sharedRow = looks.find((look) => look.resultId === shared.resultId);
    expect(sharedRow).toMatchObject({ ownerId: author.userId, nickname: author.name, wornNames: ["아이보리 니트", "그레이 코트"] });
    for (const id of [privateLook.resultId, myLook.resultId, hiddenOwnerLook.resultId]) {
      expect(resultIds).not.toContain(id);
    }
    // 한 쪽은 게시물 20, 룩 10 까지다. 룩이 먼저 떨어진 쪽 뒤에도 게시물은 이어진다.
    for (const page of pages) {
      expect(page.posts.length).toBeLessThanOrEqual(20);
      expect(page.looks.length).toBeLessThanOrEqual(10);
    }
    const bad = await call("/v1/explore/recommended?cursor=51", viewer.token);
    expect(bad.status).toBe(400);
  });
});

describe("이번 주 주목받는 유저", () => {
  it("D3: 열린 게시물이 있는 남을 최근 7일 받은 팔로우 수 순으로 주고, 그림은 가장 최근 열린 게시물이다", async () => {
    const viewer = await newUser("주목보는이");
    const star = await newUser("주목1");
    const second = await newUser("주목2");
    const oldFamous = await newUser("옛인기");
    const noPosts = await newUser("글없음");
    const hidden = await newUser("주목나만");
    const blocked = await newUser("주목차단");
    const fans = [await newUser("팬1"), await newUser("팬2"), await newUser("팬3")];

    // 오래된 팔로우 셋은 순서에 들지 않는다.
    clock = new Date(clock.getTime() - 8 * 24 * 3_600_000);
    for (const fan of fans) expect((await follow(fan, oldFamous)).status).toBe(201);
    clock = new Date(clock.getTime() + 8 * 24 * 3_600_000);
    for (const fan of fans) expect((await follow(fan, star)).status).toBe(201);
    expect((await follow(fans[0] as User, second)).status).toBe(201);
    for (const fan of fans) expect((await follow(fan, noPosts)).status).toBe(201);
    for (const fan of fans) expect((await follow(fan, hidden)).status).toBe(201);
    for (const fan of fans) expect((await follow(fan, blocked)).status).toBe(201);

    await newPost(star, { body: "먼저" });
    const starLatest = await newPost(star, { body: "나중" });
    await newPost(star, { body: "팔로워만 최신", visibility: "followers" });
    await newPost(second);
    await newPost(oldFamous);
    await newPost(viewer);
    await newPost(hidden);
    await newPost(blocked);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [hidden.userId]);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      blocked.userId,
      viewer.userId,
      clock,
    ]);

    const { users: rows } = await json<{ users: { userId: string; nickname: string | null; imageUrl: string }[] }>(
      "/v1/explore/creators",
      viewer,
    );
    expect(rows.length).toBeLessThanOrEqual(10);
    const ids = rows.map((row) => row.userId);
    expect(ids.slice(0, 2)).toEqual([star.userId, second.userId]);
    for (const id of [viewer.userId, noPosts.userId, hidden.userId, blocked.userId]) expect(ids).not.toContain(id);
    const starRow = rows[0];
    expect(starRow?.nickname).toBe(star.name);
    expect(starRow?.imageUrl).toContain(starLatest.resultId);
  });
});

describe("탐색 「유저」 와 검색 「유저」", () => {
  it("D4: 닉네임이나 해시태그 부분 일치, 해시태그 칩, 비슷한 사람을 열린 남 가운데서 찾는다", async () => {
    const viewer = await newUser("유저보는이");
    const ria = await newUser("리아", ["미니멀룩", "오피스룩"]);
    const rio = await newUser("리오", ["오피스룩"]);
    const minimal = await newUser("하루", ["미니멀룩", "빈티지"]);
    const none = await newUser("태그없음");
    const hidden = await newUser("리나만", ["오피스룩"]);
    const suspended = await newUser("리정지", ["오피스룩"]);
    const pending = await newUser("리삭제", ["오피스룩"]);
    const blocked = await newUser("리차단", ["오피스룩"]);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [hidden.userId]);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    await admin.query("UPDATE users SET status = 'deletion_pending' WHERE id = $1", [pending.userId]);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      viewer.userId,
      blocked.userId,
      clock,
    ]);
    expect((await follow(viewer, ria)).status).toBe(201);
    expect((await follow(minimal, ria)).status).toBe(201);
    const riaPost = await newPost(ria, { body: "리아 최근 코디" });

    const byName = await users(viewer, `q=${q(`${RUN}리`)}`);
    expect(byName.map((row) => row.userId).sort()).toEqual([ria.userId, rio.userId].sort());
    // 팔로워 수 많은 순이다. 수는 남의 프로필 「팔로워」 와 같다.
    expect(byName[0]?.userId).toBe(ria.userId);
    const profile = await json<{ followerCount: number }>(`/v1/users/${ria.userId}/profile`, viewer);
    expect(byName[0]).toMatchObject({
      nickname: ria.name,
      followerCount: profile.followerCount,
      styleTags: ["미니멀룩", "오피스룩"],
      following: true,
      latestPost: { postId: riaPost.postId },
    });
    expect(byName[1]?.latestPost).toBeNull();

    // 앞의 # 은 떼고 해시태그에서도 찾는다.
    const byTag = await users(viewer, `q=${q("#미니멀")}`);
    const runIds = (rows: UserRow[]) => rows.filter((row) => row.nickname?.startsWith(RUN)).map((row) => row.userId);
    expect(runIds(byTag).sort()).toEqual([ria.userId, minimal.userId].sort());
    expect(runIds(byTag)).not.toContain(viewer.userId);

    const chip = await users(viewer, `q=${q(RUN)}&tag=${q("오피스룩")}`);
    expect(chip.map((row) => row.userId).sort()).toEqual([ria.userId, rio.userId].sort());

    const similar = await users(viewer, `q=${q(RUN)}&similar=${q("미니멀룩,오피스룩")}`);
    expect(similar[0]).toMatchObject({ userId: ria.userId, sharedTags: 2 });
    expect(similar.slice(1).map((row) => row.userId).sort()).toEqual([minimal.userId, rio.userId].sort());
    expect(similar.slice(1).every((row) => row.sharedTags === 1)).toBe(true);
    expect(await users(viewer, `q=${q(RUN)}&similar=`)).toEqual([]);

    const everyone = (await users(viewer, `q=${q(RUN)}`)).map((row) => row.userId);
    expect(everyone).toContain(none.userId);
    for (const id of [viewer.userId, hidden.userId, suspended.userId, pending.userId, blocked.userId]) {
      expect(everyone).not.toContain(id);
    }

    for (const bad of [`tag=${q("니트")}`, `similar=${q("니트")}`, `q=${q("가".repeat(41))}`]) {
      expect((await call(`/v1/explore/users?${bad}`, viewer.token)).status).toBe(400);
    }
  });

  it("D4: 검색 「유저 N」 의 수는 한 번에 주는 50명으로 자르기 전 맞는 사람 전체 수다", async () => {
    const viewer = await newUser("수보는이");
    const many = `${RUN}많은`;
    for (let i = 0; i < 52; i += 1) await newUser(`많은${i}`);
    const hidden = await newUser("많은숨김");
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [hidden.userId]);
    expect(await users(viewer, `q=${q(many)}`)).toHaveLength(50);
    expect(await userTotal(viewer, `q=${q(many)}`)).toBe(52);
    expect(await userTotal(viewer, `q=${q(`${RUN}리`)}`)).toBe((await users(viewer, `q=${q(`${RUN}리`)}`)).length);
    expect(await userTotal(viewer, `q=${q(`${RUN}없는사람`)}`)).toBe(0);
  });
});

describe("요즘 많이 쓰는 태그", () => {
  it("D5: 최근 7일 열린 게시물의 해시태그 목록 안 태그를 서로 다른 작성자 수로 세고 두 명 이상만 준다", async () => {
    // 앞 시험이 올린 태그가 7일 창에 들지 않게 8일 뒤로 간다.
    clock = new Date(clock.getTime() + 8 * 24 * 3_600_000);
    const viewer = await newUser("태그보는이");
    const [a, b, c] = [await newUser("태그1"), await newUser("태그2"), await newUser("태그3")];
    await newPost(a, { tags: ["오피스룩", "미니멀룩"] });
    await newPost(b, { tags: ["오피스룩"] });
    await newPost(c, { tags: ["오피스룩", "y2k"] });
    await newPost(a, { tags: ["Y2K"] });
    for (let index = 0; index < 4; index += 1) await newPost(a, { tags: ["빈티지"] });
    await newPost(b, { tags: ["빈티지"], visibility: "only_me" });
    const hidden = await newPost(c, { tags: ["빈티지"] });
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [hidden.postId, clock]);
    await newPost(b, { tags: [] });
    await newPost(c, { tags: [] });
    await newPost(b, { tags: ["욕설태그"] });
    await newPost(c, { tags: ["욕설태그"] });

    const { tags } = await json<{ tags: string[] }>("/v1/explore/tags", viewer);
    expect(tags).toEqual(["오피스룩", "Y2K"]);
  });
});

describe("탐색 주소 닫힘", () => {
  it("D6: 피드 스위치 셋 가운데 하나라도 꺼지면 503, 로그인하지 않으면 401 이다", async () => {
    const viewer = await newUser("닫힘보는이");
    const paths = [
      "/v1/explore/creators",
      "/v1/explore/recommended",
      "/v1/explore/posts",
      "/v1/explore/users",
      "/v1/explore/tags",
    ];
    for (const path of paths) expect((await call(path, null)).status).toBe(401);
    try {
      for (const off of SWITCHES) {
        for (const key of SWITCHES) await setSwitch(key, key !== off);
        for (const path of paths) {
          const response = await call(path, viewer.token);
          expect({ off, path, status: response.status }).toEqual({ off, path, status: 503 });
          expect(await response.json()).toEqual({ error: "switch_off" });
        }
      }
    } finally {
      for (const key of SWITCHES) await setSwitch(key, true);
    }
  });
});
