import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider, type FakeBehavior } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { openResultToOthers } from "../safety/open-result-fixture.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "./worker.ts";

// 알림 목록 시험. 실제 Postgres 에 붙는다. API 는 nuno_api 로, 행 넣기는 관리자로 한다.
// worker 는 모든 사용자의 가장 오래된 접수 작업부터 선점하므로 2029년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
// 선점 전에 같은 시각으로 대기 만료를 불러 앞선 작업을 끝낸다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-notification-${randomUUID()}`;
const SECRET = "db-test";
const DAY_MS = 24 * 60 * 60 * 1000;
let resultDir = "";
let store: LocalResultStore;

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-notification-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  await seedPresetTwins(store);
  await setSwitch("generate_look", true);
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
    alerts: createMemoryOperatorAlert(),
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

interface Notification {
  id: string;
  jobId: string;
  kind: string;
  amount: number | null;
  finishedAt: string;
  resultGone: boolean;
}

/** 새 계정으로 로그인하고 동의한다. gold 가 있으면 시험용 골드를 넣는다 */
async function signUp(at: Date, gold = 0): Promise<{ token: string; userId: string }> {
  const call = appAt(at);
  const login = await call("/v1/dev/login", null, { subject: `db-test-${randomUUID()}` });
  expect(login.status).toBe(200);
  const user = (await login.json()) as { token: string; userId: string };
  const consent = await call("/v1/consents", user.token, {
    kind: CONSENT_KIND,
    textVersion: CONSENT_TEXT_VERSION,
  });
  expect(consent.status).toBe(201);
  if (gold > 0) expect((await call("/v1/dev/gold", user.token, { amount: gold })).status).toBe(200);
  return user;
}

/** 그 시각에 작업 하나를 접수하고 가짜 공급사로 끝낸다 */
async function finishJob(
  at: Date,
  token: string,
  behavior: FakeBehavior,
  payWith: "trial" | "gold",
): Promise<string> {
  const call = appAt(at);
  const submitted = await call("/v1/generation-jobs", token, {
    requestId: `req-${randomUUID()}`,
    manifest: { twin: { preset: "harin", version: 1 }, items: [randomUUID()] },
    consentVersion: CONSENT_TEXT_VERSION,
    payWith,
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
        provider: createFakeProvider(behavior, 0.04),
        model: "m",
        failCheckOnce: false,
      }),
  };
  await expireQueuedJobs(deps);
  const ran = await runNextJob(deps);
  expect(ran?.jobId).toBe(jobId);
  expect(ran?.outcome).toBe(behavior === "succeed" ? "succeeded" : "failed");
  return jobId;
}

async function listAt(at: Date, token: string): Promise<Notification[]> {
  const response = await appAt(at)("/v1/notifications", token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { notifications: Notification[] }).notifications;
}

describe("알림 목록", () => {
  it("D11: 골드를 돌려받은 실패 뒤 성공하면 「완성 룩」 이 먼저, 골드 4 를 돌려받은 실패가 다음이다", async () => {
    const t0 = new Date("2029-02-01T01:00:00Z");
    const t1 = new Date("2029-02-01T01:10:00Z");
    const user = await signUp(t0, 20);
    const failed = await finishJob(t0, user.token, "refuse", "gold");
    const done = await finishJob(t1, user.token, "succeed", "gold");

    expect(await listAt(new Date("2029-02-01T02:00:00Z"), user.token)).toEqual([
      {
        id: done,
        jobId: done,
        kind: "look_ready",
        amount: null,
        finishedAt: t1.toISOString(),
        resultGone: false,
      },
      {
        id: failed,
        jobId: failed,
        kind: "refund_gold",
        amount: 4,
        finishedAt: t0.toISOString(),
        resultGone: false,
      },
    ]);
  });

  it("무료 장으로 만든 작업이 실패하면 무료 장을 돌려받은 알림이고 금액이 없다", async () => {
    const at = new Date("2029-02-02T01:00:00Z");
    const user = await signUp(at);
    const failed = await finishJob(at, user.token, "refuse", "trial");

    const [only, ...rest] = await listAt(at, user.token);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ jobId: failed, kind: "refund_trial", amount: null });
  });

  it("다른 계정의 작업은 보이지 않고, 토큰이 없으면 401 이다", async () => {
    const at = new Date("2029-02-03T01:00:00Z");
    const owner = await signUp(at, 4);
    await finishJob(at, owner.token, "succeed", "gold");
    const other = await signUp(at);

    expect(await listAt(at, other.token)).toEqual([]);
    expect((await appAt(at)("/v1/notifications", null)).status).toBe(401);
  });

  it("신고로 숨긴 결과의 알림은 빠지고, 결과 파일을 지운 성공은 resultGone 으로 남는다", async () => {
    const at = new Date("2029-02-04T01:00:00Z");
    const user = await signUp(at, 8);
    const hidden = await finishJob(at, user.token, "succeed", "gold");
    const discarded = await finishJob(at, user.token, "succeed", "gold");
    const call = appAt(at);

    const view = await call(`/v1/generation-jobs/${hidden}`, user.token);
    const { resultId } = (await view.json()) as { resultId: string };
    // 남의 신고는 열린 공개 룩에만 받으므로 결과를 공개 룩북에 넣어 둔다.
    await openResultToOthers(admin, user.userId, resultId, at);
    const reporter = await signUp(at);
    const report = await call("/v1/reports", reporter.token, {
      targetKind: "generation_result",
      targetId: resultId,
      reason: "child_safety",
    });
    expect(report.status).toBe(201);
    // 결과 파일이 지워진 상태는 30일 정리가 만드는 것과 같게 관리자 SQL 로 적는다.
    await admin.query(
      "UPDATE generation_results SET storage_state = 'deleted', deleted_at = $2 WHERE job_id = $1",
      [discarded, at],
    );

    const list = await listAt(at, user.token);
    expect(list.map((row) => [row.jobId, row.kind, row.resultGone])).toEqual([
      [discarded, "look_ready", true],
    ]);
  });

  it("끝난 지 30일이 되기 직전까지 보이고 30일이 되면 빠진다", async () => {
    const at = new Date("2029-02-05T01:00:00Z");
    const user = await signUp(at, 4);
    const jobId = await finishJob(at, user.token, "succeed", "gold");

    const justBefore = new Date(at.getTime() + 30 * DAY_MS - 1);
    expect((await listAt(justBefore, user.token)).map((row) => row.jobId)).toEqual([jobId]);
    expect(await listAt(new Date(at.getTime() + 30 * DAY_MS), user.token)).toEqual([]);
  });

  it("끝난 작업이 51개면 최근 50개만 끝난 시각 최근 순으로 준다", async () => {
    const at = new Date("2029-03-01T01:00:00Z");
    const user = await signUp(at);
    const ids: string[] = [];
    for (let index = 0; index < 51; index += 1) {
      const finished = new Date(at.getTime() + index * 60_000);
      const [row] = await admin.query<{ id: string }>(
        `INSERT INTO generation_jobs
           (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status,
            created_at, finished_at)
         VALUES ($1, $2, 'h', '{}', 'gold', 'succeeded', $3, $3)
         RETURNING id`,
        [user.userId, `req-limit-${randomUUID()}`, finished],
      );
      if (!row) throw new Error("작업 행을 넣지 못했다");
      ids.push(row.id);
    }

    const list = await listAt(new Date(at.getTime() + DAY_MS), user.token);
    expect(list).toHaveLength(50);
    expect(list.map((row) => row.jobId)).toEqual(ids.slice(1).reverse());
  });
});
