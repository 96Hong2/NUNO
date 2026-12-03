import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler, FAKE_AI_LABEL_PREFIX } from "../adapters/fake-ai-label.ts";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createJpegAiLabeler } from "../adapters/jpeg-ai-label.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import type { ResultStore } from "../generation/ports.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "../generation/worker.ts";
import type { AiLabeler } from "./ports.ts";
import { sweepShareCopyTrash } from "./worker.ts";

// 공유 링크 로그인 주소(만들기, 목록, 중지)와 사본 만들기 시험. 실제 Postgres 에 붙는다.
// 작업 선점이 모든 사용자를 훑으므로 2031년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
// share.db.test.ts 가 2031년 1~4월을 쓰므로 이 파일은 5월부터 쓴다.
// 시험 DB 둘째 판(test-b)은 첫 판의 기록을 안고 돈다. 단언은 이 파일이 만든 사용자와 링크로만 한다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-share-api-${randomUUID()}`;
const SECRET = "db-test";
const PUBLIC_URL = "http://api.test";
let resultDir = "";
let store: LocalResultStore;

const twinJpeg = new Uint8Array(
  await readFile(new URL("../../../mobile/assets/twins/harin/base.jpg", import.meta.url)),
);
const webp = new Uint8Array(
  await readFile(
    new URL("../../../mobile/assets/onboarding-looks/harin_w18_w14.webp", import.meta.url),
  ),
);

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-share-api-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: PUBLIC_URL });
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

interface AppSetup {
  labeler?: AiLabeler;
  results?: ResultStore;
}

function appAt(at: Date, setup: AppSetup = {}) {
  const results = setup.results ?? store;
  const app = createApp(api, {
    devRoutes: true,
    now: () => at,
    results,
    files: { secret: SECRET, read: (key) => results.read(key) },
    share: {
      labeler: setup.labeler ?? createFakeAiLabeler(),
      newToken: () => randomBytes(24).toString("base64url"),
      newId: randomUUID,
      publicUrl: PUBLIC_URL,
    },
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

interface User {
  token: string;
  userId: string;
}

async function login(at: Date): Promise<User> {
  const call = appAt(at);
  const response = await call("/v1/dev/login", null, { subject: `db-test-${randomUUID()}` });
  expect(response.status).toBe(200);
  const user = (await response.json()) as User;
  const consent = await call("/v1/consents", user.token, {
    kind: CONSENT_KIND,
    textVersion: CONSENT_TEXT_VERSION,
  });
  expect(consent.status).toBe(201);
  return user;
}

/** 그 시각에 완성 룩을 만들어 저장한다. 결과 그림은 image(기본 트윈 JPEG)다 */
async function savedLook(at: Date, owner: User, image: Uint8Array = twinJpeg) {
  const call = appAt(at);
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
        provider: createFakeProvider("succeed", 0.04, { image }),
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
  const [row] = await admin.query<{ result_id: string; r2_key: string }>(
    `SELECT l.result_id, g.r2_key FROM looks l JOIN generation_results g ON g.id = l.result_id
     WHERE l.id = $1`,
    [lookId],
  );
  if (!row) throw new Error("저장한 룩이 없다");
  return { lookId, resultId: row.result_id, resultKey: row.r2_key };
}

interface CreatedBody {
  linkId: string;
  url: string;
  createdAt: string;
  expiresAt: string | null;
  reused?: boolean;
  error?: string;
}

const linkRows = (userId: string) =>
  admin.query<{ id: string; token: string; copy_r2_key: string; result_id: string }>(
    "SELECT id, token, copy_r2_key, result_id FROM share_links WHERE user_id = $1 ORDER BY created_at",
    [userId],
  );

const trashHas = async (key: string) =>
  (await admin.query("SELECT 1 FROM share_copy_trash WHERE copy_r2_key = $1", [key])).length > 0;

/** 결과 폴더 아래 모든 파일 바이트 */
async function allFiles(dir = resultDir): Promise<{ path: string; bytes: Buffer }[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return { path, bytes: await readFile(path) };
      }),
  );
}

describe("공유 링크 만들기 주소", () => {
  it("D25: 본문에 다른 사진, 다른 주소, 남의 결과 ID 를 넣어도 사본은 그 룩 원본에 「AI 생성」 을 얹은 것이다", async () => {
    const at = new Date("2031-05-02T01:00:00Z");
    const owner = await login(at);
    const other = await login(at);
    const { lookId, resultId, resultKey } = await savedLook(at, owner);
    const otherLook = await savedLook(at, other);
    const original = await store.read(resultKey);
    if (!original) throw new Error("원본이 없다");
    // 넣을 다른 사진: 원본과 다른 JPEG 바이트(가짜 공급사의 1x1 흰 JPEG 꼴이 아닌 무작위 꼬리)
    const foreignPhoto = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...randomBytes(64), 0xff, 0xd9]);
    const labeler = createFakeAiLabeler();

    const response = await appAt(at, { labeler })("/v1/share-links", owner.token, {
      lookId,
      clientRequestId: randomUUID(),
      image: Buffer.from(foreignPhoto).toString("base64"),
      imageBase64: Buffer.from(foreignPhoto).toString("base64"),
      imageUrl: `${PUBLIC_URL}/v1/files/${otherLook.resultKey}`,
      resultId: otherLook.resultId,
      copyKey: `u/${other.userId}/share/x.jpg`,
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as CreatedBody;

    // 어댑터가 받은 입력은 그 룩의 원본 바이트 하나뿐이다.
    expect(labeler.inputs).toHaveLength(1);
    expect(Buffer.from(labeler.inputs[0] ?? []).equals(Buffer.from(original))).toBe(true);

    const [link] = await linkRows(owner.userId);
    expect(link?.result_id).toBe(resultId);
    expect(link?.copy_r2_key).toBe(`u/${owner.userId}/share/${body.linkId}.jpg`);
    expect(body.url).toBe(`${PUBLIC_URL}/l/${link?.token}`);
    const copy = await store.read(link?.copy_r2_key ?? "");
    const expected = Buffer.concat([Buffer.from(FAKE_AI_LABEL_PREFIX), Buffer.from(original)]);
    expect(Buffer.from(copy ?? []).equals(expected)).toBe(true);

    // 넣은 사진은 결과 폴더 어디에도 없고, 남의 결과로 링크가 생기지 않았다.
    const files = await allFiles();
    expect(files.some((file) => file.bytes.includes(Buffer.from(foreignPhoto)))).toBe(false);
    expect(await linkRows(other.userId)).toEqual([]);
  });

  it("D25: 실제 어댑터로 만든 사본은 원본과 같은 크기의 JPEG 이고 바이트가 원본과 다르다", async () => {
    const at = new Date("2031-05-03T01:00:00Z");
    const owner = await login(at);
    const { lookId, resultKey } = await savedLook(at, owner);
    const response = await appAt(at, { labeler: createJpegAiLabeler() })(
      "/v1/share-links",
      owner.token,
      { lookId, clientRequestId: randomUUID() },
    );
    expect(response.status).toBe(201);
    const [link] = await linkRows(owner.userId);
    const copy = await store.read(link?.copy_r2_key ?? "");
    const original = await store.read(resultKey);
    expect([...(copy ?? new Uint8Array()).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(Buffer.from(copy ?? []).equals(Buffer.from(original ?? []))).toBe(false);
  });

  it("D26: 「공유 링크 만들기」 스위치를 끄면 503 switch_off 이고 링크 행과 사본이 생기지 않는다", async () => {
    const at = new Date("2031-05-04T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner);
    const labeler = createFakeAiLabeler();
    await setSwitch("create_share_link", false);
    try {
      const response = await appAt(at, { labeler })("/v1/share-links", owner.token, {
        lookId,
        clientRequestId: randomUUID(),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "switch_off" });
    } finally {
      await setSwitch("create_share_link", true);
    }
    expect(await linkRows(owner.userId)).toEqual([]);
    expect(labeler.inputs).toEqual([]);
    const shareDir = join(resultDir, "u", owner.userId, "share");
    await expect(readdir(shareDir)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("같은 요청 ID 로 다시 부르면 처음 링크를 200 으로 주고 사본을 다시 만들지 않는다", async () => {
    const at = new Date("2031-05-05T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner);
    const labeler = createFakeAiLabeler();
    const call = appAt(at, { labeler });
    const request = { lookId, clientRequestId: randomUUID() };
    const first = await call("/v1/share-links", owner.token, request);
    const second = await call("/v1/share-links", owner.token, request);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    const a = (await first.json()) as CreatedBody;
    const b = (await second.json()) as CreatedBody;
    expect(b).toEqual({ ...a, reused: true });
    expect(labeler.inputs).toHaveLength(1);
    expect(await linkRows(owner.userId)).toHaveLength(1);
  });

  it("새 링크는 만료 시각이 없고, 옛 앱이 「링크 만료일」 을 보내도 읽지 않는다", async () => {
    const at = new Date("2031-05-05T02:00:00Z");
    const call = appAt(at);
    // 같은 룩은 열린 링크를 다시 주므로 계정마다 룩을 하나씩 만든다. 시험 계정 골드로는 룩을 둘까지 만든다.
    const owners: string[] = [];
    for (const extra of [{}, { expiresInDays: 7 }, { expiresInDays: 3 }]) {
      const owner = await login(at);
      owners.push(owner.userId);
      const { lookId } = await savedLook(at, owner);
      const body = { lookId, clientRequestId: randomUUID(), ...extra };
      const response = await call("/v1/share-links", owner.token, body);
      expect(response.status).toBe(201);
      expect(((await response.json()) as CreatedBody).expiresAt).toBeNull();
    }
    const rows = await admin.query<{ expires_at: Date | null }>(
      "SELECT expires_at FROM share_links WHERE user_id = ANY($1::uuid[])",
      [owners],
    );
    expect(rows.map((row) => row.expires_at)).toEqual([null, null, null]);
  });

  it("같은 룩을 요청 ID 를 바꿔 다시 공유하면 200 으로 같은 주소를 주고, 공유를 중지한 뒤에는 201 로 새 주소를 준다", async () => {
    const at = new Date("2031-05-05T03:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner);
    const call = appAt(at);
    const share = () =>
      call("/v1/share-links", owner.token, { lookId, clientRequestId: randomUUID() });
    const first = await share();
    expect(first.status).toBe(201);
    const a = (await first.json()) as CreatedBody;
    const second = await share();
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ linkId: a.linkId, url: a.url, reused: true });
    const count = async () =>
      (
        await admin.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM share_links WHERE look_id = $1",
          [lookId],
        )
      )[0]?.n;
    expect(await count()).toBe(1);

    expect((await call(`/v1/share-links/${a.linkId}/revoke`, owner.token, {})).status).toBe(200);
    const third = await share();
    expect(third.status).toBe(201);
    const c = (await third.json()) as CreatedBody;
    expect(c.linkId).not.toBe(a.linkId);
    expect(c.url).not.toBe(a.url);
    expect(await count()).toBe(2);
  });

  it("원본이 JPEG 가 아니면 422 unsupported_image 이고 링크 행을 지운다", async () => {
    const at = new Date("2031-05-06T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner, webp);
    const response = await appAt(at, { labeler: createJpegAiLabeler() })(
      "/v1/share-links",
      owner.token,
      { lookId, clientRequestId: randomUUID() },
    );
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "unsupported_image" });
    expect(await linkRows(owner.userId)).toEqual([]);
  });

  it("사본 쓰기가 실패하면 500 이고 링크 행을 지워, 그 토큰이 남지 않는다", async () => {
    const at = new Date("2031-05-07T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner);
    const failingPut: ResultStore = {
      ...store,
      put: (key, bytes, type) =>
        key.includes("/share/")
          ? Promise.reject(new Error("저장소 쓰기 실패"))
          : store.put(key, bytes, type),
    };
    const response = await appAt(at, { results: failingPut })("/v1/share-links", owner.token, {
      lookId,
      clientRequestId: randomUUID(),
    });
    expect(response.status).toBe(500);
    expect(await linkRows(owner.userId)).toEqual([]);
  });

  it("남의 룩, 꼴이 틀린 룩 ID 는 404, 요청 ID 가 없거나 틀리면 400, 로그인이 없으면 401 이다", async () => {
    const at = new Date("2031-05-08T01:00:00Z");
    const owner = await login(at);
    const other = await login(at);
    const { lookId } = await savedLook(at, other);
    const call = appAt(at);
    const create = (token: string | null, body: unknown) => call("/v1/share-links", token, body);
    const ok = { clientRequestId: randomUUID() };
    expect((await create(owner.token, { ...ok, lookId })).status).toBe(404);
    expect((await create(owner.token, { ...ok, lookId: "x" })).status).toBe(404);
    expect((await create(other.token, { lookId })).status).toBe(400);
    expect((await create(other.token, { lookId, clientRequestId: 7 })).status).toBe(400);
    expect((await create(null, { ...ok, lookId })).status).toBe(401);
    expect(await linkRows(other.userId)).toEqual([]);
  });
});

describe("내 공유 링크와 공유 중지 주소", () => {
  it("목록은 최근 링크가 위이고, 중지하면 revokedAt 이 붙고, 남의 링크는 중지하지 못한다", async () => {
    const at = new Date("2031-06-02T01:00:00Z");
    const owner = await login(at);
    const other = await login(at);
    const { lookId } = await savedLook(at, owner);
    const { lookId: secondLookId } = await savedLook(at, owner);
    const first = await appAt(at)("/v1/share-links", owner.token, {
      lookId,
      clientRequestId: randomUUID(),
    });
    const laterAt = new Date("2031-06-02T02:00:00Z");
    const second = await appAt(laterAt)("/v1/share-links", owner.token, {
      lookId: secondLookId,
      clientRequestId: randomUUID(),
    });
    const a = (await first.json()) as CreatedBody;
    const b = (await second.json()) as CreatedBody;

    const listed = await appAt(laterAt)("/v1/share-links", owner.token);
    expect(listed.status).toBe(200);
    const { links } = (await listed.json()) as {
      links: {
        linkId: string;
        url: string;
        lookId: string;
        createdAt: string;
        expiresAt: string | null;
        revokedAt: string | null;
        openCount: number;
        imageUrl: string | null;
      }[];
    };
    expect(links.map((link) => link.linkId)).toEqual([b.linkId, a.linkId]);
    expect(links[1]).toMatchObject({
      url: a.url,
      lookId,
      createdAt: "2031-06-02T01:00:00.000Z",
      expiresAt: null,
      revokedAt: null,
      openCount: 0,
    });
    expect(links[0]?.expiresAt).toBeNull();
    expect(links[1]?.imageUrl).toMatch(new RegExp(`^${PUBLIC_URL}/v1/files/u/${owner.userId}/`));

    const revokeAt = new Date("2031-06-02T03:00:00Z");
    const call = appAt(revokeAt);
    expect((await call(`/v1/share-links/${a.linkId}/revoke`, other.token, {})).status).toBe(404);
    const revoked = await call(`/v1/share-links/${a.linkId}/revoke`, owner.token, {});
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toEqual({ linkId: a.linkId, revoked: true });
    const again = await call(`/v1/share-links/${a.linkId}/revoke`, owner.token, {});
    expect(await again.json()).toEqual({ linkId: a.linkId, revoked: true, already: true });
    expect((await call("/v1/share-links/x/revoke", owner.token, {})).status).toBe(404);

    const after = (await (await call("/v1/share-links", owner.token)).json()) as {
      links: { linkId: string; revokedAt: string | null }[];
    };
    expect(after.links.find((link) => link.linkId === a.linkId)?.revokedAt).toBe(
      "2031-06-02T03:00:00.000Z",
    );
    expect(after.links.find((link) => link.linkId === b.linkId)?.revokedAt).toBeNull();
    const otherList = (await (await call("/v1/share-links", other.token)).json()) as {
      links: unknown[];
    };
    expect(otherList.links).toEqual([]);
  });
});

describe("룩을 지울 때 공유 사본", () => {
  it("룩 행을 지워 링크 행이 CASCADE 로 사라져도, 사본 지우기 단계가 사본 파일을 지운다", async () => {
    const at = new Date("2031-07-02T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await savedLook(at, owner);
    const created = await appAt(at)("/v1/share-links", owner.token, {
      lookId,
      clientRequestId: randomUUID(),
    });
    expect(created.status).toBe(201);
    const [link] = await linkRows(owner.userId);
    if (!link) throw new Error("링크가 없다");
    expect(await store.read(link.copy_r2_key)).not.toBeNull();

    // API 역할은 looks 를 지울 권한이 있다. 지우는 길이 무엇이든 링크 행은 CASCADE 로 사라진다.
    await api.query("DELETE FROM looks WHERE user_id = $1 AND id = $2", [owner.userId, lookId]);
    expect(await linkRows(owner.userId)).toEqual([]);
    expect(await trashHas(link.copy_r2_key)).toBe(true);

    // 다른 시험이 남긴 줄까지 비울 때까지 돈다.
    for (let round = 0; round < 50; round += 1) {
      if ((await sweepShareCopyTrash({ db: api, store })) === 0) break;
    }
    expect(await store.read(link.copy_r2_key)).toBeNull();
    expect(await trashHas(link.copy_r2_key)).toBe(false);
  });

  it("nuno_api 는 지울 사본 키 표를 직접 읽거나 고치지 못한다", async () => {
    await expect(api.query("SELECT * FROM share_copy_trash")).rejects.toMatchObject({
      code: "42501",
    });
    await expect(
      api.query("INSERT INTO share_copy_trash VALUES ('u/x/share/y.jpg', now())"),
    ).rejects.toMatchObject({ code: "42501" });
  });
});
