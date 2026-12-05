import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { runNextJob, type ClaimedJob, type WorkerDeps } from "./worker.ts";

// 설정 「생성 공급사」 시험(판 28). 사용자가 고른 시험용 공급사 설정 줄로 접수하고, worker 가 그 줄의 공급사로 부르며,
// 접수 뒤 고른 것을 바꾸면 provider_changed 로 끝난다. worker 는 가장 오래된 접수 작업부터 선점하므로 2042년 시각만 쓴다.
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

const RUN = randomUUID().slice(0, 8);
const DEFAULT_PROVIDER = `db-test-default-${RUN}`;
const READY_PROVIDER = `db-test-ready-${RUN}`;
const MISSING_PROVIDER = `db-test-missing-${RUN}`;
const AVAILABILITY = { [READY_PROVIDER]: "ready", [MISSING_PROVIDER]: "key_missing" } as const;

let resultDir = "";
let store: LocalResultStore;
let hour = 0;
const nextAt = () => new Date(Date.UTC(2042, 0, 1, hour++));
let readyConfigId = "";
let missingConfigId = "";
let defaultConfigId = "";

async function insertConfig(provider: string, enabled: boolean, testSelectable: boolean, price: number) {
  const [row] = await admin.query<{ id: string }>(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled,
        test_selectable)
     VALUES ($1, $1 || '-model', '1', 'sync', 2, '시험 나라', 1, $2, $3, $4)
     RETURNING id`,
    [provider, price, enabled, testSelectable],
  );
  if (!row) throw new Error("설정 줄을 넣지 못했다");
  return row.id;
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-choice-"));
  store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  await seedPresetTwins(store);
  await admin.query("UPDATE feature_switches SET enabled = true WHERE key = 'generate_look'");
  // 켜 둔 줄이 하나는 있어야 접수한다. 우선순위 2 라 다른 시험의 지금 줄을 밀어내지 않는다.
  defaultConfigId = await insertConfig(DEFAULT_PROVIDER, true, false, 0.01);
  readyConfigId = await insertConfig(READY_PROVIDER, false, true, 0.07);
  missingConfigId = await insertConfig(MISSING_PROVIDER, false, true, 0.05);
});

afterAll(async () => {
  await admin.query("UPDATE feature_switches SET enabled = false WHERE key = 'generate_look'");
  await admin.query("DELETE FROM provider_configs WHERE id = ANY($1)", [
    [defaultConfigId, readyConfigId, missingConfigId],
  ]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

function at(now: Date) {
  const app = createApp(api, {
    devRoutes: true,
    now: () => now,
    results: store,
    providerAvailability: AVAILABILITY,
  });
  const call = (path: string, token: string | null, init: { method: string; json?: unknown; bytes?: Uint8Array }) =>
    app.request(path, {
      method: init.method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": init.bytes ? "application/octet-stream" : "application/json",
      },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });

  async function readyUser() {
    const login = await call("/v1/dev/login", null, {
      method: "POST",
      json: { subject: `db-test-${randomUUID()}` },
    });
    const user = (await login.json()) as { token: string; userId: string };
    const consent = await call("/v1/consents", user.token, {
      method: "POST",
      json: { kind: CONSENT_KIND, textVersion: CONSENT_TEXT_VERSION },
    });
    expect(consent.status).toBe(201);
    return user;
  }

  async function submit(token: string) {
    const issued = await call("/v1/uploads", token, { method: "POST" });
    const { uploadId } = (await issued.json()) as { uploadId: string };
    expect((await call(`/v1/uploads/${uploadId}`, token, { method: "PUT", bytes: PNG })).status).toBe(200);
    const response = await call("/v1/generation-jobs", token, {
      method: "POST",
      json: {
        requestId: `req-${randomUUID()}`,
        manifest: { twin: { preset: "noel", version: 1 }, items: [{ id: `g:${uploadId}`, uploadId }] },
        consentVersion: CONSENT_TEXT_VERSION,
      },
    });
    expect(response.status).toBe(202);
    return ((await response.json()) as { jobId: string }).jobId;
  }

  const choose = (token: string, configId: string | null) =>
    call("/v1/dev/provider-choice", token, { method: "PUT", json: { configId } });

  async function providers(token: string) {
    const response = await call("/v1/dev/providers", token, { method: "GET" });
    expect(response.status).toBe(200);
    return ((await response.json()) as {
      providers: { configId: string; provider: string; availability: string; selected: boolean; isDefault: boolean }[];
    }).providers;
  }

  const job = async (token: string, jobId: string) =>
    (await (await call(`/v1/generation-jobs/${jobId}`, token, { method: "GET" })).json()) as {
      status: string;
      failureCode: string | null;
      provider: string | null;
    };

  return { now, readyUser, submit, choose, providers, job };
}

/** worker 가 받은 작업의 공급사 설정 줄을 남기고 가짜로 성공한다 */
function worker(now: Date, seen: ClaimedJob[]): WorkerDeps {
  return {
    db: api,
    store,
    check: createFakeImageCheck(),
    push: { send: () => Promise.resolve() },
    now: () => now,
    chooseProvider: (claimed) => {
      seen.push(claimed);
      return Promise.resolve({
        provider: createFakeProvider("succeed", 0.06),
        model: claimed.providerConfig?.model ?? "fake",
        failCheckOnce: false,
      });
    },
  };
}

describe("설정 「생성 공급사」 시험 공급사 고르기", () => {
  it("목록에 시험용 줄과 키 판정이 오고, 키 없는 공급사는 고르지 못한다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const list = await t.providers(user.token);
    expect(list.find((row) => row.configId === readyConfigId)).toMatchObject({
      availability: "ready",
      selected: false,
    });
    expect(list.find((row) => row.configId === missingConfigId)).toMatchObject({
      availability: "key_missing",
    });
    const refused = await t.choose(user.token, missingConfigId);
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({ error: "key_missing" });
  });

  it("시험용이 아니고 지금 줄도 아닌 설정 줄은 고르지 못한다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const [other] = await admin.query<{ id: string }>(
      `SELECT id FROM provider_configs WHERE NOT test_selectable AND id <> $1
         AND id <> (SELECT g.id FROM nuno_current_provider_config() g) LIMIT 1`,
      [defaultConfigId],
    );
    const target = other?.id ?? randomUUID();
    const response = await t.choose(user.token, target);
    expect(response.status).toBe(422);
  });

  it("고른 공급사 줄로 접수하고 worker 가 그 줄의 공급사와 모델로 부르며, 예약 원가는 그 줄 값이다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    expect((await t.choose(user.token, readyConfigId)).status).toBe(204);
    expect((await t.providers(user.token)).find((row) => row.configId === readyConfigId)?.selected).toBe(true);

    const jobId = await t.submit(user.token);
    const [row] = await admin.query<{ provider_config_id: string }>(
      "SELECT provider_config_id FROM generation_jobs WHERE id = $1",
      [jobId],
    );
    expect(row?.provider_config_id).toBe(readyConfigId);

    const seen: ClaimedJob[] = [];
    expect(await runNextJob(worker(t.now, seen))).toEqual({ jobId, outcome: "succeeded" });
    expect(seen[0]?.providerConfig).toMatchObject({ id: readyConfigId, provider: READY_PROVIDER, model: `${READY_PROVIDER}-model` });
    const [attempt] = await admin.query<{ model: string; reserved_usd: string }>(
      "SELECT model, reserved_usd::text FROM generation_attempts WHERE job_id = $1",
      [jobId],
    );
    expect(attempt).toMatchObject({ model: `${READY_PROVIDER}-model`, reserved_usd: "0.0700" });
    expect((await t.job(user.token, jobId)).provider).toBe(READY_PROVIDER);
  });

  it("접수 뒤 고른 공급사를 바꾸면 공급사를 부르지 않고 provider_changed 로 끝난다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    expect((await t.choose(user.token, readyConfigId)).status).toBe(204);
    const jobId = await t.submit(user.token);
    expect((await t.choose(user.token, null)).status).toBe(204);

    const seen: ClaimedJob[] = [];
    expect(await runNextJob(worker(t.now, seen))).toEqual({ jobId, outcome: "failed" });
    const view = await t.job(user.token, jobId);
    expect(view).toMatchObject({ status: "failed", failureCode: "provider_changed" });
    const attempts = await admin.query("SELECT 1 FROM generation_attempts WHERE job_id = $1", [jobId]);
    expect(attempts).toHaveLength(0);
  });

  it("고르지 않은 사용자는 다른 사용자가 고른 것과 상관없이 지금 줄로 접수한다", async () => {
    const t = at(nextAt());
    const chooser = await t.readyUser();
    const plain = await t.readyUser();
    expect((await t.choose(chooser.token, readyConfigId)).status).toBe(204);
    const jobId = await t.submit(plain.token);
    const [row] = await admin.query<{ provider_config_id: string; current: string }>(
      `SELECT j.provider_config_id, (SELECT g.id FROM nuno_current_provider_config() g) AS current
       FROM generation_jobs j WHERE j.id = $1`,
      [jobId],
    );
    expect(row?.provider_config_id).toBe(row?.current);
    expect(row?.provider_config_id).not.toBe(readyConfigId);
    const seen: ClaimedJob[] = [];
    expect(await runNextJob(worker(t.now, seen))).toEqual({ jobId, outcome: "succeeded" });
  });
});
