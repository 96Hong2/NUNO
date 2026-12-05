import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAppleAuth, type FakeAppleAuth } from "../adapters/fake-apple-auth.ts";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { createR2ResultStore } from "../adapters/r2-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";
import { openResultToOthers } from "../safety/open-result-fixture.ts";
import type { ResultStore } from "../generation/ports.ts";
import {
  expireQueuedJobs,
  LEASE_SECONDS,
  QUEUE_WAIT_SECONDS,
  runNextJob,
  settleBudgets,
  sweepJobs,
  type WorkerDeps,
} from "../generation/worker.ts";
import type { PurchaseRecord, PurchaseSource } from "../purchase/ports.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "./consent.ts";
import { confirmDueDeletions, DELETION_RETRY_MS, type DeletionWorkerDeps } from "./worker.ts";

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
let localStore: ResultStore;
/** 시험이 쓰는 결과 저장소. 기본은 로컬 폴더이고, R2 확정 시험만 잠시 R2 저장소로 바꾼다. */
let store: ResultStore;

const pgError = (error: unknown) => (error as { code?: string }).code;
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-deletion-"));
  localStore = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  store = localStore;
  await seedPresetTwins(store);
  await admin.query("UPDATE feature_switches SET enabled = true WHERE key = 'generate_look'");
  // 남의 결과 신고는 열린 공개 룩에만 받는다. 신고를 넣는 시험이 결과를 공개 룩북에 넣는다.
  await admin.query("UPDATE feature_switches SET enabled = true WHERE key = 'lookbook_visibility'");
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await admin.query("UPDATE feature_switches SET enabled = false WHERE key = 'generate_look'");
  await admin.query("UPDATE feature_switches SET enabled = false WHERE key = 'lookbook_visibility'");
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

/** 확정 예약 작업의 의존. 기본은 철회가 늘 되는 Apple 시험 짝, 실제 결과 저장소, 빈 구매 목록이다 */
function deletionDeps(at: Date, overrides: Partial<DeletionWorkerDeps> = {}): DeletionWorkerDeps {
  return {
    db: api,
    now: () => at,
    store,
    purchases: null,
    apple: createFakeAppleAuth(),
    alerts: createMemoryOperatorAlert(),
    ...overrides,
  };
}

/** 결과 저장소의 세 접두어 아래 그 사용자의 파일 수 */
async function filesUnder(userId: string) {
  const countFiles = async (prefix: string) => {
    try {
      const entries = await readdir(join(resultDir, prefix, userId), {
        recursive: true,
        withFileTypes: true,
      });
      return entries.filter((entry) => entry.isFile()).length;
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return 0;
      throw error;
    }
  };
  return {
    u: await countFiles("u"),
    gen30: await countFiles("gen30"),
    "job-in": await countFiles("job-in"),
  };
}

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
    await openResultToOthers(admin, user.userId, reported.resultId, at);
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

    // 신청 8일 뒤 확정 예약 작업이 돌아도 취소한 계정의 자료는 남는다.
    const eightDays = later(requestAt, 8 * DAY_MS);
    await confirmDueDeletions(deletionDeps(eightDays));
    expect((await userRow(user.userId))?.status).toBe("active");
    expect((await appAt(eightDays)(`/v1/generation-jobs/${kept.jobId}`, third.token)).status).toBe(
      200,
    );
    expect(await filesUnder(user.userId)).toEqual({ u: 0, gen30: 2, "job-in": 0 });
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

/** 1x1 PNG. 올리기 주소의 형식 검사를 통과한다 */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** 옷 사진 하나를 올려 확정한다. 파일은 job-in/<사용자 ID>/ 아래에 생긴다 */
async function uploadPhoto(at: Date, token: string): Promise<string> {
  const issued = await appAt(at)("/v1/uploads", token, {});
  expect(issued.status).toBe(201);
  const { uploadId } = (await issued.json()) as { uploadId: string };
  const app = createApp(api, { now: () => at, results: store });
  const put = await app.request(`/v1/uploads/${uploadId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
    body: PNG,
  });
  expect(put.status).toBe(200);
  return uploadId;
}

/** 관리자로 Apple 자격 한 줄을 넣는다. 암호문은 시험 짝이 기억할 고유 값이다 */
async function addAppleCredential(userId: string, at: Date): Promise<string> {
  const encrypted = `fake-enc:${randomUUID()}`;
  await admin.query(
    "INSERT INTO apple_credentials (user_id, refresh_token_encrypted, created_at) VALUES ($1, $2, $3)",
    [userId, encrypted, at],
  );
  return encrypted;
}

const callsFor = (apple: FakeAppleAuth, encrypted: string) =>
  apple.revoked.filter((value) => value === encrypted).length;

async function userExists(userId: string): Promise<boolean> {
  return (await count("SELECT count(*)::int AS n FROM users WHERE id = $1", [userId])) === 1;
}

async function deletionState(userId: string) {
  const [row] = await admin.query<{
    deletion_started_at: Date | null;
    deletion_next_attempt_at: Date | null;
  }>("SELECT deletion_started_at, deletion_next_attempt_at FROM users WHERE id = $1", [userId]);
  return row;
}

async function credentialState(userId: string) {
  const [row] = await admin.query<{
    revoked_at: Date | null;
    revoke_failures: number;
    next_revoke_at: Date | null;
  }>(
    "SELECT revoked_at, revoke_failures, next_revoke_at FROM apple_credentials WHERE user_id = $1",
    [userId],
  );
  return row;
}

/** 이 파일을 돌기 전부터 있던 권리 처리 기록. 덤프 복원본(test-b)에는 같은 시각의 앞선 기록이 들어 있다 */
let earlierRecords: string[] = [];
beforeAll(async () => {
  const rows = await admin.query<{ id: string }>("SELECT id FROM rights_records");
  earlierRecords = rows.map((row) => row.id);
});

/** 권리 처리 기록에는 사용자 ID 가 없다. 이 파일이 만든 줄 가운데 신청 시각으로 그 계정의 줄을 찾는다 */
async function rightsRecords(requestedAt: Date) {
  return admin.query<{
    id: string;
    completed_at: Date;
    apple_revoke: string;
    five_years: boolean;
  }>(
    `SELECT id, completed_at, apple_revoke, retain_until = completed_at + interval '5 years' AS five_years
     FROM rights_records
     WHERE kind = 'account_deletion' AND requested_at = $1 AND NOT (id = ANY ($2))`,
    [requestedAt, earlierRecords],
  );
}

/** 그 사용자의 파일 지우기만 처음 한 번 실패하는 결과 저장소 */
function failingOnceFor(userId: string): ResultStore {
  let failed = false;
  return {
    ...store,
    removePrefix(prefix) {
      if (!failed && prefix.includes(userId)) {
        failed = true;
        return Promise.reject(new Error("시험 저장소: 파일 지우기 실패"));
      }
      return store.removePrefix(prefix);
    },
  };
}

describe("계정 삭제 확정", () => {
  it("D10, D18: 6일 23시간에는 남고, 7일에 파일 지우기가 한 번 실패해도 다음 바퀴에 행과 세 접두어 파일이 없어진다. 철회는 한 번, 권리 처리 기록은 한 줄이다", async () => {
    const at = new Date("2025-06-01T01:00:00Z");
    const user = await readyUser(at);
    const encrypted = await addAppleCredential(user.userId, at);
    await uploadPhoto(at, user.token);
    const saved = await makeResult(at, user.token);
    const keep = await appAt(at)(`/v1/generation-jobs/${saved.jobId}/keep`, user.token, {
      wornItems: [],
    });
    expect(keep.status).toBe(200);
    await makeResult(later(at, 60_000), user.token);
    expect(await filesUnder(user.userId)).toEqual({ u: 1, gen30: 1, "job-in": 1 });

    const requestAt = later(at, 120_000);
    expect((await requestDeletion(requestAt, user.token)).status).toBe(200);
    const apple = createFakeAppleAuth();
    const failing = failingOnceFor(user.userId);
    const due = later(requestAt, 7 * DAY_MS);

    await confirmDueDeletions(deletionDeps(later(due, -60 * 60 * 1000), { apple, store: failing }));
    expect(await userExists(user.userId)).toBe(true);
    expect(await deletionState(user.userId)).toEqual({
      deletion_started_at: null,
      deletion_next_attempt_at: null,
    });
    expect(callsFor(apple, encrypted)).toBe(0);

    // 첫 바퀴: 철회는 성공해 적고, 파일 지우기가 실패해 다음 시도 시각을 미룬다.
    await confirmDueDeletions(deletionDeps(due, { apple, store: failing }));
    expect(await userExists(user.userId)).toBe(true);
    expect(await deletionState(user.userId)).toEqual({
      deletion_started_at: due,
      deletion_next_attempt_at: later(due, DELETION_RETRY_MS),
    });
    expect(callsFor(apple, encrypted)).toBe(1);
    expect((await credentialState(user.userId))?.revoked_at).toEqual(due);

    // 다음 시도 시각 1초 전에는 고르지 않는다.
    await confirmDueDeletions(
      deletionDeps(later(due, DELETION_RETRY_MS - 1000), { apple, store: failing }),
    );
    expect(await userExists(user.userId)).toBe(true);

    const second = later(due, DELETION_RETRY_MS);
    await confirmDueDeletions(deletionDeps(second, { apple, store: failing }));
    expect(await userExists(user.userId)).toBe(false);
    expect(await filesUnder(user.userId)).toEqual({ u: 0, gen30: 0, "job-in": 0 });
    expect(callsFor(apple, encrypted)).toBe(1);
    expect(await rightsRecords(requestAt)).toEqual([
      expect.objectContaining({ completed_at: second, apple_revoke: "revoked", five_years: true }),
    ]);
    for (const table of ["auth_identities", "auth_sessions", "apple_credentials"]) {
      expect({
        table,
        n: await count(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [user.userId]),
      }).toEqual({ table, n: 0 });
    }
    expect(
      await count("SELECT count(*)::int AS n FROM auth_identities WHERE subject = $1", [
        user.subject,
      ]),
    ).toBe(0);
  });

  it("T13 D2: 결과 저장소가 R2 버킷이어도 7일 뒤 확정이 그 사용자의 u/, gen30/, job-in/ 파일을 모두 지운다", async () => {
    const r2 = createR2ResultStore({
      endpoint: process.env.TEST_S3_ENDPOINT ?? "",
      bucket: process.env.TEST_S3_BUCKET ?? "",
      accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "",
    });
    const filesInR2 = async (userId: string) => ({
      u: (await r2.listKeys(`u/${userId}/`)).length,
      gen30: (await r2.listKeys(`gen30/${userId}/`)).length,
      "job-in": (await r2.listKeys(`job-in/${userId}/`)).length,
    });
    store = r2;
    try {
      await seedPresetTwins(r2);
      const at = new Date("2025-09-01T01:00:00Z");
      const user = await readyUser(at);
      await uploadPhoto(at, user.token);
      const saved = await makeResult(at, user.token);
      const keep = await appAt(at)(`/v1/generation-jobs/${saved.jobId}/keep`, user.token, {
        wornItems: [],
      });
      expect(keep.status).toBe(200);
      await makeResult(later(at, 60_000), user.token);
      expect(await filesInR2(user.userId)).toEqual({ u: 1, gen30: 1, "job-in": 1 });

      const requestAt = later(at, 120_000);
      expect((await requestDeletion(requestAt, user.token)).status).toBe(200);
      const due = later(requestAt, 7 * DAY_MS);
      await confirmDueDeletions(deletionDeps(due));

      expect(await userExists(user.userId)).toBe(false);
      expect(await filesInR2(user.userId)).toEqual({ u: 0, gen30: 0, "job-in": 0 });
      expect((await r2.listKeys("preset/harin/")).length).toBe(1);
    } finally {
      store = localStore;
    }
  });

  it("D16: Apple 토큰 철회가 실패하면 자격 행이 남고 확정을 미룬다. 다음 철회 시각 뒤 예약 작업이 철회를 다시 부른다", async () => {
    const at = new Date("2025-07-01T01:00:00Z");
    const user = await readyUser(at, 0);
    const encrypted = await addAppleCredential(user.userId, at);
    expect((await requestDeletion(at, user.token)).status).toBe(200);
    const apple = createFakeAppleAuth();
    apple.failRevokes = Number.POSITIVE_INFINITY;
    const due = later(at, 7 * DAY_MS);

    await confirmDueDeletions(deletionDeps(due, { apple }));
    expect(callsFor(apple, encrypted)).toBe(1);
    expect(await userExists(user.userId)).toBe(true);
    expect(await credentialState(user.userId)).toEqual({
      revoked_at: null,
      revoke_failures: 1,
      next_revoke_at: later(due, 60_000),
    });
    expect((await deletionState(user.userId))?.deletion_next_attempt_at).toEqual(
      later(due, 60_000),
    );

    // 다음 철회 시각 전에는 다시 부르지 않는다.
    await confirmDueDeletions(deletionDeps(later(due, 30_000), { apple }));
    expect(callsFor(apple, encrypted)).toBe(1);

    await confirmDueDeletions(deletionDeps(later(due, 60_000), { apple }));
    expect(callsFor(apple, encrypted)).toBe(2);
    expect(await credentialState(user.userId)).toEqual({
      revoked_at: null,
      revoke_failures: 2,
      next_revoke_at: later(due, 60_000 + 120_000),
    });
    expect(await userExists(user.userId)).toBe(true);

    apple.failRevokes = 0;
    const third = later(due, 60_000 + 120_000);
    await confirmDueDeletions(deletionDeps(third, { apple }));
    expect(callsFor(apple, encrypted)).toBe(3);
    expect(await userExists(user.userId)).toBe(false);
    expect(await rightsRecords(at)).toEqual([
      expect.objectContaining({ completed_at: third, apple_revoke: "revoked" }),
    ]);
  });

  it("D16: 신청 10일 직전까지는 철회 실패로 미루고, 10일이 지나 실패하면 철회 없이 확정하고 기록 ID 로 운영자에게 알린다", async () => {
    const at = new Date("2025-07-10T01:00:00Z");
    const user = await readyUser(at, 0);
    const encrypted = await addAppleCredential(user.userId, at);
    expect((await requestDeletion(at, user.token)).status).toBe(200);
    const apple = createFakeAppleAuth();
    apple.failRevokes = Number.POSITIVE_INFINITY;
    const alerts = createMemoryOperatorAlert();

    await confirmDueDeletions(deletionDeps(later(at, 7 * DAY_MS), { apple, alerts }));
    const justBefore = later(at, 10 * DAY_MS - 1000);
    await confirmDueDeletions(deletionDeps(justBefore, { apple, alerts }));
    expect(callsFor(apple, encrypted)).toBe(2);
    expect(await userExists(user.userId)).toBe(true);
    expect(alerts.sent).toEqual([]);

    const giveUp = later(justBefore, 120_000);
    await confirmDueDeletions(deletionDeps(giveUp, { apple, alerts }));
    expect(callsFor(apple, encrypted)).toBe(3);
    expect(await userExists(user.userId)).toBe(false);
    const records = await rightsRecords(at);
    expect(records).toEqual([
      expect.objectContaining({ completed_at: giveUp, apple_revoke: "failed" }),
    ]);
    expect(alerts.sent.map(({ kind, ref }) => ({ kind, ref }))).toEqual([
      { kind: "apple_revoke_failed", ref: records[0]?.id },
    ]);
    expect(JSON.stringify(alerts.sent)).not.toContain(user.userId);
  });

  it("끝나지 않은 작업, 예약 상태 예산 시도, held 묶음이 남아 있으면 기한이 지나도 확정을 시작하지 않는다", async () => {
    const at = new Date("2025-08-01T01:00:00Z");
    const user = await readyUser(at);
    const jobId = await submitGoldJob(at, user.token);
    const lease = await claimOnly(at, jobId);
    const [attempt] = await api.query<{ id: string | null }>(
      "SELECT nuno_start_attempt($1, $2, 'fake', 'm', $3) AS id",
      [jobId, lease, at],
    );
    expect(attempt?.id).toBeTruthy();
    expect((await requestDeletion(later(at, 1000), user.token)).status).toBe(200);
    const due = later(at, 1000 + 7 * DAY_MS);

    // 작업이 생성 중이고 골드가 묶여 있다.
    await confirmDueDeletions(deletionDeps(due));
    expect(await userExists(user.userId)).toBe(true);
    expect((await deletionState(user.userId))?.deletion_started_at).toBeNull();

    // worker 가 죽어 선점 기한이 지난 작업을 예약 작업이 풀었다. 시도의 예산 예약은 아직 남았다.
    expect(await sweepJobs({ ...workerDeps(due) })).toBeGreaterThanOrEqual(1);
    expect(await jobRow(jobId)).toEqual({
      status: "failed",
      failure_code: "lease_expired",
      hold: "released",
    });
    await confirmDueDeletions(deletionDeps(due));
    expect(await userExists(user.userId)).toBe(true);
    expect((await deletionState(user.userId))?.deletion_started_at).toBeNull();

    // 예산을 정산해 예약 시도가 없다. 관리자로 끝난 작업의 묶음 한 줄만 held 로 되돌리면 그것만으로 막힌다.
    await settleBudgets(workerDeps(due));
    expect(
      await count(
        "SELECT count(*)::int AS n FROM generation_attempts WHERE job_id = $1 AND budget_status = 'reserved'",
        [jobId],
      ),
    ).toBe(0);
    const setHold = (status: string) =>
      admin.query(
        "UPDATE gold_holds SET status = $1 WHERE ref_kind = 'generation_job' AND ref_id = $2",
        [status, jobId],
      );
    await setHold("held");
    expect(await jobRow(jobId)).toEqual({
      status: "failed",
      failure_code: "lease_expired",
      hold: "held",
    });
    await confirmDueDeletions(deletionDeps(due));
    expect(await userExists(user.userId)).toBe(true);
    expect((await deletionState(user.userId))?.deletion_started_at).toBeNull();

    await setHold("released");
    await confirmDueDeletions(deletionDeps(due));
    expect(await userExists(user.userId)).toBe(false);
    expect(await rightsRecords(later(at, 1000))).toEqual([
      expect.objectContaining({ completed_at: due, apple_revoke: "not_applicable" }),
    ]);
  });

  it("D10: 확정 시작 함수는 고른 사용자에 선점 기한을 적어, 같은 시각에 다시 부르면 그 사용자를 고르지 않는다", async () => {
    const at = new Date("2025-08-10T01:00:00Z");
    const user = await readyUser(at, 0);
    expect((await requestDeletion(at, user.token)).status).toBe(200);
    const due = later(at, 7 * DAY_MS);
    // 기한이 지난 다른 삭제 대기 사용자가 남아 있으면 그쪽이 먼저 골린다. 행이 없을 때까지 부른 뒤 그 가운데서 찾는다.
    const pickAll = async (when: Date) => {
      const picked: string[] = [];
      for (let i = 0; i < 50; i += 1) {
        const [row] = await api.query<{ user_id: string }>(
          "SELECT user_id FROM nuno_deletion_start_next($1, $2)",
          [when, DELETION_RETRY_MS / 1000],
        );
        if (!row) break;
        picked.push(row.user_id);
      }
      return picked;
    };
    expect(await pickAll(due)).toContain(user.userId);
    expect(await deletionState(user.userId)).toEqual({
      deletion_started_at: due,
      deletion_next_attempt_at: later(due, DELETION_RETRY_MS),
    });
    expect(await pickAll(due)).not.toContain(user.userId);
    expect(await pickAll(later(due, DELETION_RETRY_MS - 1000))).not.toContain(user.userId);

    // 선점 기한이 지나면 예약 작업이 다시 골라 확정한다.
    await confirmDueDeletions(deletionDeps(later(due, DELETION_RETRY_MS)));
    expect(await userExists(user.userId)).toBe(false);
  });
});

async function publicTables(): Promise<string[]> {
  const rows = await admin.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'schema_migrations'
     ORDER BY table_name`,
  );
  return rows.map((row) => row.table_name);
}

/** 공개 스키마의 모든 표에서 그 값이 들어간 행 수. 0 이 아닌 표만 준다 */
async function rowsMentioning(value: string): Promise<Record<string, number>> {
  const hits: Record<string, number> = {};
  for (const table of await publicTables()) {
    const n = await count(
      `SELECT count(*)::int AS n FROM ${table} t WHERE to_jsonb(t)::text LIKE '%' || $1 || '%'`,
      [value],
    );
    if (n !== 0) hits[table] = n;
  }
  return hits;
}

describe("확정 뒤 보존한 표", () => {
  it("D17: 골드를 쓴 계정 둘을 연이어 확정해도 원장의 행 수와 움직인 골드 합이 그대로이고, 공개 스키마 모든 표에서 두 사용자 ID 가 0건이다", async () => {
    const at = new Date("2025-09-01T01:00:00Z");
    const x = await readyUser(at);
    const y = await readyUser(at);
    const stays = await readyUser(at, 0);
    await addAppleCredential(x.userId, at);
    const xResult = await makeResult(at, x.token);
    const yResult = await makeResult(later(at, 1000), y.token);
    for (const user of [x, y]) {
      const [grant] = await api.query<{ result: string }>(
        "SELECT result FROM nuno_iap_grant($1, 'app_store', 'production', $2, 'gold_50', 50, $3, $3)",
        [user.userId, `deletion-tx-${randomUUID()}`, at],
      );
      expect(grant?.result).toBe("settled");
    }
    expect(
      (await appAt(at)(`/v1/generation-jobs/${xResult.jobId}/keep`, x.token, { wornItems: [] }))
        .status,
    ).toBe(200);
    expect((await appAt(at)("/v1/lookbooks", x.token, { title: "출근" })).status).toBe(201);
    // 대표 룩 줄은 결과 외래 키의 CASCADE 로 확정 때 함께 지워진다.
    await admin.query(
      "INSERT INTO featured_looks (user_id, result_id, slot) VALUES ($1, $2, 1)",
      [x.userId, xResult.resultId],
    );
    await uploadPhoto(at, x.token);
    expect(
      (
        await appAt(at)("/v1/devices", x.token, {
          pushToken: `push-${randomUUID()}`,
          platform: "ios",
        })
      ).status,
    ).toBe(201);
    const reportOf = async (token: string, resultId: string) => {
      const response = await appAt(at)("/v1/reports", token, {
        targetKind: "generation_result",
        targetId: resultId,
        reason: "other",
      });
      expect(response.status).toBe(201);
    };
    await openResultToOthers(admin, y.userId, yResult.resultId, at);
    await openResultToOthers(admin, x.userId, xResult.resultId, at);
    await reportOf(x.token, yResult.resultId);
    await reportOf(stays.token, xResult.resultId);
    await admin.query(
      `INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3), ($2, $1, $3)`,
      [x.userId, stays.userId, at],
    );
    // 팔로우 두 방향. 차단 트리거가 지운 뒤에 관리자로 넣어 확정이 CASCADE 로 지우는지 본다.
    await admin.query(
      `INSERT INTO follows (follower_id, followee_id, created_at) VALUES ($1, $2, $3), ($2, $1, $3)`,
      [x.userId, stays.userId, at],
    );
    // 소셜 알림 두 방향. 차단 사이라 트리거가 쓰지 않으므로 관리자로 넣는다.
    await admin.query(
      `INSERT INTO social_notifications (recipient_id, actor_id, kind, created_at) VALUES ($1, $2, 'follow', $3), ($2, $1, 'follow', $3)`,
      [x.userId, stays.userId, at],
    );
    await admin.query(
      `INSERT INTO purchase_attempts (user_id, product_id, opened_at) VALUES ($1, 'gold_50', $2)`,
      [x.userId, at],
    );
    await admin.query(
      `INSERT INTO dev_fake_purchases
         (user_id, store_transaction_id, product_id, is_sandbox, purchased_at, visible_at)
       VALUES ($1, $2, 'gold_50', true, $3, $3)`,
      [x.userId, `dev-${randomUUID()}`, at],
    );
    await admin.query("INSERT INTO dev_provider_modes (user_id, mode) VALUES ($1, 'succeed')", [
      x.userId,
    ]);
    // 확정 전에는 위에서 만든 자료마다 X 의 ID 가 보인다. 판 8 뒤의 표(차단, 신고, 결제 시도, 가짜 구매)도 들어 있다.
    expect(Object.keys(await rowsMentioning(x.userId))).toEqual([
      "apple_credentials",
      "auth_identities",
      "auth_sessions",
      "blocks",
      "consents",
      "dev_fake_purchases",
      "dev_provider_modes",
      "devices",
      "featured_looks",
      "follows",
      "generation_jobs",
      "generation_results",
      "gold_accounts",
      "gold_holds",
      "gold_transactions",
      "iap_receipts",
      "lookbooks",
      "looks",
      "purchase_attempts",
      "reports",
      "social_notifications",
      "uploads",
      "users",
    ]);

    const requestAt = later(at, 60_000);
    for (const user of [x, y]) {
      expect((await requestDeletion(requestAt, user.token)).status).toBe(200);
    }
    const accounts = await admin.query<{ id: string; kind: string; balance: number }>(
      `SELECT a.id, a.kind, coalesce(sum(e.amount), 0)::int AS balance
       FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
       WHERE a.user_id = ANY ($1) GROUP BY a.id, a.kind ORDER BY a.id`,
      [[x.userId, y.userId]],
    );
    const before = await ledgerTotals();

    const due = later(requestAt, 7 * DAY_MS);
    await confirmDueDeletions(deletionDeps(due));
    expect(await userExists(x.userId)).toBe(false);
    expect(await userExists(y.userId)).toBe(false);

    expect(await ledgerTotals()).toEqual(before);
    expect(await rowsMentioning(x.userId)).toEqual({});
    expect(await rowsMentioning(y.userId)).toEqual({});
    const after = await admin.query<{ id: string; kind: string; balance: number }>(
      `SELECT a.id, a.kind, coalesce(sum(e.amount), 0)::int AS balance
       FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
       WHERE a.id = ANY ($1) AND a.user_id IS NULL AND a.detached_at = $2
       GROUP BY a.id, a.kind ORDER BY a.id`,
      [accounts.map((row) => row.id), due],
    );
    expect(after).toEqual(accounts);
    expect(after.filter((row) => row.kind === "paid_gold")).toHaveLength(2);
    // 신고 기록은 남고 신고한 사람과 대상 결과만 비었다. 남은 사용자의 자료는 그대로다.
    expect(
      await count(
        "SELECT count(*)::int AS n FROM reports WHERE reporter_id IS NULL AND target_result_id IS NULL",
        [],
      ),
    ).toBeGreaterThanOrEqual(1);
    expect(await userExists(stays.userId)).toBe(true);
    expect(await rightsRecords(requestAt)).toHaveLength(2);
  });

  it("D17: users 를 가리키는 외래 키 가운데 ON DELETE 동작이 없는 것은 확정 함수가 지우거나 끊는 열뿐이다", async () => {
    const rows = await admin.query<{ fk: string; action: string }>(
      `SELECT c.conrelid::regclass::text || '.' || a.attname AS fk, c.confdeltype::text AS action
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND c.confrelid = 'users'::regclass
       ORDER BY 1`,
    );
    const noAction = rows.filter((row) => row.action === "a").map((row) => row.fk);
    // 판 7 까지의 14개는 확정 함수가 지우거나(11개) 연결을 끊는다(골드 셋). 판 9 의 영수증도 연결을 끊는다.
    expect(noAction).toEqual(
      [
        "apple_credentials.user_id",
        "auth_identities.user_id",
        "auth_sessions.user_id",
        "consents.user_id",
        "dev_provider_modes.user_id",
        "devices.user_id",
        "generation_jobs.user_id",
        "generation_results.user_id",
        "gold_accounts.user_id",
        "gold_holds.user_id",
        "gold_transactions.user_id",
        "iap_receipts.user_id",
        "lookbooks.user_id",
        "looks.user_id",
        "uploads.user_id",
      ].sort(),
    );
    expect(rows.filter((row) => row.action !== "a")).toEqual(
      [
        { fk: "blocks.blocked_id", action: "c" },
        { fk: "blocks.blocker_id", action: "c" },
        { fk: "comment_likes.user_id", action: "c" },
        { fk: "dev_fake_purchases.user_id", action: "c" },
        { fk: "dev_provider_choices.user_id", action: "c" },
        { fk: "events.user_id", action: "c" },
        { fk: "follows.followee_id", action: "c" },
        { fk: "follows.follower_id", action: "c" },
        { fk: "hidden_posts.user_id", action: "c" },
        { fk: "market_ownerships.user_id", action: "c" },
        { fk: "post_comments.user_id", action: "c" },
        { fk: "post_likes.user_id", action: "c" },
        { fk: "post_saves.user_id", action: "c" },
        { fk: "posts.user_id", action: "c" },
        { fk: "purchase_attempts.user_id", action: "c" },
        { fk: "reports.reporter_id", action: "n" },
        { fk: "share_links.user_id", action: "c" },
        { fk: "social_notifications.actor_id", action: "c" },
        { fk: "social_notifications.recipient_id", action: "c" },
        { fk: "twin_reference_sets.user_id", action: "c" },
        { fk: "wishlist_items.user_id", action: "c" },
      ].sort((a, b) => a.fk.localeCompare(b.fk)),
    );
  });
});

const AUTH = "Bearer db-test-deletion-webhook";
const purchaseLists = new Map<string, PurchaseRecord[]>();
const purchaseSource: PurchaseSource = {
  purchasesOf: (userId) => Promise.resolve(purchaseLists.get(userId) ?? []),
};
const production = (storeTransactionId: string, purchasedAt: Date): PurchaseRecord => ({
  storeTransactionId,
  productId: "gold_50",
  store: "app_store",
  isSandbox: false,
  purchasedAt,
});

function storeAppAt(
  at: Date,
  apple: FakeAppleAuth | null = null,
  alerts = createMemoryOperatorAlert(),
) {
  return createApp(api, {
    devRoutes: true,
    now: () => at,
    purchases: purchaseSource,
    webhook: { authorization: AUTH },
    apple,
    alerts,
  });
}

const post = (
  app: ReturnType<typeof createApp>,
  path: string,
  token: string | null,
  body: unknown,
) =>
  app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: token.startsWith("Bearer") ? token : `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

describe("확정 뒤의 결제와 로그인", () => {
  it("충전, 삭제 확정, 환불 웹훅 순서면 보존 원장에 user_id 가 빈 환불 거래 한 건이 생기고, 새 계정이 같은 거래 ID 로 대조하면 0골드다", async () => {
    const at = new Date("2025-10-01T01:00:00Z");
    const user = await readyUser(at, 0);
    const first = `deletion-refund-${randomUUID()}`;
    const missed = `deletion-missed-${randomUUID()}`;
    purchaseLists.set(user.userId, [production(first, at)]);
    const charged = await post(storeAppAt(at), "/v1/purchases/reconcile", user.token, {});
    expect(charged.status).toBe(200);
    expect(((await charged.json()) as { granted: number }).granted).toBe(50);
    const preview = await storeAppAt(at).request("/v1/account/deletion-preview", {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(await preview.json()).toEqual({ paidBalance: 50 });

    const requestAt = later(at, 60_000);
    expect((await requestDeletion(requestAt, user.token)).status).toBe(200);
    // 웹훅이 빠진 결제는 확정 직전 최종 대조가 그 계정 원장에 넣는다.
    purchaseLists.set(user.userId, [production(first, at), production(missed, requestAt)]);
    const due = later(requestAt, 7 * DAY_MS);
    await confirmDueDeletions(deletionDeps(due, { purchases: purchaseSource }));
    expect(await userExists(user.userId)).toBe(false);

    const receipts = await admin.query<{
      store_transaction_id: string;
      status: string;
      user_id: string | null;
      paid: number;
    }>(
      `SELECT r.store_transaction_id, r.status, r.user_id,
              (SELECT coalesce(sum(e.amount), 0)::int FROM gold_entries e
               JOIN gold_transactions t ON t.id = e.transaction_id
               JOIN gold_accounts a ON a.id = e.account_id
               WHERE t.receipt_id = r.id AND a.kind = 'paid_gold') AS paid
       FROM iap_receipts r WHERE r.store_transaction_id = ANY ($1) ORDER BY r.store_transaction_id`,
      [[first, missed]],
    );
    expect(receipts).toEqual(
      [
        { store_transaction_id: first, status: "granted", user_id: null, paid: 50 },
        { store_transaction_id: missed, status: "granted", user_id: null, paid: 50 },
      ].sort((a, b) => a.store_transaction_id.localeCompare(b.store_transaction_id)),
    );

    const refundAt = later(due, 60_000);
    const webhook = await post(storeAppAt(refundAt), "/v1/purchases/webhook", AUTH, {
      api_version: "1.0",
      event: {
        id: randomUUID(),
        type: "CANCELLATION",
        app_user_id: user.userId,
        original_app_user_id: user.userId,
        aliases: [user.userId],
        product_id: "gold_50",
        transaction_id: first,
        environment: "PRODUCTION",
        store: "APP_STORE",
        event_timestamp_ms: refundAt.getTime(),
      },
    });
    expect(webhook.status).toBe(200);
    expect(await webhook.json()).toEqual({ handled: true });

    const refunds = await admin.query<{ user_id: string | null; total: number; lines: number }>(
      `SELECT t.user_id, sum(e.amount)::int AS total, count(e.id)::int AS lines
       FROM gold_transactions t JOIN iap_receipts r ON r.id = t.receipt_id
       JOIN gold_entries e ON e.transaction_id = t.id
       WHERE r.store_transaction_id = $1 AND t.kind = 'refund' GROUP BY t.id, t.user_id`,
      [first],
    );
    expect(refunds).toEqual([{ user_id: null, total: 0, lines: 2 }]);
    const [receipt] = await admin.query<{ status: string; user_id: string | null }>(
      "SELECT status, user_id FROM iap_receipts WHERE store_transaction_id = $1",
      [first],
    );
    expect(receipt).toEqual({ status: "refunded", user_id: null });

    // 같은 거래 ID 가 새 계정의 구매 목록에 와도 이미 있는 영수증의 주인이 비어 있어 골드를 넣지 않는다.
    const newcomer = await readyUser(refundAt, 0);
    purchaseLists.set(newcomer.userId, [production(first, at)]);
    const again = await post(storeAppAt(refundAt), "/v1/purchases/reconcile", newcomer.token, {});
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ granted: 0, ownedByOther: true });
    expect(await balance(newcomer.userId, "paid_gold")).toBe(0);
  });

  it("기한이 지난 계정의 Apple 로그인은 409 이고 방금 받은 토큰을 한 번 철회한다. 철회가 실패하면 운영자에게만 알린다", async () => {
    const at = new Date("2025-11-01T01:00:00Z");
    const apple = createFakeAppleAuth();
    const subjects = [`apple-${randomUUID()}`, `apple-${randomUUID()}`];
    const appleLogin = (
      when: Date,
      subject: string,
      code: string,
      alerts = createMemoryOperatorAlert(),
    ) =>
      post(storeAppAt(when, apple, alerts), "/v1/auth/apple", null, {
        identityToken: `fake-apple:${subject}`,
        authorizationCode: code,
        nonce: "nonce",
      });

    const users: SignedIn[] = [];
    for (const subject of subjects) {
      const response = await appleLogin(at, subject, `first-${subject}`);
      expect(response.status).toBe(200);
      const user = (await response.json()) as SignedIn;
      users.push(user);
      expect((await requestDeletion(at, user.token)).status).toBe(200);
    }
    const due = later(at, 7 * DAY_MS);

    const refused = await appleLogin(due, subjects[0] ?? "", "late-0");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "account_deleted" });
    expect(apple.revoked).toEqual(["fake-enc:late-0"]);
    const [stored] = await admin.query<{ refresh_token_encrypted: string }>(
      "SELECT refresh_token_encrypted FROM apple_credentials WHERE user_id = $1",
      [users[0]?.userId],
    );
    expect(stored?.refresh_token_encrypted).toBe(`fake-enc:first-${subjects[0]}`);

    apple.failRevokes = 1;
    const alerts = createMemoryOperatorAlert();
    const failed = await appleLogin(due, subjects[1] ?? "", "late-1", alerts);
    expect(failed.status).toBe(409);
    expect(apple.revoked).toEqual(["fake-enc:late-0", "fake-enc:late-1"]);
    expect(alerts.sent.map((alert) => alert.kind)).toEqual(["apple_revoke_failed"]);
    expect(JSON.stringify(alerts.sent)).not.toContain(users[1]?.userId);

    // 두 계정을 확정하면 처음 저장한 토큰을 철회한다.
    await confirmDueDeletions(deletionDeps(due, { apple }));
    for (const [index, user] of users.entries()) {
      expect(await userExists(user.userId)).toBe(false);
      expect(apple.revoked).toContain(`fake-enc:first-${subjects[index]}`);
    }
  });
});
