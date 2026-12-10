import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { runNextJob } from "./worker.ts";

// 열 수 없는 공급사(키 없음, 출시 설정에서 막음, 목록에 없는 모델)의 작업은 시도 줄을 만들지 않고 공급사 오류로 끝난다.
// 시도 줄을 만든 뒤 실패하면 청구 여부를 몰라 예약이 남는다(kept_reserved). 잘못 적은 설정 줄 하나가 하루 예산을 다 쓰지 않게 한다.
// worker 는 가장 오래된 접수 작업부터 선점하므로 2053년 시각만 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

/** 1x1 PNG(옷 사진 자리) */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const SEED_PROVIDER = `db-test-unavailable-${randomUUID()}`;
const DAY = "2053-01-01";
let resultDir = "";
let store: LocalResultStore;
const NOW = new Date(Date.UTC(2053, 0, 1, 3));

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-unavailable-"));
  store = createLocalResultStore({
    dir: resultDir,
    secret: "db-test",
    publicUrl: "http://api.test",
  });
  await seedPresetTwins(store);
  await admin.query("UPDATE feature_switches SET enabled = true WHERE key = 'generate_look'");
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'not-in-catalog', '1', 'sync', 1, '시험 나라', 1, 0.06, true)`,
    [SEED_PROVIDER],
  );
  await admin.query(
    `INSERT INTO cost_daily (day, budget_kind, provider, budget_usd, updated_at)
     VALUES ($1::date, 'total', '', 10, now())`,
    [DAY],
  );
});

afterAll(async () => {
  await admin.query("UPDATE feature_switches SET enabled = false WHERE key = 'generate_look'");
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await admin.query("DELETE FROM cost_daily WHERE day = $1::date", [DAY]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

async function submitJob(): Promise<string> {
  const app = createApp(api, { devRoutes: true, now: () => NOW, results: store });
  const call = (
    path: string,
    token: string | null,
    init: { method: string; json?: unknown; bytes?: Uint8Array },
  ) =>
    app.request(path, {
      method: init.method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": init.bytes ? "application/octet-stream" : "application/json",
      },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });
  const login = await call("/v1/dev/login", null, {
    method: "POST",
    json: { subject: `db-test-${randomUUID()}` },
  });
  const { token } = (await login.json()) as { token: string };
  const consent = await call("/v1/consents", token, {
    method: "POST",
    json: { kind: CONSENT_KIND, textVersion: CONSENT_TEXT_VERSION },
  });
  expect(consent.status).toBe(201);
  const issued = await call("/v1/uploads", token, { method: "POST" });
  const { uploadId } = (await issued.json()) as { uploadId: string };
  expect((await call(`/v1/uploads/${uploadId}`, token, { method: "PUT", bytes: PNG })).status).toBe(
    200,
  );
  const response = await call("/v1/generation-jobs", token, {
    method: "POST",
    json: {
      requestId: `req-${randomUUID()}`,
      manifest: {
        twin: { preset: "noel", version: 1 },
        items: [{ id: `g:${uploadId}`, uploadId }],
      },
      consentVersion: CONSENT_TEXT_VERSION,
    },
  });
  expect(response.status).toBe(202);
  return ((await response.json()) as { jobId: string }).jobId;
}

describe("열 수 없는 공급사의 작업", () => {
  it("시도 줄 없이 공급사 오류로 끝나고 하루 예산 예약이 남지 않는다", async () => {
    const jobId = await submitJob();
    const outcome = await runNextJob({
      db: api,
      store,
      check: createFakeImageCheck(),
      push: { send: () => Promise.resolve() },
      now: () => NOW,
      chooseProvider: () =>
        Promise.resolve({ provider: null, model: "not-in-catalog", failCheckOnce: false }),
    });
    expect(outcome).toEqual({ jobId, outcome: "failed" });

    const [job] = await admin.query<{ status: string; failure_code: string }>(
      "SELECT status, failure_code FROM generation_jobs WHERE id = $1",
      [jobId],
    );
    expect(job).toEqual({ status: "failed", failure_code: "provider_error" });
    const attempts = await admin.query("SELECT id FROM generation_attempts WHERE job_id = $1", [
      jobId,
    ]);
    expect(attempts).toHaveLength(0);
    const [budget] = await admin.query<{ reserved: string }>(
      "SELECT reserved_usd::text AS reserved FROM cost_daily WHERE day = $1::date AND budget_kind = 'total'",
      [DAY],
    );
    expect(Number(budget?.reserved)).toBe(0);
  });
});
