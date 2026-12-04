import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
import { runNextJob, type WorkerDeps } from "./worker.ts";

// 개발 서버 가짜 공급사의 결과 되돌리기 시험. 앱 시험 빌드가 입력 목록 stagePreview 에 적은 무대 그림을
// 결과로 주고, 무대 그림이 없거나 맞지 않으면 요청한 트윈 사진을 준다. 실제 공급사 자리(무대 그림을 원하지 않음)는
// 무대 그림을 요청에 싣지 않는다. worker 는 가장 오래된 접수 작업부터 선점하므로 2038년 시각만 쓴다.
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
/** 무대 그림 자리. 머리와 끝 표시만 갖춘 JPEG 꼴 바이트다 */
const STAGE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0xff, 0xd9]);
const TWIN_ASSETS = new URL("../../../mobile/assets/twins/", import.meta.url);

const SEED_PROVIDER = `db-test-stage-${randomUUID()}`;
let resultDir = "";
let store: LocalResultStore;
let hour = 0;
const nextAt = () => new Date(Date.UTC(2038, 0, 1, hour++));

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-stage-"));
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

function at(now: Date) {
  const app = createApp(api, { devRoutes: true, now: () => now, results: store });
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

  async function upload(token: string, bytes: Uint8Array) {
    const issued = await call("/v1/uploads", token, { method: "POST" });
    const { uploadId } = (await issued.json()) as { uploadId: string };
    const put = await call(`/v1/uploads/${uploadId}`, token, { method: "PUT", bytes });
    expect(put.status).toBe(200);
    return (await put.json()) as { uploadId: string; sha256: string };
  }

  async function submit(token: string, stagePreview: unknown) {
    const garment = await upload(token, PNG);
    const response = await call("/v1/generation-jobs", token, {
      method: "POST",
      json: {
        requestId: `req-${randomUUID()}`,
        manifest: {
          twin: { preset: "noel", version: 1 },
          items: [{ id: `g:${garment.uploadId}`, uploadId: garment.uploadId }],
          ...(stagePreview === undefined ? {} : { stagePreview }),
        },
        consentVersion: CONSENT_TEXT_VERSION,
      },
    });
    expect(response.status).toBe(202);
    return ((await response.json()) as { jobId: string }).jobId;
  }

  return { now, readyUser, upload, submit };
}

/** 개발 worker 와 같은 가짜 공급사. wantsStagePreview 를 끄면 실제 공급사 자리와 같다 */
function worker(now: Date, wantsStagePreview: boolean): WorkerDeps {
  return {
    db: api,
    store,
    check: createFakeImageCheck(),
    push: { send: () => Promise.resolve() },
    now: () => now,
    chooseProvider: () =>
      Promise.resolve({
        provider: createFakeProvider("succeed", 0.04, { mirrorRequest: true }),
        model: "m",
        failCheckOnce: false,
        wantsStagePreview,
      }),
  };
}

async function resultBytes(jobId: string): Promise<Buffer> {
  const [row] = await admin.query<{ r2_key: string }>(
    "SELECT r2_key FROM generation_results WHERE job_id = $1",
    [jobId],
  );
  if (!row) throw new Error("결과 줄이 없다");
  return readFile(join(resultDir, row.r2_key));
}

const noelBase = () => readFile(new URL("noel/base.jpg", TWIN_ASSETS));

describe("가짜 공급사 무대 그림 되돌리기", () => {
  it("입력 목록에 적은 무대 그림을 결과로 준다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const preview = await t.upload(user.token, STAGE_JPEG);
    const jobId = await t.submit(user.token, preview);

    expect(await runNextJob(worker(t.now, true))).toEqual({ jobId, outcome: "succeeded" });
    expect(await resultBytes(jobId)).toEqual(STAGE_JPEG);
  });

  it("무대 그림이 없으면 요청한 트윈(노엘) 사진을 결과로 준다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const jobId = await t.submit(user.token, undefined);

    expect(await runNextJob(worker(t.now, true))).toEqual({ jobId, outcome: "succeeded" });
    expect(await resultBytes(jobId)).toEqual(await noelBase());
  });

  it("남의 무대 그림이나 확정 뒤 바뀐 파일은 쓰지 않고 트윈 사진을 주며 작업은 끝까지 간다", async () => {
    const t = at(nextAt());
    const owner = await t.readyUser();
    const other = await t.readyUser();
    const othersPreview = await t.upload(other.token, STAGE_JPEG);
    const stolen = await t.submit(owner.token, othersPreview);
    expect(await runNextJob(worker(t.now, true))).toEqual({ jobId: stolen, outcome: "succeeded" });
    expect(await resultBytes(stolen)).toEqual(await noelBase());

    const t2 = at(nextAt());
    const mine = await t2.upload(owner.token, STAGE_JPEG);
    const [row] = await admin.query<{ r2_key: string }>(
      "SELECT r2_key FROM uploads WHERE id = $1",
      [mine.uploadId],
    );
    await writeFile(
      join(resultDir, row?.r2_key ?? "missing"),
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    );
    const changed = await t2.submit(owner.token, mine);
    expect(await runNextJob(worker(t2.now, true))).toEqual({
      jobId: changed,
      outcome: "succeeded",
    });
    expect(await resultBytes(changed)).toEqual(await noelBase());
  });

  it("무대 그림을 원하지 않는 공급사 자리에는 무대 그림을 싣지 않는다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const preview = await t.upload(user.token, STAGE_JPEG);
    const jobId = await t.submit(user.token, preview);

    expect(await runNextJob(worker(t.now, false))).toEqual({ jobId, outcome: "succeeded" });
    expect(await resultBytes(jobId)).toEqual(await noelBase());
  });
});
