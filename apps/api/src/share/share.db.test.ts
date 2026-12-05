import { randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { migrate, MIGRATIONS_DIR } from "../db/migrate.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "../generation/worker.ts";
import { openResultToOthers } from "../safety/open-result-fixture.ts";

// 공유 링크 판(판 17, 만료를 없앤 판 24)의 DB 함수 시험. 실제 Postgres 에 붙는다.
// 링크 함수는 nuno_api 로 부르고, 행 확인과 정지, 스위치 되돌리기는 관리자로 한다.
// 신고와 작업 선점이 모든 사용자를 훑으므로 2031년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
// 시험 DB 둘째 판(test-b)은 첫 판의 기록을 안고 돈다. 단언은 이 파일이 만든 사용자와 토큰으로만 한다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-share-${randomUUID()}`;
const SECRET = "db-test";
const DAY_MS = 24 * 60 * 60 * 1000;
let resultDir = "";
let store: LocalResultStore;

const pgError = (error: unknown) => (error as { code?: string }).code;
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);
const newToken = () => randomBytes(24).toString("base64url");

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-share-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  await seedPresetTwins(store);
  await setSwitch("generate_look", true);
  await setSwitch("create_share_link", true);
  await setSwitch("view_share_link", true);
  // 남의 결과 신고(nuno_submit_report)는 열린 공개 룩에만 받는다. 신고를 넣는 시험이 결과를 공개 룩북에 넣는다.
  await setSwitch("lookbook_visibility", true);
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await setSwitch("generate_look", false);
  await setSwitch("create_share_link", false);
  await setSwitch("view_share_link", false);
  await setSwitch("lookbook_visibility", false);
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

function appAt(at: Date) {
  const app = createApp(api, {
    devRoutes: true,
    now: () => at,
    results: store,
    files: { secret: SECRET, read: (key) => store.read(key) },
  });
  return (path: string, token: string | null, body?: unknown) =>
    app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
}

interface User {
  token: string;
  userId: string;
  subject: string;
}

async function login(at: Date, subject = `db-test-${randomUUID()}`): Promise<User> {
  const response = await appAt(at)("/v1/dev/login", null, { subject });
  expect(response.status).toBe(200);
  return { ...((await response.json()) as { token: string; userId: string }), subject };
}

/** 입은 옷 칸에 누끼 키와 주인 ID 같은 다른 칸을 섞어, 받는 화면이 이름과 분류만 고르는지 본다 */
const wornItemsOf = (ownerId: string) => [
  {
    id: randomUUID(),
    name: "검정 니트",
    category: "top",
    closet: "mine",
    nukki: `garments/${ownerId}/cutout.png`,
    cutoutKey: `u/${ownerId}/garments/a.png`,
  },
  { name: "청바지", category: "bottom", ownerId },
  { name: 42, category: "shoes" },
  "문자열 한 칸",
];

/** 그 시각에 완성 룩을 만들고 저장한다. owner 가 없으면 새 계정을 만든다 */
async function savedLook(at: Date, given?: User) {
  const call = appAt(at);
  const owner = given ?? (await login(at));
  if (!given) {
    const consent = await call("/v1/consents", owner.token, {
      kind: CONSENT_KIND,
      textVersion: CONSENT_TEXT_VERSION,
    });
    expect(consent.status).toBe(201);
  }
  const submitted = await call("/v1/generation-jobs", owner.token, {
    requestId: `req-${randomUUID()}`,
    manifest: { twin: { preset: "harin", version: 1 }, items: [randomUUID()] },
    consentVersion: CONSENT_TEXT_VERSION,
  });
  expect(submitted.status).toBe(202);
  const { jobId } = (await submitted.json()) as { jobId: string };
  const deps: WorkerDeps = {
    db: api,
    store,
    check: createFakeImageCheck(),
    push: { send: () => Promise.resolve() },
    now: () => at,
    chooseProvider: () =>
      Promise.resolve({
        provider: createFakeProvider("succeed", 0.04),
        model: "m",
        failCheckOnce: false,
      }),
  };
  await expireQueuedJobs(deps);
  expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
  const kept = await call(`/v1/generation-jobs/${jobId}/keep`, owner.token, {
    wornItems: wornItemsOf(owner.userId),
  });
  expect(kept.status).toBe(200);
  const { lookId } = (await kept.json()) as { lookId: string };
  const [row] = await admin.query<{ result_id: string }>(
    "SELECT result_id FROM looks WHERE id = $1",
    [lookId],
  );
  if (!row) throw new Error("저장한 룩이 없다");
  return { owner, lookId, resultId: row.result_id };
}

interface Created {
  link_id: string | null;
  token: string | null;
  created_at: Date | null;
  expires_at: Date | null;
  copy_r2_key: string | null;
  result_key: string | null;
  reused: boolean;
  error_code: string | null;
}

async function createLink(
  at: Date,
  userId: string,
  lookId: string,
  options: { days?: number | null; requestId?: string; token?: string } = {},
): Promise<Created> {
  const linkId = randomUUID();
  const [row] = await api.query<Created>(
    "SELECT * FROM nuno_create_share_link($1, $2, $3, $4, $5, $6, $7, $8)",
    [
      userId,
      lookId,
      linkId,
      options.token ?? newToken(),
      options.requestId ?? randomUUID(),
      options.days === undefined ? 7 : options.days,
      `u/${userId}/share/${linkId}.jpg`,
      at,
    ],
  );
  if (!row) throw new Error("만들기 함수가 행을 주지 않았다");
  return row;
}

async function createdToken(
  at: Date,
  userId: string,
  lookId: string,
  days: number | null = 7,
): Promise<string> {
  const created = await createLink(at, userId, lookId, { days });
  expect(created.error_code).toBeNull();
  if (!created.token) throw new Error("토큰이 없다");
  return created.token;
}

interface Viewed {
  worn_items: unknown;
  created_at: Date;
  expires_at: Date;
  copy_r2_key: string;
}

const view = (token: string, at: Date, options: { viewer?: string; count?: boolean } = {}) =>
  api.query<Viewed>("SELECT * FROM nuno_view_share_link($1, $2, $3, $4)", [
    token,
    options.viewer ?? null,
    options.count ?? false,
    at,
  ]);

const linkRow = async (token: string) =>
  (
    await admin.query<{
      id: string;
      revoked_at: Date | null;
      revoke_reason: string | null;
      open_count: number;
      expires_at: Date | null;
    }>(
      "SELECT id, revoked_at, revoke_reason, open_count, expires_at FROM share_links WHERE token = $1",
      [token],
    )
  )[0];

const linksOfLook = async (lookId: string) =>
  admin.query<{ id: string }>("SELECT id FROM share_links WHERE look_id = $1", [lookId]);

/**
 * 다른 연결의 호출이 행 잠금을 기다리기 시작할 때까지 기다린다.
 * 잠금을 잡지 않는 구현이면 호출이 먼저 끝나므로 그때 바로 돌아온다.
 */
async function waitForLockWait(pending: Promise<unknown>, fn: string) {
  let done = false;
  const finish = () => {
    done = true;
  };
  void pending.then(finish, finish);
  for (let i = 0; i < 250 && !done; i += 1) {
    const [row] = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND position($1 in query) > 0`,
      [fn],
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("링크 만들기", () => {
  it("D2: 같은 요청 ID 로 다섯 번을 한꺼번에 불러도 링크는 1개이고 모두 같은 토큰을 받는다", async () => {
    const at = new Date("2031-01-02T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const requestId = randomUUID();
    const results = await Promise.all(
      [0, 1, 2, 3, 4].map(() => createLink(at, owner.userId, lookId, { requestId, days: 1 })),
    );
    expect(results.every((row) => row.error_code === null)).toBe(true);
    expect(new Set(results.map((row) => row.token)).size).toBe(1);
    expect(new Set(results.map((row) => row.copy_r2_key)).size).toBe(1);
    expect(results.filter((row) => !row.reused)).toHaveLength(1);
    // API 는 원본 키를 받은 호출에서만 사본을 쓴다. 다섯 번 눌러도 사본은 한 장이다.
    expect(results.filter((row) => row.result_key !== null)).toHaveLength(1);
    expect(results.find((row) => !row.reused)?.result_key).toMatch(
      new RegExp(`^u/${owner.userId}/looks/`),
    );
    expect(await linksOfLook(lookId)).toHaveLength(1);
    expect(results[0]?.expires_at?.getTime()).toBe(later(at, DAY_MS).getTime());
  });

  it("같은 룩을 요청 ID 를 바꿔 다시 공유하면 열린 링크를 그대로 주고 사본을 새로 쓰지 않으며, 공유를 중지한 뒤에는 새 링크를 만든다", async () => {
    const at = new Date("2031-01-02T02:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const first = await createLink(at, owner.userId, lookId, { days: null });
    expect({ error: first.error_code, reused: first.reused }).toEqual({
      error: null,
      reused: false,
    });
    expect(first.result_key).not.toBeNull();

    // 요청 ID 를 바꿔 한꺼번에 세 번 불러도 같은 링크다. 원본 키를 주지 않으니 API 는 사본을 쓰지 않는다.
    const again = await Promise.all(
      [0, 1, 2].map(() => createLink(later(at, 1000), owner.userId, lookId, { days: null })),
    );
    expect(
      again.map((row) => ({
        error: row.error_code,
        link: row.link_id,
        token: row.token,
        copy: row.copy_r2_key,
        reused: row.reused,
        key: row.result_key,
      })),
    ).toEqual(
      [0, 1, 2].map(() => ({
        error: null,
        link: first.link_id,
        token: first.token,
        copy: first.copy_r2_key,
        reused: true,
        key: null,
      })),
    );
    expect(await linksOfLook(lookId)).toHaveLength(1);

    // 같은 사람의 다른 룩은 따로 링크를 받는다.
    const { lookId: otherLook } = await savedLook(at, owner);
    const other = await createLink(at, owner.userId, otherLook, { days: null });
    expect(other.reused).toBe(false);
    expect(other.link_id).not.toBe(first.link_id);

    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [
      owner.userId,
      first.link_id,
      later(at, 2000),
    ]);
    const fresh = await createLink(later(at, 3000), owner.userId, lookId, { days: null });
    expect({ error: fresh.error_code, reused: fresh.reused }).toEqual({
      error: null,
      reused: false,
    });
    expect(fresh.link_id).not.toBe(first.link_id);
    expect(fresh.result_key).not.toBeNull();
    expect(await linksOfLook(lookId)).toHaveLength(2);
    expect(await view(first.token as string, later(at, 3000))).toHaveLength(0);
    expect(await view(fresh.token as string, later(at, 3000))).toHaveLength(1);
  });

  it("D2: 일수를 비우면 만료 없는 링크이고, 일수를 주면 1, 7, 30일만 받으며 다른 값은 invalid_expiry 로 링크를 만들지 않는다", async () => {
    const at = new Date("2031-01-03T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    // 일수를 비운 호출은 같은 룩의 열린 링크를 다시 주므로 먼저 만든다.
    const forever = await createLink(at, owner.userId, lookId, { days: null });
    expect({ error: forever.error_code, expires: forever.expires_at }).toEqual({
      error: null,
      expires: null,
    });
    for (const days of [1, 7, 30]) {
      const created = await createLink(at, owner.userId, lookId, { days });
      expect(created.error_code).toBeNull();
      expect(created.expires_at?.getTime()).toBe(later(at, days * DAY_MS).getTime());
    }
    for (const days of [0, 2, 14, 31, -1]) {
      const created = await createLink(at, owner.userId, lookId, { days });
      expect({ days, error: created.error_code, key: created.result_key }).toEqual({
        days,
        error: "invalid_expiry",
        key: null,
      });
    }
    expect(await linksOfLook(lookId)).toHaveLength(4);
  });

  it("D26: 「공유 링크 만들기」 스위치가 꺼지면 switch_off 이고 링크를 만들지 않는다", async () => {
    const at = new Date("2031-01-04T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    await setSwitch("create_share_link", false);
    try {
      const created = await createLink(at, owner.userId, lookId);
      expect({ error: created.error_code, key: created.result_key }).toEqual({
        error: "switch_off",
        key: null,
      });
    } finally {
      await setSwitch("create_share_link", true);
    }
    expect(await linksOfLook(lookId)).toHaveLength(0);
  });

  it("D25: 남의 룩 ID 로는 not_found 이고 원본 키를 주지 않으며, 원본 키는 주인의 룩 결과 키다", async () => {
    const at = new Date("2031-01-05T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const other = await login(at);
    const stolen = await createLink(at, other.userId, lookId);
    expect({ error: stolen.error_code, key: stolen.result_key }).toEqual({
      error: "not_found",
      key: null,
    });
    expect(await linksOfLook(lookId)).toHaveLength(0);

    const mine = await createLink(at, owner.userId, lookId);
    const [result] = await admin.query<{ r2_key: string }>(
      "SELECT r2_key FROM generation_results WHERE id = $1",
      [resultId],
    );
    expect(mine.result_key).toBe(result?.r2_key);
  });

  it("사본 쓰기에 실패한 링크는 지울 수 있고, 같은 요청 ID 로 다시 만들면 새 링크다", async () => {
    const at = new Date("2031-01-07T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const requestId = randomUUID();
    const first = await createLink(at, owner.userId, lookId, { requestId });
    const discard = (userId: string, linkId: string | null) =>
      api.query<{ outcome: string }>("SELECT nuno_discard_share_link($1, $2) AS outcome", [
        userId,
        linkId,
      ]);
    const other = await login(at);
    expect((await discard(other.userId, first.link_id))[0]?.outcome).toBe("not_found");
    expect((await discard(owner.userId, first.link_id))[0]?.outcome).toBe("discarded");
    expect(await linksOfLook(lookId)).toHaveLength(0);

    const again = await createLink(at, owner.userId, lookId, { requestId });
    expect(again.reused).toBe(false);
    expect(again.result_key).not.toBeNull();
    expect(again.link_id).not.toBe(first.link_id);

    // 열린 적이 있거나 닫힌 링크는 지우지 않는다.
    expect(await view(again.token as string, at, { count: true })).toHaveLength(1);
    expect((await discard(owner.userId, again.link_id))[0]?.outcome).toBe("not_found");
    const closed = await createLink(at, owner.userId, lookId);
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [
      owner.userId,
      closed.link_id,
      at,
    ]);
    expect((await discard(owner.userId, closed.link_id))[0]?.outcome).toBe("not_found");
    expect(await linksOfLook(lookId)).toHaveLength(2);
  });

  it("신고가 결과를 숨기는 중에 만든 링크는 신고가 끝난 뒤 not_found 다", async () => {
    const at = new Date("2031-01-08T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    await openResultToOthers(admin, owner.userId, resultId, at);
    const reporter = await login(at);
    let pending: Promise<Created> | undefined;
    await admin.transaction(async (tx) => {
      const [report] = await tx.query<{ outcome: string }>(
        "SELECT outcome FROM nuno_submit_report($1, $2, 'sexual', NULL, $3)",
        [reporter.userId, resultId, at],
      );
      expect(report?.outcome).toBe("hidden");
      pending = createLink(at, owner.userId, lookId);
      await waitForLockWait(pending, "nuno_create_share_link");
    });
    const created = await (pending as Promise<Created>);
    expect(created.error_code).toBe("not_found");
    expect(await linksOfLook(lookId)).toHaveLength(0);
  });

  it("링크를 만드는 중에 들어온 바로 숨기는 신고는 끝난 뒤 새 링크도 report 로 닫는다", async () => {
    const at = new Date("2031-01-09T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    await openResultToOthers(admin, owner.userId, resultId, at);
    const reporter = await login(at);
    const linkId = randomUUID();
    const token = newToken();
    let pending: Promise<{ outcome: string }[]> | undefined;
    await admin.transaction(async (tx) => {
      const [created] = await tx.query<Created>(
        "SELECT * FROM nuno_create_share_link($1, $2, $3, $4, $5, 7, $6, $7)",
        [
          owner.userId,
          lookId,
          linkId,
          token,
          randomUUID(),
          `u/${owner.userId}/share/${linkId}.jpg`,
          at,
        ],
      );
      expect(created?.error_code).toBeNull();
      pending = api.query<{ outcome: string }>(
        "SELECT outcome FROM nuno_submit_report($1, $2, 'sexual', NULL, $3)",
        [reporter.userId, resultId, at],
      );
      await waitForLockWait(pending, "nuno_submit_report");
    });
    expect((await (pending as Promise<{ outcome: string }[]>))[0]?.outcome).toBe("hidden");
    expect(await linkRow(token)).toMatchObject({ revoke_reason: "report" });
    expect(await view(token, at)).toHaveLength(0);
  });

  it("신고로 숨긴 결과가 있는 계정은 다른 룩으로도 링크를 만들지 못한다(report_blocked)", async () => {
    const at = new Date("2031-01-06T01:00:00Z");
    const first = await savedLook(at);
    const second = await savedLook(at, first.owner);
    await openResultToOthers(admin, first.owner.userId, first.resultId, at);
    const reporter = await login(at);
    const [report] = await api.query<{ outcome: string }>(
      "SELECT outcome FROM nuno_submit_report($1, $2, 'sexual', NULL, $3)",
      [reporter.userId, first.resultId, at],
    );
    expect(report?.outcome).toBe("hidden");

    expect((await createLink(at, first.owner.userId, second.lookId)).error_code).toBe(
      "report_blocked",
    );
    expect(await linksOfLook(second.lookId)).toHaveLength(0);
  });

  it("nuno_api 는 share_links 표를 직접 읽거나 쓰지 못한다", async () => {
    for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE"]) {
      const [row] = await api.query<{ ok: boolean }>(
        "SELECT has_table_privilege('share_links', $1) AS ok",
        [privilege],
      );
      expect({ privilege, ok: row?.ok }).toEqual({ privilege, ok: false });
    }
    await expect(api.query("SELECT count(*) FROM share_links")).rejects.toSatisfy(
      (error) => pgError(error) === "42501",
    );
  });
});

describe("받는 화면 열기 판정과 다섯 닫힘", () => {
  it("D7: 공유 중지한 링크는 다음 열기부터 행이 없고, 다시 중지하면 already_closed, 남의 링크는 not_found 다", async () => {
    const at = new Date("2031-02-01T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const created = await createLink(at, owner.userId, lookId);
    const token = created.token as string;
    expect(await view(token, at)).toHaveLength(1);

    const other = await login(at);
    const revoke = (userId: string) =>
      api.query<{ outcome: string }>("SELECT nuno_revoke_share_link($1, $2, $3) AS outcome", [
        userId,
        created.link_id,
        at,
      ]);
    expect((await revoke(other.userId))[0]?.outcome).toBe("not_found");
    expect(await view(token, at)).toHaveLength(1);
    expect((await revoke(owner.userId))[0]?.outcome).toBe("revoked");
    expect(await view(token, at)).toHaveLength(0);
    expect((await revoke(owner.userId))[0]?.outcome).toBe("already_closed");
    expect(await linkRow(token)).toMatchObject({ revoke_reason: "owner" });
  });

  it("D7: 바로 숨기는 사유(sexual)로 신고하면 그 결과의 열린 링크가 모두 report 로 닫힌다", async () => {
    const at = new Date("2031-02-02T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const first = await createdToken(at, owner.userId, lookId, 1);
    const second = await createdToken(at, owner.userId, lookId, 30);
    await openResultToOthers(admin, owner.userId, resultId, at);
    const reporter = await login(at);
    const [report] = await api.query<{ outcome: string }>(
      "SELECT outcome FROM nuno_submit_report($1, $2, 'sexual', NULL, $3)",
      [reporter.userId, resultId, at],
    );
    expect(report?.outcome).toBe("hidden");
    for (const token of [first, second]) {
      expect(await view(token, at)).toHaveLength(0);
      expect(await linkRow(token)).toMatchObject({ revoke_reason: "report" });
    }
  });

  it("D7: 숨기지 않는 사유(other) 신고는 링크를 그대로 둔다", async () => {
    const at = new Date("2031-02-03T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    await openResultToOthers(admin, owner.userId, resultId, at);
    const reporter = await login(at);
    const [report] = await api.query<{ outcome: string }>(
      "SELECT outcome FROM nuno_submit_report($1, $2, 'other', NULL, $3)",
      [reporter.userId, resultId, at],
    );
    expect(report?.outcome).toBe("created");
    expect(await view(token, at)).toHaveLength(1);
    expect(await linkRow(token)).toMatchObject({ revoked_at: null });
  });

  it("D7: 주인 계정을 정지하면 중지 시각 없이 닫히고, 정지를 풀면 다시 열린다", async () => {
    const at = new Date("2031-02-04T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [owner.userId]);
    expect(await view(token, at)).toHaveLength(0);
    expect(await linkRow(token)).toMatchObject({ revoked_at: null });
    await admin.query("UPDATE users SET status = 'active' WHERE id = $1", [owner.userId]);
    expect(await view(token, at)).toHaveLength(1);
  });

  it("D7: 예약 단계가 사본을 지운 링크는 정지를 풀어도 닫힌 채다", async () => {
    const at = new Date("2031-02-08T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [owner.userId]);
    await admin.query("UPDATE share_links SET copy_deleted_at = $1 WHERE token = $2", [at, token]);
    await admin.query("UPDATE users SET status = 'active' WHERE id = $1", [owner.userId]);
    expect(await view(token, at)).toHaveLength(0);
  });

  it("D7: 계정 삭제를 신청하면 링크가 deletion 으로 닫히고, 기한 안에 로그인해 취소해도 닫힌 채다", async () => {
    const at = new Date("2031-02-05T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId, 30);
    const [requested] = await api.query<{ error_code: string | null }>(
      "SELECT error_code FROM nuno_request_account_deletion($1, $2)",
      [owner.userId, at],
    );
    expect(requested?.error_code).toBeNull();
    expect(await view(token, at)).toHaveLength(0);
    expect(await linkRow(token)).toMatchObject({ revoke_reason: "deletion" });

    const back = later(at, DAY_MS);
    const again = await appAt(back)("/v1/dev/login", null, { subject: owner.subject });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { deletionCancelled: boolean }).deletionCancelled).toBe(true);
    const [result] = await admin.query<{ hidden_at: Date | null }>(
      "SELECT hidden_at FROM generation_results WHERE id = $1",
      [resultId],
    );
    expect(result?.hidden_at).toBeNull();
    expect(await view(token, back)).toHaveLength(0);
  });

  it("D7: 만료 1초 전에는 열리고, 만료 시각과 그 1초 뒤에는 닫힌다", async () => {
    const at = new Date("2031-02-06T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId, 1);
    const expiresAt = later(at, DAY_MS);
    expect(await view(token, later(expiresAt, -1000))).toHaveLength(1);
    expect(await view(token, expiresAt)).toHaveLength(0);
    expect(await view(token, later(expiresAt, 1000))).toHaveLength(0);
  });

  it("만료 없는 링크는 만든 지 30일, 3년이 지나도 열리고, 「공유 중지」 하면 닫힌다", async () => {
    const at = new Date("2031-02-06T02:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const created = await createLink(at, owner.userId, lookId, { days: null });
    if (!created.token || !created.link_id) throw new Error("토큰이 없다");
    expect(await view(created.token, later(at, 30 * DAY_MS + 1000))).toHaveLength(1);
    expect(await view(created.token, later(at, 3 * 365 * DAY_MS))).toHaveLength(1);
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [
      owner.userId,
      created.link_id,
      later(at, 31 * DAY_MS),
    ]);
    expect(await view(created.token, later(at, 31 * DAY_MS))).toHaveLength(0);
  });

  it("만료 없는 링크도 주인이 계정 삭제를 신청하면 닫힌다", async () => {
    const at = new Date("2031-02-06T03:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId, null);
    expect(await view(token, later(at, 40 * DAY_MS))).toHaveLength(1);
    await api.query("SELECT error_code FROM nuno_request_account_deletion($1, $2)", [
      owner.userId,
      later(at, 40 * DAY_MS),
    ]);
    expect(await view(token, later(at, 40 * DAY_MS))).toHaveLength(0);
    expect((await linkRow(token))?.revoke_reason).toBe("deletion");
  });

  it("「공유 링크 보기」 스위치가 꺼지면 열린 링크도 행이 없다", async () => {
    const at = new Date("2031-02-07T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    await setSwitch("view_share_link", false);
    try {
      expect(await view(token, at)).toHaveLength(0);
    } finally {
      await setSwitch("view_share_link", true);
    }
    expect(await view(token, at)).toHaveLength(1);
  });
});

describe("받는 화면 응답과 조회 수", () => {
  it("D8: 토큰 끝 글자를 바꾸거나 다른 계정 토큰 앞부분을 붙이면 남의 룩이 열리지 않는다", async () => {
    const at = new Date("2031-03-01T01:00:00Z");
    const a = await savedLook(at);
    const b = await savedLook(at);
    const tokenA = await createdToken(at, a.owner.userId, a.lookId);
    const tokenB = await createdToken(at, b.owner.userId, b.lookId);
    const last = tokenA.at(-1) === "A" ? "B" : "A";
    const tampered = [
      tokenA.slice(0, -1) + last,
      tokenB.slice(0, 16) + tokenA.slice(16, -1) + last,
      tokenA.slice(0, 31),
      `${tokenA}A`,
      tokenA.toLowerCase() === tokenA ? tokenA.toUpperCase() : tokenA.toLowerCase(),
    ];
    for (const token of tampered) {
      expect({ token, rows: (await view(token, at)).length }).toEqual({ token, rows: 0 });
    }
    expect(await view(tokenA, at)).toHaveLength(1);
  });

  it("D8: 받는 화면 응답에는 입은 옷의 이름과 분류만 있고 누끼 키, 주인, 결과, 룩 ID 가 없다", async () => {
    const at = new Date("2031-03-02T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    const [row] = await view(token, at);
    expect(row?.worn_items).toEqual([
      { name: "검정 니트", category: "top" },
      { name: "청바지", category: "bottom" },
    ]);
    const text = JSON.stringify({ ...row, copy_r2_key: undefined });
    for (const banned of ["nukki", "cutout", "garments/", owner.userId, resultId, lookId]) {
      expect({ banned, found: text.includes(banned) }).toEqual({ banned, found: false });
    }
    expect(Object.keys(row ?? {}).sort()).toEqual(
      ["copy_r2_key", "created_at", "expires_at", "worn_items"].sort(),
    );
  });

  it("D3: 세는 열기 한 번에 조회 수가 1 오르고, 세지 않는 열기(그림, 봇) 뒤에도 1이다", async () => {
    const at = new Date("2031-03-03T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    expect((await linkRow(token))?.open_count).toBe(0);
    expect(await view(token, at, { count: true })).toHaveLength(1);
    expect((await linkRow(token))?.open_count).toBe(1);
    expect(await view(token, at, { count: false })).toHaveLength(1);
    expect(await view(token, at, { count: false })).toHaveLength(1);
    expect((await linkRow(token))?.open_count).toBe(1);

    const [card] = await api.query<{ open_count: number; token: string }>(
      "SELECT open_count, token FROM nuno_list_share_links($1)",
      [owner.userId],
    );
    expect(card).toEqual({ open_count: 1, token });
  });

  it("D7: 닫힌 링크는 세는 열기를 해도 조회 수가 오르지 않는다", async () => {
    const at = new Date("2031-03-04T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const created = await createLink(at, owner.userId, lookId);
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [
      owner.userId,
      created.link_id,
      at,
    ]);
    expect(await view(created.token as string, at, { count: true })).toHaveLength(0);
    expect((await linkRow(created.token as string))?.open_count).toBe(0);
  });

  it("「내 공유 링크」 목록은 최근 것이 위이고 닫힌 링크도 까닭과 함께 준다", async () => {
    const at = new Date("2031-03-05T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const older = await createLink(at, owner.userId, lookId, { days: 1 });
    const newer = await createLink(later(at, 1000), owner.userId, lookId, { days: 30 });
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [owner.userId, older.link_id, at]);
    const rows = await api.query<{ link_id: string; revoke_reason: string | null }>(
      "SELECT link_id, revoke_reason FROM nuno_list_share_links($1)",
      [owner.userId],
    );
    expect(rows).toEqual([
      { link_id: newer.link_id, revoke_reason: null },
      { link_id: older.link_id, revoke_reason: "owner" },
    ]);
    const other = await login(at);
    expect(await api.query("SELECT * FROM nuno_list_share_links($1)", [other.userId])).toEqual([]);
  });
});

describe("링크로 신고와 차단", () => {
  it("D9: 앱에서 같은 룩을 다른 링크로 다시 신고하면 already_reported 다", async () => {
    const at = new Date("2031-04-01T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const first = await createdToken(at, owner.userId, lookId);
    const second = await createdToken(at, owner.userId, lookId);
    const reporter = await login(at);
    const report = (token: string) =>
      api.query<{ outcome: string }>(
        "SELECT outcome FROM nuno_report_share_link($1, $2, 'other', NULL, $3)",
        [reporter.userId, token, at],
      );
    expect((await report(first))[0]?.outcome).toBe("created");
    expect((await report(second))[0]?.outcome).toBe("already_reported");
    expect((await report(newToken()))[0]?.outcome).toBe("not_found");
    expect(await view(first, at)).toHaveLength(1);
  });

  it("공유 중지, 만료로 닫힌 토큰과 주인을 차단한 사람의 신고는 앱과 웹 모두 not_found 다", async () => {
    const at = new Date("2031-04-05T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const revoked = await createLink(at, owner.userId, lookId);
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [
      owner.userId,
      revoked.link_id,
      at,
    ]);
    const expiring = await createdToken(at, owner.userId, lookId, 1);
    const afterExpiry = later(at, DAY_MS);
    const reporter = await login(at);
    const report = (userId: string | null, token: string, when: Date) =>
      api.query<{ report_id: string | null; outcome: string }>(
        "SELECT * FROM nuno_report_share_link($1, $2, 'sexual', NULL, $3)",
        [userId, token, when],
      );
    for (const userId of [reporter.userId, null]) {
      expect((await report(userId, revoked.token as string, at))[0]?.outcome).toBe("not_found");
      expect((await report(userId, expiring, afterExpiry))[0]?.outcome).toBe("not_found");
    }

    const open = await createdToken(at, owner.userId, lookId);
    await api.query("SELECT nuno_block($1, $2, $3)", [reporter.userId, open, at]);
    expect((await report(reporter.userId, open, at))[0]?.outcome).toBe("not_found");
    expect(
      await admin.query("SELECT id FROM reports WHERE target_result_id = $1", [resultId]),
    ).toEqual([]);
    expect(await view(open, at)).toHaveLength(1);
  });

  it("웹 신고는 신고자 없이 source web 으로 남고, 사유와 관계없이 숨기지 않으며, 처리 전 같은 결과는 한 줄이다", async () => {
    const at = new Date("2031-04-02T01:00:00Z");
    const { owner, lookId, resultId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    const webReport = () =>
      api.query<{ report_id: string; outcome: string }>(
        "SELECT * FROM nuno_report_share_link(NULL, $1, 'sexual', NULL, $2)",
        [token, at],
      );
    const results = await Promise.all([webReport(), webReport(), webReport()]);
    expect(results.map((rows) => rows[0]?.outcome).sort()).toEqual([
      "created",
      "duplicate",
      "duplicate",
    ]);
    expect(new Set(results.map((rows) => rows[0]?.report_id)).size).toBe(1);
    const rows = await admin.query<{ reporter_id: string | null; source: string }>(
      "SELECT reporter_id, source FROM reports WHERE target_result_id = $1",
      [resultId],
    );
    expect(rows).toEqual([{ reporter_id: null, source: "web" }]);
    expect(await view(token, at)).toHaveLength(1);

    // 처리한 뒤의 웹 신고는 새 줄이다.
    await admin.query("UPDATE reports SET handled_at = $1 WHERE target_result_id = $2", [
      at,
      resultId,
    ]);
    expect((await webReport())[0]?.outcome).toBe("created");
  });

  it("앱 신고 줄은 source 가 app 이고, 웹 출처에 신고자를 넣으면 CHECK 가 막는다", async () => {
    const at = new Date("2031-04-03T01:00:00Z");
    const { owner, resultId } = await savedLook(at);
    await openResultToOthers(admin, owner.userId, resultId, at);
    const reporter = await login(at);
    await api.query("SELECT * FROM nuno_submit_report($1, $2, 'other', NULL, $3)", [
      reporter.userId,
      resultId,
      at,
    ]);
    const [row] = await admin.query<{ source: string }>(
      "SELECT source FROM reports WHERE reporter_id = $1",
      [reporter.userId],
    );
    expect(row?.source).toBe("app");
    await expect(
      admin.query(
        `INSERT INTO reports (reporter_id, target_kind, target_result_id, reason, created_at, source)
         VALUES ($1, 'generation_result', $2, 'other', $3, 'web')`,
        [reporter.userId, resultId, at],
      ),
    ).rejects.toSatisfy((error) => pgError(error) === "23514");
  });

  it("차단하면 그 보는 사람에게만 주인의 링크가 닫히고, 자기 링크는 self, 응답에 상대 ID 가 없다", async () => {
    const at = new Date("2031-04-04T01:00:00Z");
    const { owner, lookId } = await savedLook(at);
    const token = await createdToken(at, owner.userId, lookId);
    const viewer = await login(at);
    const stranger = await login(at);
    const block = (userId: string, target: string) =>
      api.query<{ outcome: string }>("SELECT nuno_block($1, $2, $3) AS outcome", [
        userId,
        target,
        at,
      ]);

    expect((await block(owner.userId, token))[0]).toEqual({ outcome: "self" });
    expect((await block(viewer.userId, newToken()))[0]).toEqual({ outcome: "not_found" });
    expect(await view(token, at, { viewer: viewer.userId })).toHaveLength(1);
    expect((await block(viewer.userId, token))[0]).toEqual({ outcome: "blocked" });
    expect((await block(viewer.userId, token))[0]).toEqual({ outcome: "blocked" });

    expect(await view(token, at, { viewer: viewer.userId })).toHaveLength(0);
    expect(await view(token, at, { viewer: stranger.userId })).toHaveLength(1);
    expect(await view(token, at)).toHaveLength(1);
    const blocked = await api.query<{ blocked_id: string }>(
      "SELECT blocked_id FROM nuno_list_blocks($1)",
      [viewer.userId],
    );
    expect(blocked).toEqual([{ blocked_id: owner.userId }]);
  });
});

describe("판 24 의 만료 지우기", () => {
  it("판 24 를 적용하면 열려 있던 링크는 만료 시각이 지워지고, 이미 만료되거나 중지한 링크는 그대로다", async () => {
    const name = `nuno_share_expiry_${randomUUID().replaceAll("-", "")}`;
    const before = await mkdtemp(join(tmpdir(), "nuno-migrations-"));
    for (const file of await readdir(MIGRATIONS_DIR)) {
      if (/^\d{4}_/.test(file) && Number(file.slice(0, 4)) <= 23) {
        await copyFile(join(MIGRATIONS_DIR, file), join(before, file));
      }
    }
    await admin.query(`CREATE DATABASE ${name}`);
    const url = new URL(adminUrl ?? "");
    url.pathname = `/${name}`;
    const fresh = openPostgres(url.toString());
    try {
      // 역할은 클러스터 것이라 있다. 스키마 권한만 setup.sql 처럼 이 DB 에 준다.
      await fresh.query("GRANT CREATE, USAGE ON SCHEMA public TO nuno_owner");
      await fresh.query("GRANT USAGE ON SCHEMA public TO nuno_api, nuno_ops");
      expect((await migrate(fresh, before)).to).toBe(23);
      // 판 적용은 DB 의 지금 시각으로 만료를 가른다. 그래서 이 시험만 지금 시각 기준으로 행을 넣는다.
      const [user] = await fresh.query<{ id: string }>(
        "INSERT INTO users (created_at) VALUES (now() - interval '10 days') RETURNING id",
      );
      const userId = user?.id ?? "";
      const links: Record<string, string> = {};
      for (const [kind, expires, revoked] of [
        ["open", "now() + interval '5 days'", "NULL"],
        ["expired", "now() - interval '1 day'", "NULL"],
        ["revoked", "now() + interval '5 days'", "now() - interval '1 day'"],
      ] as const) {
        const [job] = await fresh.query<{ id: string }>(
          `INSERT INTO generation_jobs
             (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status, created_at, finished_at)
           VALUES ($1, $2, 'x', '{}', 'trial', 'succeeded', now() - interval '9 days', now() - interval '9 days')
           RETURNING id`,
          [userId, `db-test-${randomUUID()}`],
        );
        const resultId = randomUUID();
        await fresh.query(
          `INSERT INTO generation_results (id, job_id, user_id, r2_key, storage_state, created_at)
           VALUES ($1, $2, $3, $4, 'kept', now() - interval '9 days')`,
          [resultId, job?.id, userId, `u/${userId}/looks/${resultId}.jpg`],
        );
        const [look] = await fresh.query<{ id: string }>(
          "INSERT INTO looks (user_id, result_id, saved_at) VALUES ($1, $2, now() - interval '9 days') RETURNING id",
          [userId, resultId],
        );
        const linkId = randomUUID();
        await fresh.query(
          `INSERT INTO share_links
             (id, token, user_id, look_id, result_id, client_request_id, created_at, expires_at,
              revoked_at, revoke_reason, copy_r2_key)
           VALUES ($1, $2, $3, $4, $5, $6, now() - interval '2 days', ${expires},
              ${revoked}, ${revoked === "NULL" ? "NULL" : "'owner'"}, $7)`,
          [
            linkId,
            newToken(),
            userId,
            look?.id,
            resultId,
            randomUUID(),
            `u/${userId}/share/${linkId}.jpg`,
          ],
        );
        links[kind] = linkId;
      }

      expect((await migrate(fresh)).to).toBeGreaterThanOrEqual(24);
      const rows = await fresh.query<{ id: string; cleared: boolean }>(
        "SELECT id, expires_at IS NULL AS cleared FROM share_links",
      );
      const cleared = Object.fromEntries(rows.map((row) => [row.id, row.cleared]));
      expect({
        open: cleared[links.open ?? ""],
        expired: cleared[links.expired ?? ""],
        revoked: cleared[links.revoked ?? ""],
      }).toEqual({ open: true, expired: false, revoked: false });
    } finally {
      await fresh.close();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await rm(before, { recursive: true, force: true });
    }
  });
});
