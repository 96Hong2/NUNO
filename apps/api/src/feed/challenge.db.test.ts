import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 이번 주 챌린지, 챌린지 꼬리표 게시물, 운영 함수 시험. 실제 Postgres 에 붙는다. 2049년 시각을 쓴다.
// 시험마다 다른 주에 챌린지를 넣어 참여 수가 서로 섞이지 않게 한다. 2049-03-01 이 월요일이다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const DAY_MS = 24 * 60 * 60 * 1000;
/** 그 주 수요일 한국 12시 */
const midweek = (weekStart: string) => new Date(Date.parse(`${weekStart}T03:00:00Z`) + 2 * DAY_MS);
let clock = midweek("2049-03-01");
let resultDir = "";
let app: ReturnType<typeof createApp>;

const SWITCHES = ["lookbook_visibility", "profile_follow", "feed_posts"];
const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-challenge-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, { devRoutes: true, now: () => clock, results: store });
  for (const key of SWITCHES) await setSwitch(key, true);
  // 덤프 복원본으로 한 번 더 돌 때 앞 회차가 넣은 2049년 챌린지를 지운다. 꼬리표는 SET NULL 로 풀린다.
  await admin.query("DELETE FROM challenges WHERE week_start BETWEEN '2049-01-01' AND '2049-12-31'");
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
  const put = await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } });
  expect(put.status).toBe(200);
  return user;
}

/** 다 만든 결과 하나를 관리자로 넣고 「모든 룩」 에 저장한다 */
async function savedLook(user: User) {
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
    body: { wornItems: [{ id: "s:w-knit", name: "니트", category: "top" }] },
  });
  expect(keep.status).toBe(200);
  return { lookId: ((await keep.json()) as { lookId: string }).lookId, resultId };
}

const postBody = (lookId: string, extra: Record<string, unknown> = {}) => ({
  lookId,
  body: "챌린지 코디",
  visibility: "public",
  clientRequestId: randomUUID(),
  ...extra,
});

/** 룩을 저장하고 게시물로 올린다. 챌린지 ID 를 주면 꼬리표를 단다 */
async function tagged(user: User, challengeId: string | null, visibility = "public") {
  const look = await savedLook(user);
  const response = await call("/v1/posts", user.token, {
    method: "POST",
    body: postBody(look.lookId, { challengeId, visibility }),
  });
  expect(response.status).toBe(201);
  // 같은 시각에 올린 게시물의 순서가 ID 에 기대지 않게 1초씩 늦춘다
  clock = new Date(clock.getTime() + 1000);
  return { ...look, postId: ((await response.json()) as { postId: string }).postId };
}

const addChallenge = async (weekStart: string, title = "가을 레이어드") =>
  (
    await admin.query<{ id: string }>(
      "INSERT INTO challenges (week_start, title, created_by) VALUES ($1, $2, 'db-test') RETURNING id",
      [weekStart, title],
    )
  )[0]?.id as string;

interface Current {
  challengeId: string;
  title: string;
  weekStart: string;
  joinedCount: number;
  posts: { postId: string; imageUrl: string }[];
}

async function current(user: User): Promise<Current | null> {
  const response = await call("/v1/challenges/current", user.token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { challenge: Current | null }).challenge;
}

/** nuno_ops 역할로 운영 함수를 부른다(운영 명령 ops.ts 와 같은 길) */
const asOps = <T>(sql: string, params: unknown[]) =>
  admin.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE nuno_ops");
    return tx.query<T>(sql, params);
  });

describe("이번 주 챌린지 읽기", () => {
  it("D1: 한국 월요일 00:00 부터 그 주 챌린지이고, 없는 주는 null 이다", async () => {
    const before = await addChallenge("2049-02-22", "늦겨울 코트");
    const week = await addChallenge("2049-03-01");
    const a = await newUser();

    clock = new Date("2049-02-28T15:00:00Z");
    expect(await current(a)).toEqual({
      challengeId: week,
      title: "가을 레이어드",
      weekStart: "2049-03-01",
      joinedCount: 0,
      posts: [],
    });
    clock = new Date("2049-02-28T14:59:00Z");
    expect((await current(a))?.challengeId).toBe(before);
    clock = midweek("2049-03-15");
    expect(await current(a)).toBeNull();
  });

  it("D7: 피드 스위치가 꺼지면 503 switch_off 다", async () => {
    const a = await newUser();
    await setSwitch("feed_posts", false);
    try {
      const response = await call("/v1/challenges/current", a.token);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "switch_off" });
    } finally {
      await setSwitch("feed_posts", true);
    }
  });
});

describe("챌린지에 올리기", () => {
  it("D2: 이번 주 챌린지면 꼬리표가 붙고, 지난주, 다음 주, 내린 챌린지, 없는 ID 는 409 이고 줄이 없다", async () => {
    const last = await addChallenge("2049-03-22", "지난 챌린지");
    const week = await addChallenge("2049-03-29");
    const next = await addChallenge("2049-04-05", "다음 챌린지");
    clock = midweek("2049-03-29");
    const a = await newUser();

    const post = await tagged(a, week);
    const [row] = await admin.query<{ challenge_id: string | null }>(
      "SELECT challenge_id FROM posts WHERE id = $1",
      [post.postId],
    );
    expect(row?.challenge_id).toBe(week);
    const plain = await tagged(a, null);
    expect(
      (await admin.query<{ challenge_id: string | null }>("SELECT challenge_id FROM posts WHERE id = $1", [plain.postId]))[0]
        ?.challenge_id,
    ).toBeNull();

    const look = await savedLook(a);
    for (const challengeId of [last, next, randomUUID()]) {
      const response = await call("/v1/posts", a.token, { method: "POST", body: postBody(look.lookId, { challengeId }) });
      expect({ challengeId, status: response.status, body: await response.json() }).toEqual({
        challengeId,
        status: 409,
        body: { error: "challenge_closed" },
      });
    }
    const bad = await call("/v1/posts", a.token, { method: "POST", body: postBody(look.lookId, { challengeId: "autumn" }) });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_body" });
    expect(
      (await admin.query<{ n: number }>("SELECT count(*)::int AS n FROM posts WHERE look_id = $1", [look.lookId]))[0]?.n,
    ).toBe(0);
  });

  it("D2: 같은 clientRequestId 를 다시 보내면 챌린지가 끝난 뒤여도 200 과 앞 게시물 ID 다", async () => {
    const week = await addChallenge("2049-04-12");
    clock = midweek("2049-04-12");
    const a = await newUser();
    const look = await savedLook(a);
    const body = postBody(look.lookId, { challengeId: week });
    const first = await call("/v1/posts", a.token, { method: "POST", body });
    expect(first.status).toBe(201);
    const { postId } = (await first.json()) as { postId: string };

    clock = midweek("2049-04-19");
    const again = await call("/v1/posts", a.token, { method: "POST", body });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ postId });
    const fresh = await call("/v1/posts", a.token, {
      method: "POST",
      body: { ...body, clientRequestId: randomUUID() },
    });
    expect(fresh.status).toBe(409);
  });
});

describe("참여 수와 작은 사진", () => {
  it("D3, D4: 보는 사람에게 열린 꼬리표 게시물만 사진과 수에 든다", async () => {
    const week = await addChallenge("2049-05-03");
    clock = midweek("2049-05-03");
    const viewer = await newUser();

    const twice = await newUser();
    const twiceOld = await tagged(twice, week);
    const twiceNew = await tagged(twice, week);

    const reported = await newUser();
    const reportedPost = await tagged(reported, week);
    await admin.query("UPDATE posts SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      reportedPost.postId,
      clock,
    ]);
    const resultHidden = await newUser();
    const resultHiddenPost = await tagged(resultHidden, week);
    await admin.query("UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1", [
      resultHiddenPost.resultId,
      clock,
    ]);
    const resultDeleted = await newUser();
    const resultDeletedPost = await tagged(resultDeleted, week);
    await admin.query("UPDATE generation_results SET storage_state = 'deleted' WHERE id = $1", [
      resultDeletedPost.resultId,
    ]);
    const suspended = await newUser();
    await tagged(suspended, week);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);

    const privateAccount = await newUser("only_me");
    await tagged(privateAccount, week);
    const onlyMe = await newUser();
    await tagged(onlyMe, week, "only_me");
    const followersOnly = await newUser();
    const followersPost = await tagged(followersOnly, week, "followers");

    const blocked = await newUser();
    await tagged(blocked, week);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      viewer.userId,
      blocked.userId,
      clock,
    ]);
    const blocksViewer = await newUser();
    await tagged(blocksViewer, week);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      blocksViewer.userId,
      viewer.userId,
      clock,
    ]);
    const iHide = await newUser();
    const iHidePost = await tagged(iHide, week);
    expect((await call(`/v1/posts/${iHidePost.postId}/hide`, viewer.token, { method: "POST" })).status).toBe(204);
    const untagged = await newUser();
    await tagged(untagged, null);

    const seen = await current(viewer);
    expect(seen?.joinedCount).toBe(1);
    expect(seen?.posts.map((post) => post.postId)).toEqual([twiceNew.postId, twiceOld.postId]);
    for (const post of seen?.posts ?? []) expect(post.imageUrl).toMatch(/^http:\/\/api\.test\//);

    // 「팔로워만」 게시물은 팔로우한 뒤 보이고 수에 든다
    expect((await call(`/v1/users/${followersOnly.userId}/follow`, viewer.token, { method: "PUT" })).status).toBe(201);
    const followed = await current(viewer);
    expect(followed?.joinedCount).toBe(2);
    expect(followed?.posts.map((post) => post.postId)).toEqual([
      followersPost.postId,
      twiceNew.postId,
      twiceOld.postId,
    ]);

    // 팔로우도 차단도 숨김도 없는 사람: 두 번 올린 사람, 차단 둘의 작성자, 숨긴 게시물 작성자
    const other = await newUser();
    expect((await current(other))?.joinedCount).toBe(4);
    // 내 「나만 보기」 게시물은 나에게만 더 센다
    expect((await current(onlyMe))?.joinedCount).toBe(5);
  });

  it("D4: 사진은 최근 순 3장까지다", async () => {
    const week = await addChallenge("2049-05-10");
    clock = midweek("2049-05-10");
    const viewer = await newUser();
    const posts = [];
    for (let i = 0; i < 4; i += 1) posts.push(await tagged(await newUser(), week));
    const seen = await current(viewer);
    expect(seen?.joinedCount).toBe(4);
    expect(seen?.posts.map((post) => post.postId)).toEqual(
      posts
        .slice(1)
        .reverse()
        .map((post) => post.postId),
    );
  });
});

describe("운영 함수", () => {
  it("D5: 넣기는 접속 계정을 남기고, 같은 주, 화요일, 21자 제목은 오류다", async () => {
    const [row] = await asOps<{ id: string }>("SELECT nuno_ops_add_challenge($1::date, $2) AS id", [
      "2049-03-08",
      "겨울 니트",
    ]);
    const [saved] = await admin.query<{ title: string; created_by: string }>(
      "SELECT title, created_by FROM challenges WHERE id = $1",
      [row?.id],
    );
    expect(saved).toEqual({ title: "겨울 니트", created_by: "postgres" });

    await expect(asOps("SELECT nuno_ops_add_challenge($1::date, $2)", ["2049-03-08", "또 니트"])).rejects.toThrow(
      /challenges_week_live/,
    );
    await expect(asOps("SELECT nuno_ops_add_challenge($1::date, $2)", ["2049-06-08", "화요일"])).rejects.toThrow(
      /challenges_week_monday/,
    );
    await expect(
      asOps("SELECT nuno_ops_add_challenge($1::date, $2)", ["2049-06-14", "가".repeat(21)]),
    ).rejects.toThrow(/challenges_title_len/);
    await expect(
      api.query("SELECT nuno_ops_add_challenge($1::date, $2)", ["2049-06-21", "권한 없음"]),
    ).rejects.toThrow(/permission denied/);
  });

  it("D5: 내리면 꼬리표는 남고 현재 챌린지는 null 이며, 되살리기는 그 주가 비어 있을 때만 된다", async () => {
    const week = await addChallenge("2049-05-17");
    clock = midweek("2049-05-17");
    const a = await newUser();
    const post = await tagged(a, week);

    const [removed] = await asOps<{ done: boolean }>("SELECT nuno_ops_remove_challenge($1) AS done", [week]);
    expect(removed?.done).toBe(true);
    const [row] = await admin.query<{ removed_by: string | null; removed: boolean }>(
      "SELECT removed_by, removed_at IS NOT NULL AS removed FROM challenges WHERE id = $1",
      [week],
    );
    expect(row).toEqual({ removed_by: "postgres", removed: true });
    expect(
      (await admin.query<{ challenge_id: string }>("SELECT challenge_id FROM posts WHERE id = $1", [post.postId]))[0]
        ?.challenge_id,
    ).toBe(week);
    expect(await current(a)).toBeNull();
    const look = await savedLook(a);
    const closed = await call("/v1/posts", a.token, { method: "POST", body: postBody(look.lookId, { challengeId: week }) });
    expect(closed.status).toBe(409);

    // 그 주에 새 챌린지를 넣으면 되살리기는 고유 색인 오류다
    const [replacement] = await asOps<{ id: string }>("SELECT nuno_ops_add_challenge($1::date, $2) AS id", [
      "2049-05-17",
      "새 챌린지",
    ]);
    await expect(asOps("SELECT nuno_ops_restore_challenge($1)", [week])).rejects.toThrow(/challenges_week_live/);
    await asOps("SELECT nuno_ops_remove_challenge($1)", [replacement?.id]);
    const [restored] = await asOps<{ done: boolean }>("SELECT nuno_ops_restore_challenge($1) AS done", [week]);
    expect(restored?.done).toBe(true);
    expect(await current(a)).toMatchObject({ challengeId: week, joinedCount: 1 });
    const [again] = await asOps<{ done: boolean }>("SELECT nuno_ops_restore_challenge($1) AS done", [week]);
    expect(again?.done).toBe(false);
  });

  it("D5: 계정 삭제 확정 뒤 그 사용자의 꼬리표 게시물은 없고 참여 수가 준다", async () => {
    const week = await addChallenge("2049-05-24");
    clock = midweek("2049-05-24");
    const viewer = await newUser();
    const leaving = await newUser();
    const staying = await newUser();
    await tagged(leaving, week);
    await tagged(staying, week);
    expect((await current(viewer))?.joinedCount).toBe(2);

    await admin.query(
      `UPDATE users SET status = 'deletion_pending', deletion_requested_at = $2, deletion_due_at = $2,
         deletion_started_at = $2 WHERE id = $1`,
      [leaving.userId, new Date(clock.getTime() - 1000)],
    );
    const [confirmed] = await admin.query<{ error_code: string | null }>(
      "SELECT * FROM nuno_deletion_confirm($1, $2)",
      [leaving.userId, clock],
    );
    expect(confirmed?.error_code).toBeNull();
    expect(
      (await admin.query<{ n: number }>("SELECT count(*)::int AS n FROM posts WHERE user_id = $1", [leaving.userId]))[0]?.n,
    ).toBe(0);
    expect((await current(viewer))?.joinedCount).toBe(1);
  });
});
