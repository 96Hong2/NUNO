import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SAMPLE_GARMENTS } from "@nuno/outfit";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { TRY_ON_PROMPT } from "./provider-catalog.ts";
import type { GenerationProvider, GenerationRequest } from "./provider.ts";
import { runNextJob, type WorkerDeps } from "./worker.ts";

// 기본 제공 옷만 입힌 코디의 공급사 입력. 앱이 기본 제공 옷 그림도 내 옷처럼 올리면(`s:<견본 키>`, 옷장 칸 null)
// worker 가 그 그림을 입력 목록 차례대로 공급사에 넘긴다. worker 는 가장 오래된 접수 작업부터 선점하므로 2043년 시각만 쓴다.
// 서버는 `s:` 와 `g:` 줄을 가리지 않는다. 이 시험은 `s:` 줄의 올리기를 받아들이는 서버 계약만 지키고,
// 앱이 기본 제공 옷 올리기를 빼먹는 회귀는 e2e `generate-upload.spec.ts` U3 이 잡는다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

/** 1x1 PNG(첫째 기본 제공 옷 자리) */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
/** 둘째 기본 제공 옷 자리. 머리와 끝 표시만 갖춘 JPEG 꼴 바이트다 */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x07, 0x08, 0xff, 0xd9]);

const SEED_PROVIDER = `db-test-sample-${randomUUID()}`;
let resultDir = "";
let store: LocalResultStore;
let hour = 0;
const nextAt = () => new Date(Date.UTC(2043, 0, 1, hour++));

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-sample-"));
  store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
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
    const user = (await login.json()) as { token: string };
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

  async function submit(token: string, items: unknown[], promptVersion = 1) {
    return call("/v1/generation-jobs", token, {
      method: "POST",
      json: {
        requestId: `req-${randomUUID()}`,
        manifest: { twin: { preset: "noel", version: 1 }, items, promptVersion },
        consentVersion: CONSENT_TEXT_VERSION,
      },
    });
  }

  return { now, readyUser, upload, submit };
}

/** 받은 요청을 적어 두는 가짜 공급사 */
function recordingWorker(now: Date, seen: GenerationRequest[]): WorkerDeps {
  const fake = createFakeProvider("succeed");
  const provider: GenerationProvider = {
    name: fake.name,
    generate(request, signal) {
      seen.push(request);
      return fake.generate(request, signal);
    },
  };
  return {
    db: api,
    store,
    check: createFakeImageCheck(),
    push: { send: () => Promise.resolve() },
    now: () => now,
    chooseProvider: () =>
      Promise.resolve({ provider, model: "m", failCheckOnce: false, wantsStagePreview: false }),
  };
}

const sampleItem = (key: string, name: string, uploaded: { uploadId: string; sha256: string }) => ({
  id: `s:${key}`,
  name,
  category: "top",
  closet: null,
  imageHash: uploaded.sha256,
  uploadId: uploaded.uploadId,
});

describe("기본 제공 옷 입력", () => {
  it("기본 제공 옷 두 벌만 입힌 코디는 올린 두 그림을 입력 목록 차례대로 공급사에 넘긴다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const knit = await t.upload(user.token, PNG);
    const skirt = await t.upload(user.token, JPEG);
    const response = await t.submit(user.token, [
      sampleItem("w07", "베이지 골지 터틀넥", knit),
      sampleItem("w08", "블랙 H라인 롱스커트", skirt),
    ]);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };

    const seen: GenerationRequest[] = [];
    expect(await runNextJob(recordingWorker(t.now, seen))).toEqual({ jobId, outcome: "succeeded" });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.garmentImages.map((bytes) => Buffer.from(bytes))).toEqual([PNG, JPEG]);
    // 자리와 겹침 순위가 없는 판 1 목록은 고정 지시문이다
    expect(seen[0]?.prompt).toBe(TRY_ON_PROMPT);
  });

  it("판 2 목록은 겹침 순위 차례로 그림을 넘기고, 니트를 스커트 밑으로 보낸 겹침을 지시문에 적는다", async () => {
    const t = at(nextAt());
    const user = await t.readyUser();
    const knit = await t.upload(user.token, PNG);
    const skirt = await t.upload(user.token, JPEG);
    // 코디에 담은 차례는 스커트, 니트다. 니트를 「뒤로」 보내 니트가 안쪽(순위 0)이다
    const response = await t.submit(
      user.token,
      [
        { ...sampleItem("w08", "앱이 보낸 이름", skirt), category: "bottom", slot: "bottom", layer: 1 },
        { ...sampleItem("w07", "앱이 보낸 이름", knit), slot: "top", layer: 0 },
      ],
      2,
    );
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };

    const seen: GenerationRequest[] = [];
    expect(await runNextJob(recordingWorker(t.now, seen))).toEqual({ jobId, outcome: "succeeded" });
    expect(seen[0]?.garmentImages.map((bytes) => Buffer.from(bytes))).toEqual([PNG, JPEG]);
    const prompt = seen[0]?.prompt ?? "";
    expect(prompt).toContain(`Image 2: top, "${SAMPLE_GARMENTS.w07.name}".`);
    expect(prompt).toContain(`Image 3: bottom, "${SAMPLE_GARMENTS.w08.name}".`);
    expect(prompt).toContain("The wearer chose this layering on purpose");
    expect(prompt).toContain(
      `"${SAMPLE_GARMENTS.w07.name}" (image 2) is worn underneath "${SAMPLE_GARMENTS.w08.name}" (image 3)`,
    );
    expect(prompt).toContain("the top is tucked into the bottom");
    expect(prompt).not.toContain("앱이 보낸 이름");
  });

  it("남이 올린 그림을 기본 제공 옷 자리에 적으면 접수가 invalid_upload 로 거절된다", async () => {
    const t = at(nextAt());
    const owner = await t.readyUser();
    const other = await t.readyUser();
    const others = await t.upload(other.token, PNG);
    const response = await t.submit(owner.token, [sampleItem("w07", "베이지 골지 터틀넥", others)]);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "invalid_upload" });
  });
});
