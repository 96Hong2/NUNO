import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 남의 프로필, 팔로우, 팔로워 목록, 공개 프로필 값, 프로필 차단, 받는 화면의 만든 사람 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 결과 행 넣기, 공유 링크 행 넣기, 상태 바꾸기, 스위치는 관리자로 한다. 2044년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2044-02-01T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (key: string, on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [on, key]);
const SWITCHES = ["lookbook_visibility", "profile_follow", "view_share_link"];

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-social-"));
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

async function newUser(
  visibility: "public" | "only_me" | null = "public",
  nickname: string | null = null,
): Promise<User> {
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
  if (nickname) {
    await admin.query("UPDATE users SET nickname = $1 WHERE id = $2", [nickname, user.userId]);
  }
  return user;
}

/** 다 만든 결과 하나를 관리자로 넣고 「모든 룩」 에 저장한다. 결과 ID 와 「모든 룩」 줄 ID 를 준다 */
async function savedLook(user: User, wornItems: unknown[]) {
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

async function bookWith(user: User, title: string, lookIds: string[]) {
  const made = await call("/v1/lookbooks", user.token, { method: "POST", body: { title } });
  expect(made.status).toBe(201);
  const id = ((await made.json()) as { id: string }).id;
  const rows: string[] = [];
  for (const lookId of lookIds) {
    const copy = await call(`/v1/looks/${lookId}/copy`, user.token, { method: "POST", body: { lookbookId: id } });
    expect(copy.status).toBe(201);
    rows.push(((await copy.json()) as { lookId: string }).lookId);
  }
  return { id, rows };
}

const SAMPLE = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category });
const DIRECT = { id: `g:${randomUUID()}`, name: "직접 넣은 가방", category: "bag" };

const follow = (who: User, target: string) => call(`/v1/users/${target}/follow`, who.token, { method: "PUT" });
const unfollow = (who: User, target: string) =>
  call(`/v1/users/${target}/follow`, who.token, { method: "DELETE" });
const profileOf = async (who: User, target: string) => call(`/v1/users/${target}/profile`, who.token);
const followRows = async (a: string, b: string) =>
  (
    await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM follows
       WHERE (follower_id = $1 AND followee_id = $2) OR (follower_id = $2 AND followee_id = $1)`,
      [a, b],
    )
  )[0]?.n;

interface ListUser {
  userId: string;
  nickname: string | null;
  followerCount: number;
  following: boolean;
  followsMe: boolean;
  isMe: boolean;
}
async function listOf(who: User, owner: string, kind: "followers" | "following", q = "") {
  const response = await call(`/v1/users/${owner}/${kind}${q ? `?q=${encodeURIComponent(q)}` : ""}`, who.token);
  return { status: response.status, users: response.ok ? ((await response.json()) as { users: ListUser[] }).users : [] };
}

describe("팔로우", () => {
  it("D1: 열린 프로필에 201, 다시 200 이고 줄은 하나다. 자기 자신은 400, 닫힌 프로필은 404 이고 줄이 없다", async () => {
    const a = await newUser();
    const b = await newUser("public", `리아-${randomUUID().slice(0, 6)}`);
    expect((await follow(a, b.userId)).status).toBe(201);
    expect((await follow(a, b.userId)).status).toBe(200);
    expect(
      (await admin.query<{ n: number }>("SELECT count(*)::int AS n FROM follows WHERE follower_id = $1", [a.userId]))[0]?.n,
    ).toBe(1);
    expect((await follow(a, a.userId)).status).toBe(400);
    expect(await (await follow(a, a.userId)).json()).toEqual({ error: "self" });

    const onlyMe = await newUser("only_me");
    const unset = await newUser(null);
    const suspended = await newUser();
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    const leaving = await newUser();
    expect((await call("/v1/account/deletion-request", leaving.token, { method: "POST" })).status).toBe(200);
    const blockedByMe = await newUser();
    const blocksMe = await newUser();
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [a.userId, blockedByMe.userId, blocksMe.userId, NOW],
    );
    for (const target of [onlyMe, unset, suspended, leaving, blockedByMe, blocksMe]) {
      const response = await follow(a, target.userId);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
      expect(await followRows(a.userId, target.userId)).toBe(0);
    }
    expect((await follow(a, randomUUID())).status).toBe(404);

    // 끊기는 닫힌 프로필이어도 내 줄을 지운다.
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [b.userId]);
    expect((await unfollow(a, b.userId)).status).toBe(204);
    expect(await followRows(a.userId, b.userId)).toBe(0);
  });

  it("D2: 차단 줄이 생기면 두 방향 팔로우가 지워지고, 차단을 풀어도 되살아나지 않는다", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    expect((await follow(a, b.userId)).status).toBe(201);
    expect((await follow(b, a.userId)).status).toBe(201);
    expect((await follow(a, c.userId)).status).toBe(201);
    expect(await followRows(a.userId, b.userId)).toBe(2);

    const blocked = await call(`/v1/users/${b.userId}/block`, a.token, { method: "POST" });
    expect(blocked.status).toBe(200);
    expect(await blocked.json()).toEqual({ blocked: true });
    expect(await followRows(a.userId, b.userId)).toBe(0);
    // 다른 사람과의 팔로우는 그대로다.
    expect(await followRows(a.userId, c.userId)).toBe(1);
    expect((await call(`/v1/blocks/${b.userId}/remove`, a.token, { method: "POST" })).status).toBe(204);
    expect(await followRows(a.userId, b.userId)).toBe(0);
    expect((await call(`/v1/users/${a.userId}/block`, a.token, { method: "POST" })).status).toBe(400);
    expect((await call(`/v1/users/${randomUUID()}/block`, a.token, { method: "POST" })).status).toBe(404);
    // 이미 차단했어도 blocked 다. 닫힌 프로필도 차단한다.
    const closed = await newUser("only_me");
    expect((await call(`/v1/users/${closed.userId}/block`, a.token, { method: "POST" })).status).toBe(200);
    expect((await call(`/v1/users/${closed.userId}/block`, a.token, { method: "POST" })).status).toBe(200);
  });

  it("D2: 공유 링크 차단(nuno_block)도 두 사람 사이 팔로우를 지운다", async () => {
    const owner = await newUser();
    const viewer = await newUser();
    const look = await savedLook(owner, [SAMPLE("w05", "아이보리 니트", "top")]);
    const token = randomBytes(24).toString("base64url");
    await admin.query(
      `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'copy/x.jpg')`,
      [randomUUID(), token, owner.userId, look.lookId, look.resultId, randomUUID(), NOW],
    );
    expect((await follow(viewer, owner.userId)).status).toBe(201);
    expect((await follow(owner, viewer.userId)).status).toBe(201);
    expect((await call(`/v1/share-links/${token}/block`, viewer.token, { method: "POST" })).status).toBe(200);
    expect(await followRows(owner.userId, viewer.userId)).toBe(0);
  });

  it("D2: 팔로우와 차단이 동시에 들어와도 차단된 사이에 팔로우 줄이 남지 않는다", async () => {
    const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
    // 팔로우가 잠금을 먼저 쥐고 커밋하기 전에 차단이 들어온다.
    const a = await newUser();
    const b = await newUser();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const followTx = api.transaction(async (tx) => {
      const [row] = await tx.query<{ outcome: string }>("SELECT nuno_follow($1, $2, $3) AS outcome", [
        a.userId,
        b.userId,
        NOW,
      ]);
      await gate;
      return row?.outcome;
    });
    await pause();
    const blockCall = api.query("SELECT nuno_block_user($1, $2, $3)", [b.userId, a.userId, NOW]);
    await pause();
    release();
    expect(await followTx).toBe("followed");
    await blockCall;
    expect(await followRows(a.userId, b.userId)).toBe(0);

    // 차단이 잠금을 먼저 쥐면 팔로우는 커밋된 차단을 보고 404 다.
    const c = await newUser();
    const d = await newUser();
    let open!: () => void;
    const hold = new Promise<void>((resolve) => (open = resolve));
    const blockTx = api.transaction(async (tx) => {
      await tx.query("SELECT nuno_block_user($1, $2, $3)", [d.userId, c.userId, NOW]);
      await hold;
    });
    await pause();
    const followCall = api.query<{ outcome: string }>("SELECT nuno_follow($1, $2, $3) AS outcome", [
      c.userId,
      d.userId,
      NOW,
    ]);
    await pause();
    open();
    await blockTx;
    expect((await followCall)[0]?.outcome).toBe("not_found");
    expect(await followRows(c.userId, d.userId)).toBe(0);
  });
});

describe("동시에 들어온 맞팔로우와 차단", () => {
  it("팔로우 트랜잭션이 자기 행을 쥐고 있어도 상대의 차단은 그 행을 기다리지 않고 끝나, 교착 없이 팔로우가 404 다", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    const waited = (ms: number) => new Promise<"waiting">((resolve) => setTimeout(() => resolve("waiting"), ms));
    const result = await api.transaction(async (tx) => {
      // 다른 사람 팔로우로 A 의 행 잠금과 A 행의 외래 키 잠금을 nuno_follow 와 같은 꼴로 쥔다.
      const [first] = await tx.query<{ outcome: string }>("SELECT nuno_follow($1, $2, $3) AS outcome", [
        a.userId,
        c.userId,
        NOW,
      ]);
      expect(first?.outcome).toBe("followed");
      // B 의 차단은 blocks 외래 키 검사로 A 행에 FOR KEY SHARE 를 건다. A 가 쥔 잠금과 부딪치면 여기서 멈춘다.
      const blockCall = api.query<{ outcome: string }>("SELECT nuno_block_user($1, $2, $3) AS outcome", [
        b.userId,
        a.userId,
        NOW,
      ]);
      const raced = await Promise.race([blockCall.then((rows) => rows[0]?.outcome), waited(3000)]);
      expect(raced).toBe("blocked");
      const [second] = await tx.query<{ outcome: string }>("SELECT nuno_follow($1, $2, $3) AS outcome", [
        a.userId,
        b.userId,
        NOW,
      ]);
      return second?.outcome;
    });
    expect(result).toBe("not_found");
    expect(await followRows(a.userId, b.userId)).toBe(0);
  });
});

describe("남의 결과 신고와 열림", () => {
  const report = (who: User, resultId: string, reason = "sexual") =>
    call("/v1/reports", who.token, {
      method: "POST",
      body: { targetKind: "generation_result", targetId: resultId, reason, seenUrl: null },
    });
  const hiddenAt = async (resultId: string) =>
    (await admin.query<{ hidden_at: Date | null }>("SELECT hidden_at FROM generation_results WHERE id = $1", [resultId]))[0]
      ?.hidden_at ?? null;

  async function publicLook(owner: User) {
    const look = await savedLook(owner, [SAMPLE("w05", "아이보리 니트", "top")]);
    const book = await bookWith(owner, "공개", [look.lookId]);
    const put = await call(`/v1/lookbooks/${book.id}/visibility`, owner.token, { method: "PUT", body: { visibility: "public" } });
    expect(put.status).toBe(200);
    return look;
  }

  it("열린 공개 룩은 신고를 받는다. 차단한 뒤, 나만 보기로 바꾼 뒤, 비공개 룩은 프로필에서 모은 결과 ID 로 신고해도 404 이고 숨기지 않는다", async () => {
    const reporter = await newUser();
    const owner = await newUser();
    const open = await publicLook(owner);
    const blockedLater = await publicLook(owner);
    const shown = (await (await profileOf(reporter, owner.userId)).json()) as {
      lookbooks: { looks: { resultId: string }[] }[];
    };
    const ids = shown.lookbooks.flatMap((book) => book.looks.map((look) => look.resultId));
    expect(ids).toEqual(expect.arrayContaining([open.resultId, blockedLater.resultId]));

    expect((await report(reporter, open.resultId, "other")).status).toBe(201);

    // 주인이 신고자를 차단한 뒤.
    expect((await call(`/v1/users/${reporter.userId}/block`, owner.token, { method: "POST" })).status).toBe(200);
    const afterBlock = await report(reporter, blockedLater.resultId);
    expect(afterBlock.status).toBe(404);
    expect(await afterBlock.json()).toEqual({ error: "not_found" });
    expect(await hiddenAt(blockedLater.resultId)).toBeNull();
    // 이미 신고한 결과는 닫혀도 이미 신고함이다.
    expect((await report(reporter, open.resultId, "other")).status).toBe(409);
    // 신고자가 주인을 차단해도 같다.
    const other = await newUser();
    const otherLook = await publicLook(other);
    expect((await call(`/v1/users/${other.userId}/block`, reporter.token, { method: "POST" })).status).toBe(200);
    expect((await report(reporter, otherLook.resultId)).status).toBe(404);
    expect(await hiddenAt(otherLook.resultId)).toBeNull();

    // 주인이 나만 보기로 바꾼 뒤.
    const minorish = await newUser();
    const closing = await publicLook(minorish);
    expect((await call("/v1/me/visibility", minorish.token, { method: "PUT", body: { visibility: "only_me" } })).status).toBe(200);
    expect((await report(reporter, closing.resultId, "child_safety")).status).toBe(404);
    expect(await hiddenAt(closing.resultId)).toBeNull();

    // 공개 룩북에 넣지 않은 룩.
    const keeper = await newUser();
    const privateLook = await savedLook(keeper, [SAMPLE("w02", "화이트 셔츠", "top")]);
    expect((await report(reporter, privateLook.resultId)).status).toBe(404);
    expect(await hiddenAt(privateLook.resultId)).toBeNull();

    // 주인은 자기 결과를 늘 신고할 수 있다.
    expect((await report(keeper, privateLook.resultId)).status).toBe(201);
    expect(await hiddenAt(privateLook.resultId)).not.toBeNull();
  });
});

describe("남의 프로필", () => {
  it("D3: 열린 프로필의 값, 대표 룩 순서, 공개 룩만 주고 직접 넣은 옷의 ID 를 내지 않는다", async () => {
    const viewer = await newUser();
    const nickname = `리아-${randomUUID().slice(0, 6)}`;
    const ria = await newUser("public", nickname);
    expect(
      (
        await call("/v1/me/public-profile", ria.token, {
          method: "PUT",
          body: { bio: "롱패딩 하나로 겨울 나기.", links: ["youtube.com/@ria.fit"], styleTags: ["미니멀룩", "오피스룩"] },
        })
      ).status,
    ).toBe(200);
    const coat = await savedLook(ria, [SAMPLE("w21", "그레이 더블 울 하프코트", "outer"), DIRECT]);
    const knit = await savedLook(ria, [SAMPLE("w05", "아이보리 니트", "top")]);
    const slacks = await savedLook(ria, [SAMPLE("w10", "블랙 와이드 슬랙스", "bottom")]);
    const trench = await savedLook(ria, [SAMPLE("w14", "베이지 트렌치코트", "outer")]);
    const secret = await savedLook(ria, [SAMPLE("w02", "화이트 셔츠", "top")]);
    const winter = await bookWith(ria, "겨울 출근", [coat.lookId, knit.lookId]);
    const weekend = await bookWith(ria, "주말", [slacks.lookId, trench.lookId, coat.lookId]);
    const hidden = await bookWith(ria, "비밀", [secret.lookId]);
    expect(
      (await call(`/v1/lookbooks/${winter.id}/visibility`, ria.token, { method: "PUT", body: { visibility: "public" } }))
        .status,
    ).toBe(200);
    expect(
      (
        await call(`/v1/lookbooks/${weekend.id}/visibility`, ria.token, {
          method: "PUT",
          body: { visibility: "partial", lookIds: [weekend.rows[0], weekend.rows[2]] },
        })
      ).status,
    ).toBe(200);
    expect(hidden.rows).toHaveLength(1);
    expect(
      (
        await call("/v1/featured-looks", ria.token, {
          method: "PUT",
          body: { resultIds: [slacks.resultId, coat.resultId, knit.resultId] },
        })
      ).status,
    ).toBe(200);
    expect((await follow(viewer, ria.userId)).status).toBe(201);

    const response = await profileOf(viewer, ria.userId);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      isMe: boolean;
      nickname: string;
      bio: string;
      links: string[];
      styleTags: string[];
      followerCount: number;
      followingCount: number;
      following: boolean;
      followsMe: boolean;
      featured: { resultId: string; imageUrl: string; wornItems: Record<string, unknown>[] }[];
      lookbooks: { title: string; looks: { lookId: string; resultId: string; wornItems: Record<string, unknown>[] }[] }[];
    };
    expect(body).toMatchObject({
      isMe: false,
      nickname,
      bio: "롱패딩 하나로 겨울 나기.",
      links: ["youtube.com/@ria.fit"],
      styleTags: ["미니멀룩", "오피스룩"],
      followerCount: 1,
      followingCount: 0,
      following: true,
      followsMe: false,
    });
    expect(body.featured.map((look) => look.resultId)).toEqual([slacks.resultId, coat.resultId, knit.resultId]);
    expect(body.featured[0]?.imageUrl).toMatch(/^http:\/\/api\.test\/v1\/files\//);
    expect(body.lookbooks.map((book) => book.title)).toEqual(["겨울 출근", "주말"]);
    // 일부 공개 룩북은 고른 줄만 나온다.
    expect(body.lookbooks[0]?.looks.map((look) => look.lookId).sort()).toEqual([...winter.rows].sort());
    expect(body.lookbooks[1]?.looks.map((look) => look.lookId).sort()).toEqual(
      [weekend.rows[0], weekend.rows[2]].sort(),
    );
    const allLookIds = body.lookbooks.flatMap((book) => book.looks.map((look) => look.lookId));
    expect(allLookIds).not.toContain(hidden.rows[0]);
    expect(allLookIds).not.toContain(coat.lookId);
    expect(allLookIds).not.toContain(trench.lookId);
    const coatWorn = body.featured[1]?.wornItems;
    expect(coatWorn).toEqual([
      { id: "s:w21", name: "그레이 더블 울 하프코트", category: "outer", direct: false },
      { id: null, name: "직접 넣은 가방", category: "bag", direct: true },
    ]);
    expect(JSON.stringify(body)).not.toContain(DIRECT.id);

    // 숨긴 결과는 대표 룩과 룩북 모두에서 빠진다.
    await admin.query("UPDATE generation_results SET hidden_at = $1, hidden_reason = 'report' WHERE id = $2", [NOW, knit.resultId]);
    const after = (await (await profileOf(viewer, ria.userId)).json()) as typeof body;
    expect(after.featured.map((look) => look.resultId)).toEqual([slacks.resultId, coat.resultId]);
    expect(after.lookbooks[0]?.looks.map((look) => look.resultId)).toEqual([coat.resultId]);

    // 내 프로필은 isMe 만 준다. 닫힌 프로필은 404 다.
    expect(await (await profileOf(ria, ria.userId)).json()).toEqual({ userId: ria.userId, isMe: true });
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [ria.userId]);
    expect((await profileOf(viewer, ria.userId)).status).toBe(404);
    expect((await profileOf(viewer, "not-a-uuid")).status).toBe(404);
  });

  it("D4: 목록과 수는 열린 계정만 세고 내며, 보는 사람 자신은 늘 낸다. 이름 찾기는 대소문자를 가리지 않는다", async () => {
    const tag = randomUUID().slice(0, 6);
    const viewer = await newUser("only_me", `Viewer-${tag}`);
    const b = await newUser("public", `Ria-${tag}`);
    const c = await newUser("public", `Chae-${tag}`);
    const minor = await newUser("only_me", `Minor-${tag}`);
    const blocked = await newUser("public", `Blocked-${tag}`);
    const extra = await newUser("public", `Extra-${tag}`);
    expect((await follow(viewer, b.userId)).status).toBe(201);
    expect((await follow(minor, b.userId)).status).toBe(201);
    expect((await follow(blocked, b.userId)).status).toBe(201);
    expect((await follow(c, b.userId)).status).toBe(201);
    expect((await follow(b, c.userId)).status).toBe(201);
    expect((await follow(extra, c.userId)).status).toBe(201);
    expect((await follow(minor, c.userId)).status).toBe(201);
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      blocked.userId,
      viewer.userId,
      NOW,
    ]);

    const followers = await listOf(viewer, b.userId, "followers");
    expect(followers.status).toBe(200);
    // 나만 보기 계정과 보는 사람을 차단한 계정은 없고, 나만 보기인 보는 사람 자신은 있다.
    expect(followers.users.map((row) => row.nickname).sort()).toEqual([`Chae-${tag}`, `Viewer-${tag}`].sort());
    expect(followers.users.find((row) => row.isMe)?.userId).toBe(viewer.userId);
    // C 의 팔로워 수는 B 와 Extra 둘이다(나만 보기 계정은 세지 않는다).
    expect(followers.users.find((row) => row.userId === c.userId)).toMatchObject({
      followerCount: 2,
      following: false,
      followsMe: false,
      isMe: false,
    });

    const profile = (await (await profileOf(viewer, b.userId)).json()) as {
      followerCount: number;
      followingCount: number;
    };
    expect(profile.followerCount).toBe(followers.users.length);
    const following = await listOf(viewer, b.userId, "following");
    expect(following.users.map((row) => row.nickname)).toEqual([`Chae-${tag}`]);
    expect(profile.followingCount).toBe(following.users.length);

    expect((await listOf(viewer, b.userId, "followers", "chae")).users.map((row) => row.nickname)).toEqual([
      `Chae-${tag}`,
    ]);
    expect((await listOf(viewer, b.userId, "followers", "없는이름")).users).toEqual([]);
    expect((await listOf(viewer, minor.userId, "followers")).status).toBe(404);
  });

  it("D5: 공개 프로필 값은 앱 규칙을 넘으면 400 이고, 계정이 나만 보기면 보이지 않는다", async () => {
    const viewer = await newUser();
    const owner = await newUser();
    const save = (body: unknown) => call("/v1/me/public-profile", owner.token, { method: "PUT", body });
    const bad = [
      { bio: "가".repeat(41) },
      { links: ["a.com", "b.com", "c.com", "d.com", "e.com", "f.com"] },
      { links: ["javascript:x.com"] },
      { links: ["a@evil.com"] },
      { links: ["https://a.com"] },
      { styleTags: ["미니멀룩", "오피스룩", "러블리", "Y2K", "빈티지", "스트릿"] },
      { styleTags: ["아무 글자"] },
    ];
    for (const body of bad) {
      const response = await save(body);
      expect({ body, status: response.status }).toEqual({ body, status: 400 });
      expect(await response.json()).toEqual({ error: "invalid_body" });
    }
    expect((await save({ bio: "새 소개", links: ["youtube.com/@ria.fit", "instagram.com/ria.fit"], styleTags: ["러블리"] })).status).toBe(200);
    expect(await (await profileOf(viewer, owner.userId)).json()).toMatchObject({
      bio: "새 소개",
      links: ["youtube.com/@ria.fit", "instagram.com/ria.fit"],
      styleTags: ["러블리"],
    });
    expect((await call("/v1/me/visibility", owner.token, { method: "PUT", body: { visibility: "only_me" } })).status).toBe(200);
    expect((await profileOf(viewer, owner.userId)).status).toBe(404);

    // API 를 거치지 않고 DB 함수를 바로 불러도 꼴이 틀린 링크는 invalid 다.
    const direct = async (links: string[]) =>
      (
        await api.query<{ outcome: string }>(
          "SELECT nuno_set_public_profile($1, NULL, $2::text[], '{}'::text[]) AS outcome",
          [owner.userId, links],
        )
      )[0]?.outcome;
    for (const link of ["javascript:alert(1)", "javascript:x.com", "a@evil.com", "https://a.com", "a.c", "nodot", "a .com", "/x.com"]) {
      expect({ link, outcome: await direct([link]) }).toEqual({ link, outcome: "invalid" });
    }
    expect(await direct(["youtube.com/@ria.fit", "shop.example.co.kr:8080/a?b=c", "블로그.한국"])).toBe("ok");
  });

  it("D6: 받는 화면 JSON 의 owner 는 주인 프로필이 열려 있을 때만 있다", async () => {
    const viewer = await newUser();
    const nickname = `주인-${randomUUID().slice(0, 6)}`;
    const owner = await newUser("public", nickname);
    const look = await savedLook(owner, [SAMPLE("w05", "아이보리 니트", "top")]);
    const token = randomBytes(24).toString("base64url");
    await admin.query(
      `INSERT INTO share_links (id, token, user_id, look_id, result_id, client_request_id, created_at, copy_r2_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'copy/x.jpg')`,
      [randomUUID(), token, owner.userId, look.lookId, look.resultId, randomUUID(), NOW],
    );
    const view = async (who: User) =>
      (await (await call(`/v1/share-links/${token}/view`, who.token)).json()) as Record<string, unknown>;
    expect((await view(viewer)).owner).toEqual({ userId: owner.userId, nickname });
    // 내 링크에는 만든 사람이 없다.
    expect(await view(owner)).not.toHaveProperty("owner");
    await setSwitch("profile_follow", false);
    expect(await view(viewer)).not.toHaveProperty("owner");
    await setSwitch("profile_follow", true);
    await admin.query("UPDATE users SET profile_visibility = NULL WHERE id = $1", [owner.userId]);
    expect(await view(viewer)).not.toHaveProperty("owner");
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [owner.userId]);
    expect(await view(viewer)).not.toHaveProperty("owner");
    await admin.query("UPDATE users SET profile_visibility = 'public' WHERE id = $1", [owner.userId]);
    // 주인이 보는 사람을 차단하면 링크는 열리지만 만든 사람은 없다.
    await admin.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)", [
      owner.userId,
      viewer.userId,
      NOW,
    ]);
    const blocked = await view(viewer);
    expect(blocked.title).toBe("아이보리 니트");
    expect(blocked).not.toHaveProperty("owner");
  });

  it("W4F D1: 닉네임 묶음 주소는 열린 사용자의 지금 닉네임만 주고, 잘못된 목록은 400, 스위치가 꺼지면 503 이다", async () => {
    const tag = randomUUID().slice(0, 6);
    const viewer = await newUser("public", `Me-${tag}`);
    const open = await newUser("public", `Open-${tag}`);
    const other = await newUser("public", `Other-${tag}`);
    const onlyMe = await newUser("only_me", `OnlyMe-${tag}`);
    const unnamed = await newUser("public");
    const suspended = await newUser("public", `Suspended-${tag}`);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    const leaving = await newUser("public", `Leaving-${tag}`);
    expect((await call("/v1/account/deletion-request", leaving.token, { method: "POST" })).status).toBe(200);
    const blockedByMe = await newUser("public", `BlockedByMe-${tag}`);
    const blocksMe = await newUser("public", `BlocksMe-${tag}`);
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($3, $1, $4)",
      [viewer.userId, blockedByMe.userId, blocksMe.userId, NOW],
    );
    const nicknames = async (ids: string[]) => {
      const response = await call(`/v1/users/nicknames?ids=${ids.join(",")}`, viewer.token);
      return { status: response.status, body: (await response.json()) as { nicknames?: Record<string, string> } };
    };

    const all = [open, other, onlyMe, unnamed, suspended, leaving, blockedByMe, blocksMe, viewer].map(
      (user) => user.userId,
    );
    const first = await nicknames([...all, randomUUID(), open.userId]);
    expect(first.status).toBe(200);
    expect(first.body.nicknames).toEqual({ [open.userId]: `Open-${tag}`, [other.userId]: `Other-${tag}` });

    // 닉네임을 바꾸면 새 닉네임이고, 나만 보기로 바꾸면 빠진다. 같은 사용자의 프로필 주소도 함께 열린다(경로가 겹치지 않는다).
    await admin.query("UPDATE users SET nickname = $1 WHERE id = $2", [`Renamed-${tag}`, open.userId]);
    expect((await profileOf(viewer, open.userId)).status).toBe(200);
    await admin.query("UPDATE users SET profile_visibility = 'only_me' WHERE id = $1", [other.userId]);
    expect((await nicknames([open.userId, other.userId])).body.nicknames).toEqual({
      [open.userId]: `Renamed-${tag}`,
    });

    expect((await nicknames([])).status).toBe(400);
    expect((await nicknames(["not-a-uuid"])).status).toBe(400);
    expect((await nicknames([open.userId, "1234"])).status).toBe(400);
    const many = Array.from({ length: 101 }, () => randomUUID());
    expect((await nicknames(many)).status).toBe(400);
    expect((await nicknames(many.slice(0, 100))).status).toBe(200);
    // 같은 ID 가 두 번 들어도 한 명으로 센다.
    expect((await nicknames([...many.slice(0, 100), many[0] as string])).status).toBe(200);

    await setSwitch("profile_follow", false);
    try {
      const off = await nicknames([open.userId]);
      expect(off.status).toBe(503);
      expect(off.body).toEqual({ error: "switch_off" });
    } finally {
      await setSwitch("profile_follow", true);
    }
  });

  it("D8: profile_follow 가 꺼지면 이번 주소가 모두 503 이고, lookbook_visibility 가 꺼지면 프로필이 404 다", async () => {
    const viewer = await newUser();
    const owner = await newUser();
    await setSwitch("profile_follow", false);
    try {
      const calls = [
        profileOf(viewer, owner.userId),
        follow(viewer, owner.userId),
        unfollow(viewer, owner.userId),
        listOf(viewer, owner.userId, "followers").then((list) => ({ status: list.status })),
        listOf(viewer, owner.userId, "following").then((list) => ({ status: list.status })),
        call(`/v1/users/${owner.userId}/block`, viewer.token, { method: "POST" }),
        call("/v1/me/public-profile", viewer.token, { method: "PUT", body: { bio: "x" } }),
      ];
      for (const response of await Promise.all(calls)) expect(response.status).toBe(503);
      const switches = (await (await app.request("/v1/feature-switches")).json()) as {
        switches: { key: string; enabled: boolean }[];
      };
      expect(switches.switches.find((row) => row.key === "profile_follow")).toEqual({
        key: "profile_follow",
        enabled: false,
      });
    } finally {
      await setSwitch("profile_follow", true);
    }
    await setSwitch("lookbook_visibility", false);
    try {
      expect((await profileOf(viewer, owner.userId)).status).toBe(404);
      expect((await follow(viewer, owner.userId)).status).toBe(404);
    } finally {
      await setSwitch("lookbook_visibility", true);
    }
  });
});
