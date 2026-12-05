import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "../generation/worker.ts";
import { openResultToOthers } from "./open-result-fixture.ts";
import { escalateOverdueReports } from "./worker.ts";

// 신고, 결과 숨김, 신고 밀림, 운영 명령 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 행 수 확인과 스위치 되돌리기는 관리자로 한다.
// 신고 밀림 단계는 모든 사용자의 신고를 훑으므로 2028년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
// worker 는 가장 오래된 접수 작업부터 선점한다. 선점 전에 같은 시각으로 대기 만료를 불러 앞선 작업을 끝낸다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-report-${randomUUID()}`;
const SECRET = "db-test";
let resultDir = "";
let store: LocalResultStore;

const pgError = (error: unknown) => (error as { code?: string }).code;

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

async function switchOn(key: string): Promise<boolean> {
  const [row] = await admin.query<{ enabled: boolean }>(
    "SELECT enabled FROM feature_switches WHERE key = $1",
    [key],
  );
  return row?.enabled ?? false;
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-report-"));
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
  await setSwitch("create_share_link", false);
  await setSwitch("lookbook_visibility", false);
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

/** 그 시각의 앱. 운영자 알림은 보낸 것을 기억하는 짝이다 */
function appAt(at: Date) {
  const alerts = createMemoryOperatorAlert();
  const app = createApp(api, {
    devRoutes: true,
    now: () => at,
    results: store,
    files: { secret: SECRET, read: (key) => store.read(key) },
    alerts,
  });
  const call = (path: string, token: string | null, body?: unknown) =>
    app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { call, alerts };
}

type Call = ReturnType<typeof appAt>["call"];

async function login(call: Call): Promise<{ token: string; userId: string }> {
  const response = await call("/v1/dev/login", null, { subject: `db-test-${randomUUID()}` });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userId: string };
}

/**
 * 그 시각에 새 계정으로 완성 룩 하나를 만든다. 결과 ID 는 작업 조회 응답에서 읽는다.
 * 남이 신고할 수 있게 주인 프로필을 열고 결과를 공개 룩북에 넣어 둔다.
 */
async function makeResult(at: Date) {
  const { call } = appAt(at);
  const owner = await login(call);
  expect(
    (
      await call("/v1/consents", owner.token, {
        kind: CONSENT_KIND,
        textVersion: CONSENT_TEXT_VERSION,
      })
    ).status,
  ).toBe(201);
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
  const view = await call(`/v1/generation-jobs/${jobId}`, owner.token);
  expect(view.status).toBe(200);
  const { resultId } = (await view.json()) as { resultId: string | null };
  if (!resultId) throw new Error("작업 조회에 결과 ID 가 없다");
  await openResultToOthers(admin, owner.userId, resultId, at);
  return { owner, jobId, resultId };
}

const reportRows = async (reporter: string, resultId: string) =>
  admin.query<{ reason: string; seen_url: string | null }>(
    "SELECT reason, seen_url FROM reports WHERE reporter_id = $1 AND target_result_id = $2",
    [reporter, resultId],
  );

const hiddenReason = async (resultId: string) =>
  (
    await admin.query<{ hidden_reason: string | null }>(
      "SELECT hidden_reason FROM generation_results WHERE id = $1",
      [resultId],
    )
  )[0]?.hidden_reason;

/** 다섯 요청을 한꺼번에 보내고 상태와 오류 코드를 모은다 */
async function fireFive(call: Call, token: string, bodies: object[]) {
  const responses = await Promise.all(
    bodies.map(async (body) => await call("/v1/reports", token, body)),
  );
  return Promise.all(
    responses.map(async (response) => ({
      status: response.status,
      error: response.status === 201 ? null : ((await response.json()) as { error: string }).error,
    })),
  );
}

const sortedStatuses = (results: { status: number }[]) =>
  results.map((result) => result.status).sort();

describe("신고 받기", () => {
  it("D5: 다른 계정의 결과에 서로 다른 신고 다섯 건을 동시에 보내면 201 하나와 409 already_reported 넷, reports 1행이다", async () => {
    const at = new Date("2028-03-01T01:00:00Z");
    const { resultId } = await makeResult(at);
    const { call, alerts } = appAt(at);
    const reporter = await login(call);

    const reasons = ["other", "impersonation", "personal_info", "identity_theft", "other"];
    const results = await fireFive(
      call,
      reporter.token,
      reasons.map((reason) => ({ targetKind: "generation_result", targetId: resultId, reason })),
    );
    expect(sortedStatuses(results)).toEqual([201, 409, 409, 409, 409]);
    expect(results.filter((result) => result.status === 409).map((result) => result.error)).toEqual(
      ["already_reported", "already_reported", "already_reported", "already_reported"],
    );
    expect(await reportRows(reporter.userId, resultId)).toHaveLength(1);
    expect(await hiddenReason(resultId)).toBeNull();
    expect(alerts.sent).toEqual([]);
  });

  it("D5: 같은 child_safety 신고 다섯 건도 1행이고, 결과를 숨기고 운영자 알림은 한 번 간다", async () => {
    const at = new Date("2028-03-02T01:00:00Z");
    const { resultId } = await makeResult(at);
    const { call, alerts } = appAt(at);
    const reporter = await login(call);
    const body = { targetKind: "generation_result", targetId: resultId, reason: "child_safety" };

    const results = await fireFive(call, reporter.token, [body, body, body, body, body]);
    expect(sortedStatuses(results)).toEqual([201, 409, 409, 409, 409]);
    expect(await reportRows(reporter.userId, resultId)).toEqual([
      { reason: "child_safety", seen_url: null },
    ]);
    expect(await hiddenReason(resultId)).toBe("report");
    expect(alerts.sent).toHaveLength(1);
    expect(alerts.sent[0]?.kind).toBe("report_hidden");

    // 숨긴 결과는 남에게 더는 공개 룩이 아니라 다른 사람의 신고는 없는 결과와 같은 404 다.
    // 같은 사람의 신고는 이미 신고함이다.
    const other = await login(call);
    expect((await call("/v1/reports", other.token, { ...body, reason: "other" })).status).toBe(404);
    const again = await call("/v1/reports", reporter.token, { ...body, reason: "other" });
    expect(again.status).toBe(409);
  });

  it("D5: 같은 other 신고 다섯 건도 1행이고 결과는 그대로 보인다. 신고된 사람의 응답에 신고한 사람 ID 가 없다", async () => {
    const at = new Date("2028-03-03T01:00:00Z");
    const { owner, jobId, resultId } = await makeResult(at);
    const { call, alerts } = appAt(at);
    const reporter = await login(call);
    const body = { targetKind: "generation_result", targetId: resultId, reason: "other" };

    const results = await fireFive(call, reporter.token, [body, body, body, body, body]);
    expect(sortedStatuses(results)).toEqual([201, 409, 409, 409, 409]);
    expect(await reportRows(reporter.userId, resultId)).toHaveLength(1);
    expect(alerts.sent).toEqual([]);

    const view = await call(`/v1/generation-jobs/${jobId}`, owner.token);
    expect(view.status).toBe(200);
    expect(await view.text()).not.toContain(reporter.userId);
    expect(
      (await call(`/v1/generation-jobs/${jobId}/keep`, owner.token, { wornItems: [] })).status,
    ).toBe(200);
    const looks = await call("/v1/looks", owner.token);
    expect(looks.status).toBe(200);
    const looksText = await looks.text();
    expect(looksText).toContain(resultId);
    expect(looksText).not.toContain(reporter.userId);
  });

  it("「앱 밖에서 봤어요」 는 본 곳의 주소를 함께 받고, 다른 사유의 주소와 틀린 본문은 400, 없는 결과는 404, 로그인하지 않으면 401 이다", async () => {
    const at = new Date("2028-03-04T01:00:00Z");
    const { resultId } = await makeResult(at);
    const { call } = appAt(at);
    const reporter = await login(call);
    const base = { targetKind: "generation_result", targetId: resultId };

    for (const body of [
      { ...base, reason: "other", seenUrl: "https://example.com/a" },
      { ...base, reason: "unknown" },
      { ...base, targetKind: "share_link", reason: "other" },
      { ...base, reason: "seen_outside", seenUrl: "a".repeat(2001) },
    ]) {
      expect({ body, status: (await call("/v1/reports", reporter.token, body)).status }).toEqual({
        body,
        status: 400,
      });
    }
    expect(
      (
        await call("/v1/reports", reporter.token, {
          ...base,
          targetId: randomUUID(),
          reason: "other",
        })
      ).status,
    ).toBe(404);
    expect(
      (await call("/v1/reports", reporter.token, { ...base, targetId: "abc", reason: "other" }))
        .status,
    ).toBe(404);
    expect((await call("/v1/reports", null, { ...base, reason: "other" })).status).toBe(401);

    const sent = await call("/v1/reports", reporter.token, {
      ...base,
      reason: "seen_outside",
      seenUrl: "https://example.com/seen",
    });
    expect(sent.status).toBe(201);
    expect(await reportRows(reporter.userId, resultId)).toEqual([
      { reason: "seen_outside", seen_url: "https://example.com/seen" },
    ]);
  });

  it("바로 숨긴 결과는 작업 조회, 룩북, 룩 목록에서 빠지고 저장과 복사가 404 다", async () => {
    const at = new Date("2028-03-05T01:00:00Z");
    const { owner, jobId, resultId } = await makeResult(at);
    const { call } = appAt(at);
    const kept = await call(`/v1/generation-jobs/${jobId}/keep`, owner.token, { wornItems: [] });
    expect(kept.status).toBe(200);
    const { lookId } = (await kept.json()) as { lookId: string };
    const book = await call("/v1/lookbooks", owner.token, { title: "신고 시험" });
    expect(book.status).toBe(201);
    const { id: bookId } = (await book.json()) as { id: string };
    expect(
      (await call(`/v1/looks/${lookId}/copy`, owner.token, { lookbookId: bookId })).status,
    ).toBe(201);

    const reporter = await login(call);
    const sent = await call("/v1/reports", reporter.token, {
      targetKind: "generation_result",
      targetId: resultId,
      reason: "sexual",
    });
    expect(sent.status).toBe(201);

    expect((await call(`/v1/generation-jobs/${jobId}`, owner.token)).status).toBe(404);
    const looks = (await (await call("/v1/looks", owner.token)).json()) as { looks: unknown[] };
    expect(looks.looks).toEqual([]);
    const shelf = (await (await call("/v1/lookbooks", owner.token)).json()) as {
      allCount: number;
      books: { id: string; lookCount: number; covers: string[] }[];
    };
    expect(shelf.allCount).toBe(0);
    expect(shelf.books.find((row) => row.id === bookId)).toEqual(
      expect.objectContaining({ lookCount: 0, covers: [] }),
    );
    expect(
      (await call(`/v1/looks/${lookId}/copy`, owner.token, { lookbookId: bookId })).status,
    ).toBe(404);
    expect(
      (await call(`/v1/generation-jobs/${jobId}/keep`, owner.token, { wornItems: [] })).status,
    ).toBe(404);
  });

  it("nuno_api 는 신고와 운영 기록 표를 직접 읽거나 쓰지 못한다", async () => {
    for (const sql of [
      "SELECT * FROM reports",
      "SELECT * FROM moderation_events",
      "UPDATE reports SET handled_at = now()",
      "SELECT hidden_reason FROM generation_results",
    ]) {
      const error = await api.query(sql).catch((caught: unknown) => caught);
      expect({ sql, code: pgError(error) }).toEqual({ sql, code: "42501" });
    }
  });
});

describe("신고 밀림", () => {
  it("D7: 접수 24시간 뒤 운영자 알림이 한 번 가고 「공유 링크 만들기」 가 꺼진다. 23시간 59분에는 그대로다", async () => {
    const t0 = new Date("2028-06-01T01:00:00Z");
    await setSwitch("create_share_link", true);
    expect(await switchOn("create_share_link")).toBe(true);
    // 앞선 시험이 남긴 미처리 신고는 이 시각 기준으로 먼저 알려 둔다. 이 시험의 알림 수에 섞이지 않게 한다.
    await escalateOverdueReports({ db: api, now: () => t0, alerts: createMemoryOperatorAlert() });
    await setSwitch("create_share_link", true);

    const { resultId } = await makeResult(t0);
    const { call } = appAt(t0);
    const reporter = await login(call);
    const sent = await call("/v1/reports", reporter.token, {
      targetKind: "generation_result",
      targetId: resultId,
      reason: "impersonation",
    });
    expect(sent.status).toBe(201);
    const [report] = await admin.query<{ id: string }>(
      "SELECT id FROM reports WHERE reporter_id = $1",
      [reporter.userId],
    );
    if (!report) throw new Error("신고 행이 없다");

    const alerts = createMemoryOperatorAlert();
    const at = (ms: number) => () => new Date(t0.getTime() + ms);
    const DAY = 24 * 60 * 60 * 1000;

    expect(await escalateOverdueReports({ db: api, now: at(DAY - 60_000), alerts })).toBe(0);
    expect(alerts.sent).toEqual([]);
    expect(await switchOn("create_share_link")).toBe(true);

    expect(await escalateOverdueReports({ db: api, now: at(DAY), alerts })).toBe(1);
    expect(alerts.sent).toEqual([
      {
        kind: "report_overdue",
        ref: report.id,
        message: "24시간 넘게 처리하지 않은 신고가 있어 「공유 링크 만들기」 를 껐어요",
      },
    ]);
    expect(await switchOn("create_share_link")).toBe(false);
    const events = await admin.query<{ actor: string; enabled: boolean }>(
      "SELECT actor, enabled FROM moderation_events WHERE report_id = $1",
      [report.id],
    );
    expect(events).toEqual([{ actor: "worker:report_escalation", enabled: false }]);

    expect(await escalateOverdueReports({ db: api, now: at(DAY + 60_000), alerts })).toBe(0);
    expect(alerts.sent).toHaveLength(1);
  });

  it("처리한 신고는 24시간이 지나도 알리지 않는다", async () => {
    const t0 = new Date("2028-07-01T01:00:00Z");
    await escalateOverdueReports({ db: api, now: () => t0, alerts: createMemoryOperatorAlert() });
    const { resultId } = await makeResult(t0);
    const { call } = appAt(t0);
    const reporter = await login(call);
    expect(
      (
        await call("/v1/reports", reporter.token, {
          targetKind: "generation_result",
          targetId: resultId,
          reason: "other",
        })
      ).status,
    ).toBe(201);
    await admin.query("UPDATE reports SET handled_at = $2 WHERE reporter_id = $1", [
      reporter.userId,
      new Date(t0.getTime() + 60_000),
    ]);
    const alerts = createMemoryOperatorAlert();
    const later = () => new Date(t0.getTime() + 48 * 60 * 60 * 1000);
    expect(await escalateOverdueReports({ db: api, now: later, alerts })).toBe(0);
    expect(alerts.sent).toEqual([]);
  });
});

describe("운영 명령", () => {
  it("D7: nuno_api 로 nuno_ops_set_switch 를 부르면 42501 이다", async () => {
    const error = await api
      .query("SELECT nuno_ops_set_switch('generate_look', true, '권한 시험')")
      .catch((caught: unknown) => caught);
    expect(pgError(error)).toBe("42501");
  });

  it("운영 명령으로 스위치를 바꾸면 운영 기록에 관리 계정 이름과 까닭이 남는다", async () => {
    const script = new URL("../composition/ops.ts", import.meta.url).pathname;
    const reason = `운영 명령 시험 ${randomUUID()}`;
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [script, ...args], {
        encoding: "utf8",
        env: { ...process.env, DATABASE_ADMIN_URL: adminUrl },
      });

    const on = run("switch", "view_share_link", "on", "--reason", reason);
    expect({ status: on.status, stderr: on.stderr }).toEqual({ status: 0, stderr: "" });
    expect(await switchOn("view_share_link")).toBe(true);
    const rows = await admin.query<{ actor: string; session: string }>(
      `SELECT e.actor, session_user AS session FROM moderation_events e
       WHERE e.switch_key = 'view_share_link' AND e.reason = $1`,
      [reason],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.actor).toBe("postgres");
    expect(rows[0]?.actor).toBe(rows[0]?.session);

    const off = run("switch", "view_share_link", "off", "--reason", reason);
    expect(off.status).toBe(0);
    expect(await switchOn("view_share_link")).toBe(false);

    expect(run("switch", "no_such_switch", "on", "--reason", "없는 키").status).toBe(1);
    expect(run("switch", "view_share_link", "on").status).toBe(2);
    expect(run("switch", "view_share_link", "maybe", "--reason", "틀린 값").status).toBe(2);
    expect(await switchOn("view_share_link")).toBe(false);
  });
});
