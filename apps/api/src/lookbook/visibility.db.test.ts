import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 룩북 공개 범위, 대표 룩, 계정 공개 범위, 남에게 보일 룩 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 결과 행 넣기, 숨기기, 차단, 스위치 바꾸기는 관리자로 한다. 2040년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2040-03-01T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

const setSwitch = (on: boolean) =>
  admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = 'lookbook_visibility'", [on]);

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-visibility-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, { devRoutes: true, now: () => NOW, results: store });
  await setSwitch(true);
});

afterAll(async () => {
  await setSwitch(false);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

interface SignedIn {
  token: string;
  userId: string;
}

interface Look {
  lookId: string;
  resultId: string;
}

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(visibility: "public" | "only_me" | null = "public"): Promise<SignedIn> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  const user = (await response.json()) as SignedIn;
  if (visibility) {
    expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility } })).status).toBe(200);
  }
  return user;
}

/** 다 만든 결과 하나를 관리자로 넣고 「내 룩북에 저장」 으로 「모든 룩」 줄을 만든다. */
async function savedLook(user: SignedIn): Promise<Look> {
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
    body: { wornItems: [] },
  });
  expect(keep.status).toBe(200);
  return { lookId: ((await keep.json()) as { lookId: string }).lookId, resultId };
}

async function newBook(user: SignedIn, title: string): Promise<string> {
  const response = await call("/v1/lookbooks", user.token, { method: "POST", body: { title } });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

/** 결과를 룩북에 복사하고 그 룩북 줄을 준다. */
async function inBook(user: SignedIn, look: Look, book: string): Promise<Look> {
  const response = await call(`/v1/looks/${look.lookId}/copy`, user.token, {
    method: "POST",
    body: { lookbookId: book },
  });
  expect(response.status).toBe(201);
  return { lookId: ((await response.json()) as { lookId: string }).lookId, resultId: look.resultId };
}

/** 룩 하나를 새로 만들어 그 룩북에 담는다. */
async function bookLook(user: SignedIn, book: string): Promise<Look> {
  return inBook(user, await savedLook(user), book);
}

const setVisibility = (user: SignedIn, book: string, visibility: string, lookIds?: unknown) =>
  call(`/v1/lookbooks/${book}/visibility`, user.token, {
    method: "PUT",
    body: lookIds === undefined ? { visibility } : { visibility, lookIds },
  });
const setFeatured = (user: SignedIn, resultIds: string[]) =>
  call("/v1/featured-looks", user.token, { method: "PUT", body: { resultIds } });

async function visibleLookIds(owner: SignedIn, viewer: string | null): Promise<string[]> {
  const rows = await api.query<{ look_id: string }>(
    "SELECT look_id FROM nuno_visible_lookbook_looks($1, $2)",
    [owner.userId, viewer],
  );
  return rows.map((row) => row.look_id).sort();
}

async function visibleFeatured(owner: SignedIn, viewer: string | null = null): Promise<string[]> {
  const rows = await api.query<{ result_id: string }>(
    "SELECT result_id FROM nuno_visible_featured_looks($1, $2) ORDER BY slot",
    [owner.userId, viewer],
  );
  return rows.map((row) => row.result_id);
}

async function myFeatured(user: SignedIn): Promise<string[]> {
  const response = await call("/v1/featured-looks", user.token);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { max: number; looks: { resultId: string }[] };
  expect(body.max).toBe(3);
  return body.looks.map((look) => look.resultId);
}

async function bookVisibility(user: SignedIn, book: string): Promise<string | undefined> {
  const response = await call("/v1/lookbooks", user.token);
  const body = (await response.json()) as { books: { id: string; visibility: string }[] };
  return body.books.find((b) => b.id === book)?.visibility;
}

const sorted = (ids: string[]) => [...ids].sort();

describe("룩북 공개 범위", () => {
  it("D1: 이미 있던 룩북과 새 룩북은 비공개이고, 전체 공개, 일부 공개, 비공개를 저장한다. 일부 공개를 다시 저장하면 이번에 고른 줄만 켜진다", async () => {
    const user = await newUser();
    const book = await newBook(user, "겨울 출근");
    expect(await bookVisibility(user, book)).toBe("private");
    const [a, b, c] = [await bookLook(user, book), await bookLook(user, book), await bookLook(user, book)];

    const all = await setVisibility(user, book, "public");
    expect(all.status).toBe(200);
    expect(await all.json()).toEqual({ visibility: "public", publicCount: 3, unfeatured: 0 });
    expect(await visibleLookIds(user, null)).toEqual(sorted([a.lookId, b.lookId, c.lookId]));

    const partial = await setVisibility(user, book, "partial", [a.lookId, b.lookId]);
    expect(await partial.json()).toEqual({ visibility: "partial", publicCount: 2, unfeatured: 0 });
    expect(await bookVisibility(user, book)).toBe("partial");
    expect(await visibleLookIds(user, null)).toEqual(sorted([a.lookId, b.lookId]));

    const again = await setVisibility(user, book, "partial", [c.lookId]);
    expect(await again.json()).toEqual({ visibility: "partial", publicCount: 1, unfeatured: 0 });
    expect(await visibleLookIds(user, null)).toEqual([c.lookId]);

    const looks = (await (await call(`/v1/looks?lookbook=${book}`, user.token)).json()) as {
      looks: { lookId: string; isPublic: boolean; resultPublic: boolean }[];
    };
    expect(Object.fromEntries(looks.looks.map((l) => [l.lookId, [l.isPublic, l.resultPublic]]))).toEqual({
      [a.lookId]: [false, false],
      [b.lookId]: [false, false],
      [c.lookId]: [true, true],
    });

    const closed = await setVisibility(user, book, "private");
    expect(await closed.json()).toEqual({ visibility: "private", publicCount: 0, unfeatured: 0 });
    expect(await visibleLookIds(user, null)).toEqual([]);
  });

  it("D1: 남의 룩북은 404, 일부 공개에 고른 줄이 없으면 400 no_looks_picked, 다른 룩북 줄이면 400 invalid_look 이다", async () => {
    const owner = await newUser();
    const other = await newUser();
    const book = await newBook(owner, "겨울 출근");
    const otherBook = await newBook(owner, "주말");
    await bookLook(owner, book);
    const elsewhere = await bookLook(owner, otherBook);
    const allRow = await savedLook(owner);

    expect((await setVisibility(other, book, "public")).status).toBe(404);
    expect((await setVisibility(other, randomUUID(), "public")).status).toBe(404);
    for (const lookIds of [undefined, []]) {
      const refused = await setVisibility(owner, book, "partial", lookIds);
      expect({ lookIds, status: refused.status, body: await refused.json() }).toEqual({
        lookIds,
        status: 400,
        body: { error: "no_looks_picked" },
      });
    }
    for (const lookIds of [[elsewhere.lookId], [allRow.lookId], ["not-a-uuid"]]) {
      const refused = await setVisibility(owner, book, "partial", lookIds);
      expect({ lookIds, status: refused.status, body: await refused.json() }).toEqual({
        lookIds,
        status: 400,
        body: { error: "invalid_look" },
      });
    }
    expect((await setVisibility(owner, book, "friends")).status).toBe(400);
    expect(await bookVisibility(owner, book)).toBe("private");
  });

  it("D1: 일부 공개(A, B)를 비공개로 바꾸면 줄이 모두 꺼지고, 그 뒤 C 하나를 공개하면 C 만 보인다", async () => {
    const user = await newUser();
    const book = await newBook(user, "겨울 출근");
    const [a, b, c] = [await bookLook(user, book), await bookLook(user, book), await bookLook(user, book)];
    expect((await setVisibility(user, book, "partial", [a.lookId, b.lookId])).status).toBe(200);
    expect((await setVisibility(user, book, "private")).status).toBe(200);
    const [flags] = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM looks WHERE lookbook_id = $1 AND is_public",
      [book],
    );
    expect(flags?.n).toBe(0);

    const published = await call(`/v1/looks/${c.lookId}/publish`, user.token, { method: "POST" });
    expect(published.status).toBe(200);
    expect(await published.json()).toEqual({ lookbookId: book, lookbookTitle: "겨울 출근" });
    expect(await bookVisibility(user, book)).toBe("partial");
    expect(await visibleLookIds(user, null)).toEqual([c.lookId]);

    // 전체 공개를 거쳐도 같다.
    expect((await setVisibility(user, book, "public")).status).toBe(200);
    expect((await setVisibility(user, book, "private")).status).toBe(200);
    expect((await call(`/v1/looks/${a.lookId}/publish`, user.token, { method: "POST" })).status).toBe(200);
    expect(await visibleLookIds(user, null)).toEqual([a.lookId]);
  });
});

describe("남에게 보일 룩", () => {
  it("D2: 전체 공개 룩북의 모든 룩, 일부 공개 룩북의 고른 룩만 내고 비공개 룩북, 「모든 룩」 줄, 숨기거나 지운 결과는 내지 않는다", async () => {
    const owner = await newUser();
    const viewer = await newUser();
    const open = await newBook(owner, "겨울 출근");
    const some = await newBook(owner, "주말");
    const closed = await newBook(owner, "비밀");
    const [o1, o2] = [await bookLook(owner, open), await bookLook(owner, open)];
    const [s1, s2] = [await bookLook(owner, some), await bookLook(owner, some)];
    await bookLook(owner, closed);
    await savedLook(owner);
    const hidden = await bookLook(owner, open);
    const deleted = await bookLook(owner, open);
    expect((await setVisibility(owner, open, "public")).status).toBe(200);
    expect((await setVisibility(owner, some, "partial", [s1.lookId])).status).toBe(200);
    await admin.query(
      "UPDATE generation_results SET hidden_at = $2, hidden_reason = 'report' WHERE id = $1",
      [hidden.resultId, NOW],
    );
    await admin.query("UPDATE generation_results SET storage_state = 'deleted' WHERE id = $1", [
      deleted.resultId,
    ]);

    const expected = sorted([o1.lookId, o2.lookId, s1.lookId]);
    expect(await visibleLookIds(owner, viewer.userId)).toEqual(expected);
    expect(await visibleLookIds(owner, null)).toEqual(expected);
    expect(expected).not.toContain(s2.lookId);
  });

  it("D2: 주인 계정이 나만 보기나 빈 값, 주인이 active 가 아님, 어느 쪽이든 차단, 스위치 꺼짐이면 빈 결과다", async () => {
    const viewer = await newUser();
    const ready = async (visibility: "public" | "only_me" | null) => {
      const owner = await newUser(visibility);
      const book = await newBook(owner, "겨울 출근");
      const look = await bookLook(owner, book);
      expect((await setVisibility(owner, book, "public")).status).toBe(200);
      expect((await setFeatured(owner, [look.resultId])).status).toBe(200);
      return owner;
    };
    const shown = await ready("public");
    expect(await visibleLookIds(shown, viewer.userId)).toHaveLength(1);
    expect(await visibleFeatured(shown, viewer.userId)).toHaveLength(1);

    const closedCases: [string, SignedIn, string | null][] = [];
    closedCases.push(["나만 보기", await ready("only_me"), viewer.userId]);
    closedCases.push(["빈 값", await ready(null), null]);
    const suspended = await ready("public");
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);
    closedCases.push(["정지", suspended, viewer.userId]);
    const blockedByOwner = await ready("public");
    const blockedByViewer = await ready("public");
    // 주인이 보는 사람을 차단한 경우와 보는 사람이 주인을 차단한 경우.
    await admin.query(
      "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $4), ($2, $3, $4)",
      [blockedByOwner.userId, viewer.userId, blockedByViewer.userId, NOW],
    );
    closedCases.push(["주인이 차단", blockedByOwner, viewer.userId]);
    closedCases.push(["보는 사람이 차단", blockedByViewer, viewer.userId]);
    for (const [label, owner, who] of closedCases) {
      expect({ label, looks: await visibleLookIds(owner, who), featured: await visibleFeatured(owner, who) }).toEqual({
        label,
        looks: [],
        featured: [],
      });
    }
    // 로그인 안 한 보는 사람도 같은 규칙이다. 차단 줄은 보지 않는다.
    expect(await visibleLookIds(blockedByViewer, null)).toHaveLength(1);

    await setSwitch(false);
    try {
      expect(await visibleLookIds(shown, viewer.userId)).toEqual([]);
      expect(await visibleFeatured(shown, viewer.userId)).toEqual([]);
    } finally {
      await setSwitch(true);
    }
  });
});

describe("대표 룩", () => {
  it("D3: 순서대로 저장하고 그 순서로 낸다. 4개, 같은 결과 두 번, 공개가 아닌 결과, 남의 결과는 거절한다", async () => {
    const user = await newUser();
    const other = await newUser();
    const book = await newBook(user, "겨울 출근");
    const looks = [];
    for (let i = 0; i < 4; i += 1) looks.push(await bookLook(user, book));
    expect((await setVisibility(user, book, "public")).status).toBe(200);
    const [a, b, c, d] = looks.map((look) => look.resultId) as [string, string, string, string];

    const saved = await setFeatured(user, [c, a, b]);
    expect(saved.status).toBe(200);
    expect(await myFeatured(user)).toEqual([c, a, b]);
    expect(await visibleFeatured(user)).toEqual([c, a, b]);

    const privateBook = await newBook(user, "비밀");
    const hiddenLook = await bookLook(user, privateBook);
    const otherBook = await newBook(other, "남의 책");
    const othersLook = await bookLook(other, otherBook);
    expect((await setVisibility(other, otherBook, "public")).status).toBe(200);
    const cases: [string, string[], number, string][] = [
      ["4개", [a, b, c, d], 400, "too_many_featured"],
      ["같은 결과 두 번", [a, a], 400, "duplicate_look"],
      ["비공개 결과", [hiddenLook.resultId], 409, "look_not_public"],
      ["남의 결과", [othersLook.resultId], 409, "look_not_public"],
    ];
    for (const [label, ids, status, error] of cases) {
      const refused = await setFeatured(user, ids);
      expect({ label, status: refused.status, body: await refused.json() }).toEqual({
        label,
        status,
        body: { error },
      });
    }
    expect(await myFeatured(user)).toEqual([c, a, b]);
    const listed = (await (await call(`/v1/looks?lookbook=${book}`, user.token)).json()) as {
      looks: { resultId: string; featured: boolean }[];
    };
    expect(listed.looks.filter((l) => l.featured).map((l) => l.resultId).sort()).toEqual(sorted([a, b, c]));
  });

  it("D3: 비공개로 바꾸기, 비공개 룩북으로 옮기기, 「이 룩 비공개」 끄기는 대표 룩을 빼고 뺀 수를 준다. 다른 공개 룩북에도 든 결과는 남는다", async () => {
    const user = await newUser();
    const open = await newBook(user, "겨울 출근");
    const some = await newBook(user, "주말");
    const closed = await newBook(user, "비밀");
    const both = await bookLook(user, open);
    await inBook(user, both, some);
    const onlyOpen = await bookLook(user, open);
    const mover = await bookLook(user, some);
    const chip = await bookLook(user, some);
    expect((await setVisibility(user, open, "public")).status).toBe(200);
    expect((await setVisibility(user, some, "partial", [mover.lookId, chip.lookId])).status).toBe(200);
    expect((await setFeatured(user, [both.resultId, onlyOpen.resultId, mover.resultId])).status).toBe(200);

    // 「주말」 을 비공개로 바꾸면 mover 가 빠진다. both 는 「겨울 출근」 에도 공개라 남는다.
    const closing = await setVisibility(user, some, "private");
    expect(await closing.json()).toEqual({ visibility: "private", publicCount: 0, unfeatured: 1 });
    expect(await myFeatured(user)).toEqual([both.resultId, onlyOpen.resultId]);

    // 칩 끄기
    expect((await setVisibility(user, some, "partial", [chip.lookId])).status).toBe(200);
    expect((await setFeatured(user, [both.resultId, chip.resultId])).status).toBe(200);
    const off = await call(`/v1/looks/${chip.lookId}/public`, user.token, { method: "PUT", body: { on: false } });
    expect(await off.json()).toEqual({ on: false, unfeatured: 1 });
    expect(await myFeatured(user)).toEqual([both.resultId]);

    // 비공개 룩북으로 옮기기
    const openRow = (await (await call(`/v1/looks?lookbook=${open}`, user.token)).json()) as {
      looks: { lookId: string; resultId: string }[];
    };
    const onlyOpenRow = openRow.looks.find((l) => l.resultId === onlyOpen.resultId)?.lookId ?? "";
    expect((await setFeatured(user, [both.resultId, onlyOpen.resultId])).status).toBe(200);
    const moved = await call(`/v1/looks/${onlyOpenRow}/move`, user.token, {
      method: "POST",
      body: { lookbookId: closed },
    });
    expect(await moved.json()).toEqual({ lookId: onlyOpenRow, fromLookbookId: open, wasPublic: false, unfeatured: 1 });
    expect(await myFeatured(user)).toEqual([both.resultId]);
  });

  it("D3: 일부 공개에서 공개한 줄을 옮기면 wasPublic 이 참이고 옮긴 줄은 꺼진다", async () => {
    const user = await newUser();
    const some = await newBook(user, "주말");
    const target = await newBook(user, "겨울 출근");
    const look = await bookLook(user, some);
    expect((await setVisibility(user, some, "partial", [look.lookId])).status).toBe(200);
    expect((await setVisibility(user, target, "partial", [await bookLook(user, target).then((l) => l.lookId)])).status).toBe(200);
    const moved = await call(`/v1/looks/${look.lookId}/move`, user.token, {
      method: "POST",
      body: { lookbookId: target },
    });
    expect(await moved.json()).toEqual({ lookId: look.lookId, fromLookbookId: some, wasPublic: true, unfeatured: 0 });
    const [row] = await admin.query<{ is_public: boolean }>("SELECT is_public FROM looks WHERE id = $1", [look.lookId]);
    expect(row?.is_public).toBe(false);
  });

  it("D3: 신고나 삭제 신청으로 숨긴 결과는 내 대표 룩과 남에게 보일 대표 룩에서 빠지고, 숨김이 풀리면 다시 나온다", async () => {
    const user = await newUser();
    const book = await newBook(user, "겨울 출근");
    const [a, b] = [await bookLook(user, book), await bookLook(user, book)];
    expect((await setVisibility(user, book, "public")).status).toBe(200);
    expect((await setFeatured(user, [a.resultId, b.resultId])).status).toBe(200);
    for (const reason of ["report", "deletion_pending"]) {
      await admin.query(
        "UPDATE generation_results SET hidden_at = $2, hidden_reason = $3 WHERE id = $1",
        [a.resultId, NOW, reason],
      );
      expect({ reason, mine: await myFeatured(user), others: await visibleFeatured(user) }).toEqual({
        reason,
        mine: [b.resultId],
        others: [b.resultId],
      });
      await admin.query(
        "UPDATE generation_results SET hidden_at = NULL, hidden_reason = NULL WHERE id = $1",
        [a.resultId],
      );
      expect(await myFeatured(user)).toEqual([a.resultId, b.resultId]);
    }
  });
});

describe("공개하기와 계정 공개 범위", () => {
  it("D4: 비공개 룩북 줄을 일부 공개와 그 줄 하나로 바꾸고, 「모든 룩」 줄이면 그 결과가 든 룩북 줄을 쓰며, 룩북에 든 적 없는 결과는 409 not_in_lookbook 이다", async () => {
    const user = await newUser();
    const book = await newBook(user, "주말");
    const [target, rest] = [await bookLook(user, book), await bookLook(user, book)];
    const published = await call(`/v1/looks/${target.lookId}/publish`, user.token, { method: "POST" });
    expect(await published.json()).toEqual({ lookbookId: book, lookbookTitle: "주말" });
    expect(await bookVisibility(user, book)).toBe("partial");
    expect(await visibleLookIds(user, null)).toEqual([target.lookId]);
    expect(await visibleLookIds(user, null)).not.toContain(rest.lookId);

    const another = await newBook(user, "겨울 출근");
    const viaAll = await savedLook(user);
    const row = await inBook(user, viaAll, another);
    const fromAll = await call(`/v1/looks/${viaAll.lookId}/publish`, user.token, { method: "POST" });
    expect(await fromAll.json()).toEqual({ lookbookId: another, lookbookTitle: "겨울 출근" });
    expect(await visibleLookIds(user, null)).toEqual(sorted([target.lookId, row.lookId]));

    const loose = await savedLook(user);
    const refused = await call(`/v1/looks/${loose.lookId}/publish`, user.token, { method: "POST" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "not_in_lookbook" });
    expect((await call(`/v1/looks/${randomUUID()}/publish`, user.token, { method: "POST" })).status).toBe(404);
  });

  it("D4: 「이 룩 비공개」 칩은 일부 공개 룩북 줄에만 받고 나머지는 409 not_partial 이다", async () => {
    const user = await newUser();
    const book = await newBook(user, "겨울 출근");
    const look = await bookLook(user, book);
    const toggle = (on: boolean) => call(`/v1/looks/${look.lookId}/public`, user.token, { method: "PUT", body: { on } });
    expect((await toggle(true)).status).toBe(409);
    expect((await setVisibility(user, book, "public")).status).toBe(200);
    expect((await toggle(false)).status).toBe(409);
    expect((await setVisibility(user, book, "partial", [look.lookId])).status).toBe(200);
    expect(await (await toggle(false)).json()).toEqual({ on: false, unfeatured: 0 });
    // 공개 룩이 0개가 되어도 막지 않는다. 범위는 일부 공개 그대로이고 남에게 보이는 룩은 없다.
    expect(await bookVisibility(user, book)).toBe("partial");
    expect(await visibleLookIds(user, null)).toEqual([]);
    expect(await (await toggle(true)).json()).toEqual({ on: true, unfeatured: 0 });
  });

  it("D4: 남의 룩 줄은 공개하기, 「이 룩 비공개」 칩, 옮기기 함수 모두 없는 줄로 다루고 그 룩북과 줄을 바꾸지 않는다", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const ownerBook = await newBook(owner, "주말");
    const intruderBook = await newBook(intruder, "겨울 출근");
    const look = await bookLook(owner, ownerBook);
    const lookRow = async () =>
      (await admin.query<{ lookbook_id: string; is_public: boolean }>(
        "SELECT lookbook_id, is_public FROM looks WHERE id = $1",
        [look.lookId],
      ))[0];

    const publish = await call(`/v1/looks/${look.lookId}/publish`, intruder.token, { method: "POST" });
    expect(publish.status).toBe(404);
    const chip = await call(`/v1/looks/${look.lookId}/public`, intruder.token, { method: "PUT", body: { on: true } });
    expect(chip.status).toBe(404);
    // 옮기기 주소는 함수 앞에서 주인을 확인하므로, 함수 자체도 남의 줄을 거르는지 직접 부른다.
    const [moved] = await api.query<{ error_code: string | null }>(
      "SELECT * FROM nuno_move_look($1, $2, $3)",
      [intruder.userId, look.lookId, intruderBook],
    );
    expect(moved?.error_code).toBe("not_found");

    expect(await bookVisibility(owner, ownerBook)).toBe("private");
    expect(await lookRow()).toEqual({ lookbook_id: ownerBook, is_public: false });
    expect(await visibleLookIds(owner, null)).toEqual([]);
  });

  it("D4: 계정 공개 범위는 PUT 과 GET 이 맞고, initial 은 빈 값일 때만 쓴다", async () => {
    const user = await newUser(null);
    const read = async () =>
      ((await (await call("/v1/me/visibility", user.token)).json()) as { visibility: string | null }).visibility;
    expect(await read()).toBeNull();
    const first = await call("/v1/me/visibility/initial", user.token, { method: "POST", body: { visibility: "only_me" } });
    expect(await first.json()).toEqual({ visibility: "only_me" });
    const second = await call("/v1/me/visibility/initial", user.token, { method: "POST", body: { visibility: "public" } });
    expect(await second.json()).toEqual({ visibility: "only_me" });
    expect(await read()).toBe("only_me");
    expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility: "public" } })).status).toBe(200);
    expect(await read()).toBe("public");
    expect((await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility: "friends" } })).status).toBe(400);
    expect(await read()).toBe("public");
  });
});

describe("권한과 스위치", () => {
  it("D5: nuno_api 는 공개 범위 칸을 직접 쓰지 못하고 대표 룩 표를 읽지 못한다", async () => {
    const denied = [
      "UPDATE lookbooks SET visibility = 'public' WHERE false",
      "UPDATE looks SET is_public = true WHERE false",
      "UPDATE looks SET lookbook_id = NULL WHERE false",
      "UPDATE users SET profile_visibility = 'public' WHERE false",
      "SELECT count(*) FROM featured_looks",
    ];
    for (const sql of denied) {
      const code = await api.query(sql).then(
        () => "ok",
        (error: unknown) => (error as { code?: string }).code,
      );
      expect({ sql, code }).toEqual({ sql, code: "42501" });
    }
  });

  it("D6: 스위치가 꺼진 동안 새 쓰기 주소는 503 switch_off 이고 읽기와 기존 룩북 주소는 그대로다", async () => {
    const user = await newUser();
    const book = await newBook(user, "겨울 출근");
    const look = await bookLook(user, book);
    await setSwitch(false);
    try {
      const switches = (await (await app.request("/v1/feature-switches")).json()) as {
        switches: { key: string; enabled: boolean }[];
      };
      expect(switches.switches.find((s) => s.key === "lookbook_visibility")).toEqual({
        key: "lookbook_visibility",
        enabled: false,
      });
      const writes: [string, Response][] = [
        ["공개 범위", await setVisibility(user, book, "public")],
        ["칩", await call(`/v1/looks/${look.lookId}/public`, user.token, { method: "PUT", body: { on: true } })],
        ["공개하기", await call(`/v1/looks/${look.lookId}/publish`, user.token, { method: "POST" })],
        ["대표 룩", await setFeatured(user, [])],
        ["계정 범위", await call("/v1/me/visibility", user.token, { method: "PUT", body: { visibility: "only_me" } })],
      ];
      for (const [label, response] of writes) {
        expect({ label, status: response.status, body: await response.json() }).toEqual({
          label,
          status: 503,
          body: { error: "switch_off" },
        });
      }
      expect((await call("/v1/featured-looks", user.token)).status).toBe(200);
      const books = (await (await call("/v1/lookbooks", user.token)).json()) as {
        books: { id: string; visibility: string }[];
      };
      expect(books.books.map((b) => b.visibility)).toEqual(["private"]);
    } finally {
      await setSwitch(true);
    }
  });
});
