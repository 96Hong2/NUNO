import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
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
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "../generation/worker.ts";

// 판 20: 웹 신고를 사유별로 남기는지 본다. 실제 Postgres 에 붙는다.
// 신고와 작업 선점이 모든 사용자를 훑으므로 2032년 1월 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-web-report-${randomUUID()}`;
const SECRET = "db-test";
let resultDir = "";
let store: LocalResultStore;

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-web-report-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: "http://api.test" });
  await seedPresetTwins(store);
  await setSwitch("generate_look", true);
  await setSwitch("create_share_link", true);
  await setSwitch("view_share_link", true);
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

/** 그 시각에 새 계정으로 완성 룩을 만들어 저장하고 7일 링크를 만든다 */
async function sharedLook(at: Date) {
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
  const kept = await call(`/v1/generation-jobs/${jobId}/keep`, owner.token, {
    wornItems: [{ name: "검정 니트", category: "top" }],
  });
  expect(kept.status).toBe(200);
  const { lookId } = (await kept.json()) as { lookId: string };
  const linkId = randomUUID();
  const [created] = await api.query<{ token: string | null; result_key: string | null }>(
    "SELECT token, result_key FROM nuno_create_share_link($1, $2, $3, $4, $5, 7, $6, $7)",
    [
      owner.userId,
      lookId,
      linkId,
      randomBytes(24).toString("base64url"),
      randomUUID(),
      `u/${owner.userId}/share/${linkId}.jpg`,
      at,
    ],
  );
  if (!created?.token) throw new Error("링크를 만들지 못했다");
  const [look] = await admin.query<{ result_id: string }>(
    "SELECT result_id FROM looks WHERE id = $1",
    [lookId],
  );
  if (!look) throw new Error("저장한 룩이 없다");
  return { token: created.token, resultId: look.result_id };
}

const webReport = (token: string, reason: string, at: Date) =>
  api.query<{ report_id: string; outcome: string }>(
    "SELECT * FROM nuno_report_share_link(NULL, $1, $2, NULL, $3)",
    [token, reason, at],
  );

const reasonsOf = async (resultId: string) =>
  (
    await admin.query<{ reason: string; source: string; reporter_id: string | null }>(
      "SELECT reason, source, reporter_id FROM reports WHERE target_result_id = $1 ORDER BY created_at, reason",
      [resultId],
    )
  ).map((row) => `${row.source}:${row.reason}:${row.reporter_id ?? "없음"}`);

describe("웹 신고는 사유별로 남는다", () => {
  it("「기타」 뒤에 「아동 안전」 이 오면 두 행이고, 처리 전 같은 사유를 다시 보내면 행이 늘지 않는다", async () => {
    const at = new Date("2032-01-05T01:00:00Z");
    const { token, resultId } = await sharedLook(at);

    expect((await webReport(token, "other", at))[0]?.outcome).toBe("created");
    expect((await webReport(token, "child_safety", at))[0]?.outcome).toBe("created");
    expect(await reasonsOf(resultId)).toEqual(["web:child_safety:없음", "web:other:없음"]);

    const again = await webReport(token, "child_safety", at);
    expect(again[0]?.outcome).toBe("duplicate");
    expect(await reasonsOf(resultId)).toHaveLength(2);

    // 웹 신고는 사유와 관계없이 바로 숨기지 않는다.
    const [result] = await admin.query<{ hidden_at: Date | null }>(
      "SELECT hidden_at FROM generation_results WHERE id = $1",
      [resultId],
    );
    expect(result?.hidden_at).toBeNull();
  });

  it("같은 사유를 동시에 세 번 보내도 한 행이다", async () => {
    const at = new Date("2032-01-06T01:00:00Z");
    const { token, resultId } = await sharedLook(at);
    const results = await Promise.all([
      webReport(token, "sexual", at),
      webReport(token, "sexual", at),
      webReport(token, "sexual", at),
    ]);
    expect(results.map((rows) => rows[0]?.outcome).sort()).toEqual([
      "created",
      "duplicate",
      "duplicate",
    ]);
    expect(await reasonsOf(resultId)).toEqual(["web:sexual:없음"]);
  });
});
