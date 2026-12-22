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
import type { GenerationProvider, GenerationRequest } from "./provider.ts";
import { tryOnLayoutPrompt } from "./try-on-layout-prompt.ts";
import { tryOnPlan } from "./try-on-prompt.ts";
import { runNextJob, type WorkerDeps } from "./worker.ts";

// 개발 서버 가짜 공급사의 결과 되돌리기 시험. 앱 시험 빌드가 입력 목록 stagePreview 에 적은 무대 그림을
// 결과로 주고, 무대 그림이 없거나 맞지 않으면 요청한 트윈 사진을 준다. 무대 그림을 원하지 않는 공급사 자리는
// 무대 그림을 요청에 싣지 않는다. 「무대 그림 함께」 줄은 옷 그림 뒤 마지막 그림으로 싣는다. worker 는 가장 오래된 접수 작업부터 선점하므로 2038년 시각만 쓴다.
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
/** 코트 사진 자리. 니트 자리(PNG)와 다른 바이트다 */
const COAT = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x0a, 0x0b, 0xff, 0xd9]);
/** 옷 그림을 겹친 그림 자리 */
const LAYOUT = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x0c, 0x0d, 0xff, 0xd9]);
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

  /** 앱처럼 자리와 겹침 순위를 적은 판 2 입력 목록으로 접수한다. 담은 차례(코트, 니트)와 겹침 차례가 반대다 */
  async function submitLayered(token: string, stagePreview?: unknown) {
    const coat = await upload(token, COAT);
    const knit = await upload(token, PNG);
    const manifest = {
      twin: { preset: "noel", version: 1 },
      items: [
        { id: `g:${coat.uploadId}`, slot: "outer", layer: 1, uploadId: coat.uploadId },
        { id: `g:${knit.uploadId}`, slot: "top", layer: 0, uploadId: knit.uploadId },
      ],
      promptVersion: 2,
      ...(stagePreview === undefined ? {} : { stagePreview }),
    };
    const response = await call("/v1/generation-jobs", token, {
      method: "POST",
      json: { requestId: `req-${randomUUID()}`, manifest, consentVersion: CONSENT_TEXT_VERSION },
    });
    expect(response.status).toBe(202);
    return { jobId: ((await response.json()) as { jobId: string }).jobId, manifest };
  }

  return { now, readyUser, upload, submit, submitLayered };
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

describe("무대 그림을 함께 보내는 지시문", () => {
  /** 받은 요청을 그대로 남기는 공급사로 worker 를 돌린다 */
  function recording(now: Date, layoutPrompt: boolean) {
    const requests: GenerationRequest[] = [];
    const provider: GenerationProvider = {
      name: "openai",
      generate: (request) => {
        requests.push(request);
        const image = new Uint8Array(STAGE_JPEG);
        return Promise.resolve({ kind: "succeeded", image, mimeType: "image/jpeg", costUsd: 0 });
      },
    };
    const deps: WorkerDeps = {
      ...worker(now, false),
      chooseProvider: () =>
        Promise.resolve({ provider, model: "m", failCheckOnce: false, layoutPrompt }),
    };
    return { requests, deps };
  }
  const bytes = (image: Uint8Array | undefined) => image && Buffer.from(image);

  it("그 줄로 받은 작업은 겹침 순서의 옷 그림과 무대 그림을 그 지시문과 함께 보낸다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const preview = await t.upload(user.token, STAGE_JPEG);
    const { jobId, manifest } = await t.submitLayered(user.token, preview);

    const { requests, deps } = recording(t.now, true);
    expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.garmentImages.map(bytes)).toEqual([PNG, COAT]);
    expect(bytes(requests[0]?.layoutImage)).toEqual(STAGE_JPEG);
    expect(requests[0]?.prompt).toBe(tryOnLayoutPrompt(manifest));
    expect(requests[0]?.prompt).toContain("as shown in Image 4");
  });

  it("앱이 옷 그림을 겹친 그림을 따로 올렸으면 착장 사진 대신 그 그림을 보낸다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const look = await t.upload(user.token, STAGE_JPEG);
    const layout = await t.upload(user.token, LAYOUT);
    const { jobId } = await t.submitLayered(user.token, { ...look, layoutUploadId: layout.uploadId });

    const { requests, deps } = recording(t.now, true);
    expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
    expect(bytes(requests[0]?.layoutImage)).toEqual(LAYOUT);
  });

  it("무대 그림이 없으면 겹침 지시문으로 보내고 작업은 끝까지 간다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const { jobId, manifest } = await t.submitLayered(user.token);

    const { requests, deps } = recording(t.now, true);
    expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
    expect(requests[0]?.layoutImage).toBeUndefined();
    expect(requests[0]?.prompt).toBe(tryOnPlan(manifest)?.prompt);
  });

  it("다른 줄로 받은 작업에는 무대 그림을 보내지 않는다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const preview = await t.upload(user.token, STAGE_JPEG);
    const { jobId, manifest } = await t.submitLayered(user.token, preview);

    const { requests, deps } = recording(t.now, false);
    expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
    expect(requests[0]?.layoutImage).toBeUndefined();
    expect(requests[0]?.stagePreview).toBeUndefined();
    expect(requests[0]?.prompt).toBe(tryOnPlan(manifest)?.prompt);
  });
});
