import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { confirmDueDeletions } from "../account/worker.ts";
import { createFakeAppleAuth } from "../adapters/fake-apple-auth.ts";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { createMemoryOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "./worker.ts";

// 「결과가 이상해요」 의견 시험. 의견은 결과와 사용자당 한 줄이고, 남의 결과와 지우거나 숨긴 결과는 404 이며,
// 계정 삭제가 확정되면 함께 지워지는지 본다.
// API 는 nuno_api 로 붙고, 행 수 확인과 지운 결과 만들기는 관리자로 한다.
// worker 는 가장 오래된 접수 작업부터 선점하므로 2035년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-feedback-${randomUUID()}`;
const SECRET = "db-test";
const DAY_MS = 24 * 60 * 60 * 1000;
let resultDir = "";
let store: LocalResultStore;
/** 시험마다 겹치지 않는 시각. 2035년 1월 1일 0시부터 한 시간씩 민다 */
let hour = 0;
const nextAt = () => new Date(Date.UTC(2035, 0, 1, hour++));

const pgError = (error: unknown) => (error as { code?: string }).code;

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-feedback-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  await seedPresetTwins(store);
  await setSwitch("generate_look", true);
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await setSwitch("generate_look", false);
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

/** 그 시각에 새 계정으로 완성 룩 하나를 만든다. 결과 ID 는 작업 조회 응답에서 읽는다 */
async function makeResult(at: Date) {
  const call = appAt(at);
  const login = await call("/v1/dev/login", null, { subject: `db-test-${randomUUID()}` });
  expect(login.status).toBe(200);
  const owner = (await login.json()) as { token: string; userId: string };
  const consent = await call("/v1/consents", owner.token, {
    kind: CONSENT_KIND,
    textVersion: CONSENT_TEXT_VERSION,
  });
  expect(consent.status).toBe(201);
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
  return { owner, jobId, resultId };
}

const sendFeedback = (at: Date, token: string, resultId: string, reason: unknown) =>
  appAt(at)(`/v1/results/${resultId}/feedback`, token, { reason });

async function feedbackRows(resultId: string) {
  return admin.query<{ user_id: string; result_id: string; reason: string }>(
    "SELECT user_id, result_id, reason FROM result_feedback WHERE result_id = $1",
    [resultId],
  );
}

describe("「결과가 이상해요」 의견", () => {
  it("보낸 의견은 결과 ID, 사용자, 사유 코드로 한 줄 남고 결과는 숨겨지지 않는다", async () => {
    const at = nextAt();
    const { owner, jobId, resultId } = await makeResult(at);

    const response = await sendFeedback(at, owner.token, resultId, "wrong_garment");
    expect(response.status).toBe(200);
    expect(await feedbackRows(resultId)).toEqual([
      { user_id: owner.userId, result_id: resultId, reason: "wrong_garment" },
    ]);

    const [result] = await admin.query<{ hidden_at: Date | null }>(
      "SELECT hidden_at FROM generation_results WHERE id = $1",
      [resultId],
    );
    expect(result?.hidden_at).toBeNull();
    const view = await appAt(at)(`/v1/generation-jobs/${jobId}`, owner.token);
    expect(view.status).toBe(200);
  });

  it("같은 결과에 다시 보내면 줄이 늘지 않고 사유가 바뀐다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);

    expect((await sendFeedback(at, owner.token, resultId, "body_face")).status).toBe(200);
    expect((await sendFeedback(at, owner.token, resultId, "other")).status).toBe(200);
    expect(await feedbackRows(resultId)).toEqual([
      { user_id: owner.userId, result_id: resultId, reason: "other" },
    ]);
  });

  it("사유 셋 밖의 코드와 빈 본문은 400 이고 줄을 남기지 않는다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);

    expect((await sendFeedback(at, owner.token, resultId, "sexual")).status).toBe(400);
    expect((await sendFeedback(at, owner.token, resultId, undefined)).status).toBe(400);
    expect(await feedbackRows(resultId)).toEqual([]);
  });

  it("남의 결과, 없는 결과, 지운 결과, 숨긴 결과는 404 다", async () => {
    const at = nextAt();
    const mine = await makeResult(at);
    const other = await makeResult(nextAt());

    expect((await sendFeedback(at, mine.owner.token, other.resultId, "other")).status).toBe(404);
    expect((await sendFeedback(at, mine.owner.token, randomUUID(), "other")).status).toBe(404);
    expect((await sendFeedback(at, mine.owner.token, "not-a-uuid", "other")).status).toBe(404);

    await admin.query(
      "UPDATE generation_results SET storage_state = 'deleted', deleted_at = $2 WHERE id = $1",
      [other.resultId, at],
    );
    expect((await sendFeedback(at, other.owner.token, other.resultId, "other")).status).toBe(404);

    // 바로 숨기는 사유로 신고하면 결과가 숨겨진다.
    const reported = await appAt(at)("/v1/reports", mine.owner.token, {
      targetKind: "generation_result",
      targetId: mine.resultId,
      reason: "sexual",
    });
    expect(reported.status).toBe(201);
    expect((await sendFeedback(at, mine.owner.token, mine.resultId, "other")).status).toBe(404);

    expect(await feedbackRows(other.resultId)).toEqual([]);
    expect(await feedbackRows(mine.resultId)).toEqual([]);
  });

  it("계정 삭제를 확정하면 의견 줄도 지워진다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);
    expect((await sendFeedback(at, owner.token, resultId, "body_face")).status).toBe(200);
    expect(await feedbackRows(resultId)).toHaveLength(1);

    const requested = await appAt(at)("/v1/account/deletion-request", owner.token, {});
    expect(requested.status).toBe(200);

    // 확정 단계는 기한이 지난 모든 삭제 대기 사용자를 훑는다. 앞선 시험이 남긴 사용자가 있어도 이 사용자까지 돌린다.
    const due = new Date(at.getTime() + 7 * DAY_MS);
    for (let round = 0; round < 10; round += 1) {
      const [left] = await admin.query("SELECT 1 FROM users WHERE id = $1", [owner.userId]);
      if (!left) break;
      await confirmDueDeletions({
        db: api,
        now: () => due,
        store,
        purchases: null,
        apple: createFakeAppleAuth(),
        alerts: createMemoryOperatorAlert(),
      });
    }
    expect(await admin.query("SELECT 1 FROM users WHERE id = $1", [owner.userId])).toHaveLength(0);
    expect(await feedbackRows(resultId)).toEqual([]);
  });

  it("nuno_api 는 의견 표를 직접 읽지 못하고, nuno_ops 는 읽을 수 있다", async () => {
    const denied = await api.query("SELECT 1 FROM result_feedback LIMIT 1").catch((e: unknown) => e);
    expect(pgError(denied)).toBe("42501");
    const [row] = await admin.query<{ ops: boolean }>(
      "SELECT has_table_privilege('nuno_ops', 'result_feedback', 'SELECT') AS ops",
    );
    expect(row?.ops).toBe(true);
  });
});

describe("「기타」 글", () => {
  const sendNote = (at: Date, token: string, resultId: string, reason: string, note: unknown) =>
    appAt(at)(`/v1/results/${resultId}/feedback`, token, { reason, note });

  async function noteRow(resultId: string) {
    const rows = await admin.query<{ reason: string; note: string | null }>(
      "SELECT reason, note FROM result_feedback WHERE result_id = $1",
      [resultId],
    );
    return rows;
  }

  it("사유 other 와 함께 보낸 글은 앞뒤 공백을 걷어 의견 줄에 남는다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);

    const response = await sendNote(
      at,
      owner.token,
      resultId,
      "other",
      "  가방 색이 달라요\n끈도 없어요 ",
    );
    expect(response.status).toBe(200);
    expect(await noteRow(resultId)).toEqual([
      { reason: "other", note: "가방 색이 달라요\n끈도 없어요" },
    ]);
  });

  it("글은 200자까지 받고 201자는 400 이며 앞 줄을 바꾸지 않는다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);
    const longest = "가".repeat(200);

    expect((await sendNote(at, owner.token, resultId, "other", longest)).status).toBe(200);
    expect((await sendNote(at, owner.token, resultId, "other", "가".repeat(201))).status).toBe(400);
    expect(await noteRow(resultId)).toEqual([{ reason: "other", note: longest }]);
  });

  it("빈 글과 공백뿐인 글은 글 없이 남고, 다른 사유로 다시 보내면 글이 지워진다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);

    expect((await sendNote(at, owner.token, resultId, "other", "   ")).status).toBe(200);
    expect(await noteRow(resultId)).toEqual([{ reason: "other", note: null }]);

    expect((await sendNote(at, owner.token, resultId, "other", "얼굴이 달라요")).status).toBe(200);
    expect((await sendNote(at, owner.token, resultId, "body_face", null)).status).toBe(200);
    expect(await noteRow(resultId)).toEqual([{ reason: "body_face", note: null }]);
  });

  it("other 가 아닌 사유에 글을 붙이거나 글이 글자가 아니면 400 이다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);

    expect((await sendNote(at, owner.token, resultId, "wrong_garment", "옷이 달라요")).status).toBe(
      400,
    );
    expect((await sendNote(at, owner.token, resultId, "other", 42)).status).toBe(400);
    expect(await noteRow(resultId)).toEqual([]);
  });

  it("DB 도 other 가 아닌 줄의 글과 200자를 넘는 글을 막는다", async () => {
    const at = nextAt();
    const { owner, resultId } = await makeResult(at);
    expect((await sendNote(at, owner.token, resultId, "other", "처음 글")).status).toBe(200);

    const wrongReason = await admin
      .query("UPDATE result_feedback SET reason = 'body_face' WHERE result_id = $1", [resultId])
      .catch((e: unknown) => e);
    expect(pgError(wrongReason)).toBe("23514");
    const tooLong = await admin
      .query("UPDATE result_feedback SET note = $2 WHERE result_id = $1", [
        resultId,
        "가".repeat(201),
      ])
      .catch((e: unknown) => e);
    expect(pgError(tooLong)).toBe("23514");
  });
});
