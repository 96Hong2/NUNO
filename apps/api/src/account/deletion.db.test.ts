import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import {
  expireQueuedJobs,
  LEASE_SECONDS,
  QUEUE_WAIT_SECONDS,
  runNextJob,
  type WorkerDeps,
} from "../generation/worker.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "./consent.ts";

// 계정 삭제 신청, 취소, 원장 연결 끊기 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 행 수 확인과 연결 끊기 함수 호출은 관리자로 한다.
// 확정 단계는 모든 삭제 대기 사용자를 훑으므로 2025년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
// worker 는 가장 오래된 접수 작업부터 선점한다. 선점 전에 같은 시각으로 대기 만료를 불러 앞선 작업을 끝낸다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-deletion-${randomUUID()}`;
const SECRET = "db-test";
const DAY_MS = 24 * 60 * 60 * 1000;
let resultDir = "";
let store: LocalResultStore;

const pgError = (error: unknown) => (error as { code?: string }).code;
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-deletion-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  await admin.query("UPDATE feature_switches SET enabled = true WHERE key = 'generate_look'");
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await admin.query("UPDATE feature_switches SET enabled = false WHERE key = 'generate_look'");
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

interface SignedIn {
  token: string;
  userId: string;
  created: boolean;
  deletionCancelled: boolean;
}

const login = (at: Date, subject: string) => appAt(at)("/v1/dev/login", null, { subject });

async function loginOk(at: Date, subject: string): Promise<SignedIn> {
  const response = await login(at, subject);
  expect(response.status).toBe(200);
  return (await response.json()) as SignedIn;
}

/** 동의하고 시험용 골드를 받은 새 계정 */
async function readyUser(at: Date, gold = 20) {
  const subject = `db-test-${randomUUID()}`;
  const user = await loginOk(at, subject);
  const call = appAt(at);
  const consent = await call("/v1/consents", user.token, {
    kind: CONSENT_KIND,
    textVersion: CONSENT_TEXT_VERSION,
  });
  expect(consent.status).toBe(201);
  if (gold > 0) expect((await call("/v1/dev/gold", user.token, { amount: gold })).status).toBe(200);
  return { ...user, subject };
}

async function submitGoldJob(at: Date, token: string): Promise<string> {
  const response = await appAt(at)("/v1/generation-jobs", token, {
    requestId: `req-${randomUUID()}`,
    manifest: { twin: { preset: "harin", version: 1 }, items: [randomUUID()] },
    consentVersion: CONSENT_TEXT_VERSION,
    payWith: "gold",
  });
  expect(response.status).toBe(202);
  return ((await response.json()) as { jobId: string }).jobId;
}

const requestDeletion = (at: Date, token: string) =>
  appAt(at)("/v1/account/deletion-request", token, {});

function workerDeps(at: Date): WorkerDeps {
  return {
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
}

/** 그 시각에 가장 오래된 접수 작업 하나를 선점만 한다. 앞선 해의 남은 접수 작업은 먼저 대기 만료로 끝낸다 */
async function claimOnly(at: Date, expectedJob: string): Promise<string> {
  await expireQueuedJobs(workerDeps(at));
  const lease = randomUUID();
  const [row] = await api.query<{ job_id: string }>(
    "SELECT job_id FROM nuno_claim_job($1, $2, $3, $4)",
    [lease, LEASE_SECONDS, at, QUEUE_WAIT_SECONDS],
  );
  expect(row?.job_id).toBe(expectedJob);
  return lease;
}

/** 그 시각에 결과까지 끝낸 완성 룩 하나. 결과 ID 는 작업 조회 응답에서 읽는다 */
async function makeResult(at: Date, token: string) {
  const jobId = await submitGoldJob(at, token);
  await expireQueuedJobs(workerDeps(at));
  expect(await runNextJob(workerDeps(at))).toEqual({ jobId, outcome: "succeeded" });
  const view = await appAt(at)(`/v1/generation-jobs/${jobId}`, token);
  expect(view.status).toBe(200);
  const { resultId } = (await view.json()) as { resultId: string };
  return { jobId, resultId };
}

async function jobRow(jobId: string) {
  const [row] = await admin.query<{ status: string; failure_code: string | null; hold: string }>(
    `SELECT j.status, j.failure_code, h.status AS hold
     FROM generation_jobs j JOIN gold_holds h ON h.ref_kind = 'generation_job' AND h.ref_id = j.id
     WHERE j.id = $1`,
    [jobId],
  );
  return row;
}

async function balance(userId: string, kind: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n
     FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
     WHERE a.user_id = $1 AND a.kind = $2`,
    [userId, kind],
  );
  return row?.n ?? -1;
}

async function userRow(userId: string) {
  const [row] = await admin.query<{
    status: string;
    deletion_requested_at: Date | null;
    deletion_due_at: Date | null;
  }>("SELECT status, deletion_requested_at, deletion_due_at FROM users WHERE id = $1", [userId]);
  return row;
}

const count = async (sql: string, params: unknown[]) =>
  (await admin.query<{ n: number }>(sql, params))[0]?.n ?? -1;

const hiddenReason = async (resultId: string) =>
  (
    await admin.query<{ hidden_reason: string | null }>(
      "SELECT hidden_reason FROM generation_results WHERE id = $1",
      [resultId],
    )
  )[0]?.hidden_reason;

describe("계정 삭제 신청", () => {
  it("D9: 대기 작업이 있는 계정이 신청하면 작업이 account_deletion 실패로 바뀌고 묶인 골드가 원래 계정으로 풀린다. 기기와 세션도 없다", async () => {
    const at = new Date("2025-02-01T01:00:00Z");
    const user = await readyUser(at);
    const call = appAt(at);
    expect(
      (
        await call("/v1/devices", user.token, {
          pushToken: `push-${randomUUID()}`,
          platform: "ios",
        })
      ).status,
    ).toBe(201);
    const jobId = await submitGoldJob(at, user.token);
    expect(await jobRow(jobId)).toEqual({ status: "queued", failure_code: null, hold: "held" });
    expect(await balance(user.userId, "free_gold")).toBe(16);

    const requestAt = later(at, 60_000);
    const response = await requestDeletion(requestAt, user.token);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      deletionDueAt: later(requestAt, 7 * DAY_MS).toISOString(),
      releasedJobs: 1,
    });

    expect(await jobRow(jobId)).toEqual({
      status: "failed",
      failure_code: "account_deletion",
      hold: "released",
    });
    expect(await balance(user.userId, "free_gold")).toBe(20);
    expect(await balance(user.userId, "hold")).toBe(0);
    expect(
      await count("SELECT count(*)::int AS n FROM devices WHERE user_id = $1", [user.userId]),
    ).toBe(0);
    expect(
      await count(
        "SELECT count(*)::int AS n FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NULL",
        [user.userId],
      ),
    ).toBe(0);
    expect(await userRow(user.userId)).toEqual({
      status: "deletion_pending",
      deletion_requested_at: requestAt,
      deletion_due_at: later(requestAt, 7 * DAY_MS),
    });
    // 세션을 철회했으므로 같은 토큰의 다음 요청은 401 이다. 다시 신청할 수도 없다.
    expect((await appAt(requestAt)("/v1/me", user.token)).status).toBe(401);
    expect((await requestDeletion(requestAt, user.token)).status).toBe(401);
  });

  it("D9: 선점만 한 작업은 다음 시도 직전에 account_deletion 으로 풀리고, 공급사를 이미 부른 시도는 끝까지 간다", async () => {
    const at = new Date("2025-02-02T01:00:00Z");
    const user = await readyUser(at);
    const called = await submitGoldJob(at, user.token);
    const claimedOnly = await submitGoldJob(later(at, 1000), user.token);

    const calledLease = await claimOnly(later(at, 2000), called);
    const [attempt] = await api.query<{ id: string | null }>(
      "SELECT nuno_start_attempt($1, $2, 'fake', 'm', $3) AS id",
      [called, calledLease, later(at, 2000)],
    );
    expect(attempt?.id).toBeTruthy();
    const claimedLease = await claimOnly(later(at, 3000), claimedOnly);
    expect(await balance(user.userId, "free_gold")).toBe(12);

    const requestAt = later(at, 4000);
    const response = await requestDeletion(requestAt, user.token);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { releasedJobs: number }).releasedJobs).toBe(0);

    const [refused] = await api.query<{ id: string | null }>(
      "SELECT nuno_start_attempt($1, $2, 'fake', 'm', $3) AS id",
      [claimedOnly, claimedLease, later(at, 5000)],
    );
    expect(refused?.id).toBeNull();
    expect(await jobRow(claimedOnly)).toEqual({
      status: "failed",
      failure_code: "account_deletion",
      hold: "released",
    });
    expect(await balance(user.userId, "free_gold")).toBe(16);

    // 공급사를 부른 작업은 신청 뒤에도 생성 중이고, 시도를 마치고 결과를 적을 수 있다.
    expect(await jobRow(called)).toEqual({
      status: "generating",
      failure_code: null,
      hold: "held",
    });
    const [finished] = await api.query<{ ok: boolean }>(
      "SELECT nuno_finish_attempt($1, $2, $3, 'rejected', 'not_billed', NULL, 10, 'refused', $4) AS ok",
      [called, calledLease, attempt?.id, later(at, 6000)],
    );
    expect(finished?.ok).toBe(true);
    const [failed] = await api.query<{ failed: boolean }>(
      "SELECT failed FROM nuno_job_fail($1, $2, 'provider_refused', $3)",
      [called, calledLease, later(at, 6000)],
    );
    expect(failed?.failed).toBe(true);
    expect(await balance(user.userId, "free_gold")).toBe(20);
  });
});

describe("다시 로그인하면 삭제 취소", () => {
  it("D23: 신청 6일 뒤 다시 로그인하면 active 로 돌아가고 deletionCancelled 다. 신청 때 숨긴 결과만 다시 보이고 신고로 숨긴 결과는 그대로다", async () => {
    const at = new Date("2025-03-01T01:00:00Z");
    const user = await readyUser(at);
    const kept = await makeResult(at, user.token);
    const reported = await makeResult(later(at, 60_000), user.token);
    const reporter = await readyUser(at, 0);
    const report = await appAt(later(at, 120_000))("/v1/reports", reporter.token, {
      targetKind: "generation_result",
      targetId: reported.resultId,
      reason: "child_safety",
    });
    expect(report.status).toBe(201);
    expect(await hiddenReason(reported.resultId)).toBe("report");

    const requestAt = later(at, 180_000);
    expect((await requestDeletion(requestAt, user.token)).status).toBe(200);
    expect(await hiddenReason(kept.resultId)).toBe("deletion_pending");
    expect(await hiddenReason(reported.resultId)).toBe("report");

    const sixDays = later(requestAt, 6 * DAY_MS);
    const again = await loginOk(sixDays, user.subject);
    expect(again).toMatchObject({ userId: user.userId, created: false, deletionCancelled: true });
    expect(await userRow(user.userId)).toEqual({
      status: "active",
      deletion_requested_at: null,
      deletion_due_at: null,
    });
    expect(await hiddenReason(kept.resultId)).toBeNull();
    expect(await hiddenReason(reported.resultId)).toBe("report");
    expect((await appAt(sixDays)(`/v1/generation-jobs/${kept.jobId}`, again.token)).status).toBe(
      200,
    );
    expect(
      (await appAt(sixDays)(`/v1/generation-jobs/${reported.jobId}`, again.token)).status,
    ).toBe(404);

    // 취소한 뒤의 로그인은 평소와 같다.
    const third = await loginOk(later(sixDays, 60_000), user.subject);
    expect(third).toMatchObject({ userId: user.userId, created: false, deletionCancelled: false });
  });

  it("D23: 기한 1초 전 로그인은 삭제를 취소하고, 기한이 된 뒤의 로그인은 409 account_deleted 이고 세션을 만들지 않는다", async () => {
    const at = new Date("2025-03-05T01:00:00Z");
    const before = await readyUser(at, 0);
    const after = await readyUser(at, 0);
    expect((await requestDeletion(at, before.token)).status).toBe(200);
    expect((await requestDeletion(at, after.token)).status).toBe(200);
    const due = later(at, 7 * DAY_MS);

    const justBefore = await loginOk(later(due, -1000), before.subject);
    expect(justBefore.deletionCancelled).toBe(true);
    expect((await userRow(before.userId))?.status).toBe("active");

    const sessionsBefore = await count(
      "SELECT count(*)::int AS n FROM auth_sessions WHERE user_id = $1",
      [after.userId],
    );
    for (const when of [due, later(due, 60_000)]) {
      const refused = await login(when, after.subject);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({ error: "account_deleted" });
    }
    expect(
      await count("SELECT count(*)::int AS n FROM auth_sessions WHERE user_id = $1", [
        after.userId,
      ]),
    ).toBe(sessionsBefore);
    expect((await userRow(after.userId))?.status).toBe("deletion_pending");
  });
});

interface LedgerTotals {
  transactions: number;
  entries: number;
  moved: number;
}

async function ledgerTotals(): Promise<LedgerTotals> {
  const [row] = await admin.query<LedgerTotals>(
    `SELECT (SELECT count(*) FROM gold_transactions)::int AS transactions,
            (SELECT count(*) FROM gold_entries)::int AS entries,
            (SELECT coalesce(sum(abs(amount)), 0) FROM gold_entries)::int AS moved`,
  );
  if (!row) throw new Error("원장 합계를 읽지 못했다");
  return row;
}

/** 그 사용자의 계정별 잔액. 계정 ID 로 묶어 끊은 뒤에도 같은 계정을 다시 찾는다 */
async function accountBalances(userId: string) {
  return admin.query<{ id: string; kind: string; balance: number }>(
    `SELECT a.id, a.kind, coalesce(sum(e.amount), 0)::int AS balance
     FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
     WHERE a.user_id = $1 GROUP BY a.id, a.kind ORDER BY a.kind`,
    [userId],
  );
}

const detach = (userId: string, at: Date) =>
  admin.transaction((tx) => tx.query("SELECT nuno_gold_detach_user($1, $2)", [userId, at]));

describe("원장 연결 끊기", () => {
  it("D17: 연결을 끊어도 원장의 거래 수, 줄 수, 움직인 골드 합이 그대로이고 사용자 ID 가 원장 표에서 사라진다", async () => {
    const at = new Date("2025-04-01T01:00:00Z");
    const users = [await readyUser(at), await readyUser(at)];
    for (const [index, user] of users.entries()) {
      // 완성 룩 한 장(묶고 확정), 옷장 칸 추가, 유상 골드 충전 영수증 하나씩.
      await makeResult(later(at, index * 60_000), user.token);
      const slots = await appAt(at)("/v1/closet-slots", user.token, {
        requestId: `slot-${randomUUID()}`,
      });
      expect(slots.status).toBe(200);
      const [grant] = await api.query<{ result: string; granted: number }>(
        "SELECT result, granted FROM nuno_iap_grant($1, 'app_store', 'production', $2, 'gold_50', 50, $3, $3)",
        [user.userId, `deletion-tx-${randomUUID()}`, at],
      );
      expect(grant).toEqual({ result: "settled", granted: 50 });
    }

    const totals = await ledgerTotals();
    const balances = await Promise.all(users.map((user) => accountBalances(user.userId)));
    expect(balances[0]?.find((row) => row.kind === "paid_gold")?.balance).toBe(50);

    for (const user of users) await detach(user.userId, later(at, DAY_MS));

    expect(await ledgerTotals()).toEqual(totals);
    for (const [index, user] of users.entries()) {
      for (const table of ["gold_accounts", "gold_holds", "gold_transactions", "iap_receipts"]) {
        expect({
          table,
          n: await count(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [
            user.userId,
          ]),
        }).toEqual({ table, n: 0 });
      }
      expect(
        await count(
          "SELECT count(*)::int AS n FROM gold_transactions t WHERE t.idempotency_key LIKE '%' || $1 || '%'",
          [user.userId],
        ),
      ).toBe(0);
      // 같은 계정 ID 의 잔액이 끊기 전과 같고, 끊은 계정에는 끊은 시각이 있다.
      const after = await admin.query<{
        id: string;
        kind: string;
        balance: number;
        detached: boolean;
      }>(
        `SELECT a.id, a.kind, coalesce(sum(e.amount), 0)::int AS balance,
                (a.user_id IS NULL AND a.detached_at IS NOT NULL) AS detached
         FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
         WHERE a.id = ANY ($1) GROUP BY a.id, a.kind ORDER BY a.kind`,
        [balances[index]?.map((row) => row.id) ?? []],
      );
      expect(after).toEqual(balances[index]?.map((row) => ({ ...row, detached: true })));
    }
    // 같은 종류의 끊긴 계정이 둘 생겨도 시스템 계정 찾기는 그대로라, 다른 사용자의 골드 사용이 막히지 않는다.
    const other = await readyUser(later(at, DAY_MS));
    const bought = await appAt(later(at, DAY_MS))("/v1/closet-slots", other.token, {
      requestId: `slot-${randomUUID()}`,
    });
    expect(bought.status).toBe(200);
  });

  it("D17: 원장 거래는 연결 끊기 함수 밖에서 고치거나 지우지 못한다", async () => {
    const at = new Date("2025-04-02T01:00:00Z");
    const user = await readyUser(at);
    const [tx] = await admin.query<{ id: string; idempotency_key: string }>(
      "SELECT id, idempotency_key FROM gold_transactions WHERE user_id = $1 AND kind = 'free_grant'",
      [user.userId],
    );
    if (!tx) throw new Error("시험용 골드 거래가 없다");
    const attempts: [string, string, unknown[]][] = [
      [
        "설정 없이 user_id 비우기",
        "UPDATE gold_transactions SET user_id = NULL WHERE id = $1",
        [tx.id],
      ],
      ["메모 바꾸기", "UPDATE gold_transactions SET memo = 'x' WHERE id = $1", [tx.id]],
      ["지우기", "DELETE FROM gold_transactions WHERE id = $1", [tx.id]],
    ];
    for (const [label, sql, params] of attempts) {
      const error = await admin.query(sql, params).catch((caught: unknown) => caught);
      expect({ label, code: pgError(error) }).toEqual({ label, code: "P0001" });
    }
    // 설정을 걸어도 멱등 키 꼴이 다르거나 다른 열을 함께 바꾸면 막는다.
    const guarded = [
      `UPDATE gold_transactions SET user_id = NULL, idempotency_key = 'free_grant:detached:x' WHERE id = $1`,
      `UPDATE gold_transactions SET user_id = NULL, memo = 'x',
         idempotency_key = split_part(idempotency_key, ':', 1) || ':detached:' || id WHERE id = $1`,
    ];
    for (const sql of guarded) {
      const error = await admin
        .transaction(async (db) => {
          await db.query("SELECT set_config('nuno.detach_user', $1, true)", [user.userId]);
          await db.query(sql, [tx.id]);
        })
        .catch((caught: unknown) => caught);
      expect(pgError(error)).toBe("P0001");
    }
    const [same] = await admin.query<{ user_id: string; idempotency_key: string }>(
      "SELECT user_id, idempotency_key FROM gold_transactions WHERE id = $1",
      [tx.id],
    );
    expect(same).toEqual({ user_id: user.userId, idempotency_key: tx.idempotency_key });

    // nuno_api 는 연결 끊기 함수를 부르지 못한다.
    const denied = await api
      .query("SELECT nuno_gold_detach_user($1, $2)", [user.userId, at])
      .catch((caught: unknown) => caught);
    expect(pgError(denied)).toBe("42501");
  });
});
