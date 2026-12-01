import { createHash, randomBytes, randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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
import { migrate, MIGRATIONS_DIR } from "../db/migrate.ts";
import type { ImageCheck, ResultStore } from "./ports.ts";
import type { GenerationProvider, GenerationRequest } from "./provider.ts";
import { TWIN_REFERENCE_MAX_BYTES, TWIN_REFERENCES_PER_DAY } from "./twin-reference.ts";
import { runNextJob, type WorkerDeps } from "./worker.ts";

// 꾸민 트윈 정면 사진 올리기와 판 번호 시험. 실제 Postgres 에 붙고, 표와 사용자 상태는 관리자로 읽고 바꾼다.
// 이 파일은 2034년 시각만 쓴다(apps/api/AGENTS.md 의 해 배정).
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const PRESETS = ["yuna", "harin", "serin", "moa", "lulu", "noel"];
const DAY_MS = 24 * 60 * 60 * 1000;
let resultDir = "";
let store: LocalResultStore;

const SEED_PROVIDER = `db-test-twin-${randomUUID()}`;
/** 프리셋 기본 사진을 넣지 않은 저장소. 판 번호 1 작업이 입력을 잃은 경우를 본다. */
let emptyDir = "";
let emptyStore: LocalResultStore;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-twin-reference-"));
  store = createLocalResultStore({
    dir: resultDir,
    secret: "db-test",
    publicUrl: "http://api.test",
  });
  await seedPresetTwins(store);
  emptyDir = await mkdtemp(join(tmpdir(), "nuno-twin-empty-"));
  emptyStore = createLocalResultStore({
    dir: emptyDir,
    secret: "db-test",
    publicUrl: "http://api.test",
  });
  await setGenerateSwitch(true);
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await setGenerateSwitch(false);
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
  await rm(emptyDir, { recursive: true, force: true });
});

async function setGenerateSwitch(enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = 'generate_look'", [
    enabled,
  ]);
}

/** 부른 횟수를 세는 이미지 검사. `verdict` 로 답을 정한다. */
function countingCheck(verdict: "pass" | "fail" = "pass"): ImageCheck & { calls: number } {
  const check = {
    calls: 0,
    check() {
      check.calls += 1;
      return Promise.resolve(verdict);
    },
  };
  return check;
}

/** 머리와 끝 표시를 갖춘 JPEG 꼴 바이트. 가운데 난수로 해시가 서로 다르다. */
const jpeg = () =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      randomBytes(32),
      Buffer.from([0xff, 0xd9]),
    ]),
  );

/** 꾸민 값 해시 자리에 넣는 64자리 16진수. */
const paramsHash = (label: string) => createHash("sha256").update(label).digest("hex");
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

interface SignedIn {
  token: string;
  userId: string;
}

function at(iso: string, check: ImageCheck = countingCheck()) {
  const now = new Date(iso);
  const app = createApp(api, {
    devRoutes: true,
    now: () => now,
    results: store,
    imageCheck: check,
  });

  async function signIn(): Promise<SignedIn> {
    const login = await app.request("/v1/dev/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: `db-test-twin-${randomUUID()}` }),
    });
    expect(login.status).toBe(200);
    return (await login.json()) as SignedIn;
  }

  const put = (token: string, preset: string, hash: string, bytes: Uint8Array) =>
    app.request(`/v1/twin-references/${preset}?paramsHash=${hash}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" },
      body: bytes,
    });

  const latest = (token: string, preset: string) =>
    app.request(`/v1/twin-references/${preset}/latest`, {
      headers: { Authorization: `Bearer ${token}` },
    });

  const json = (path: string, token: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  /** 로그인하고 생성 동의까지 마친 사용자. */
  async function readyUser(): Promise<SignedIn> {
    const user = await signIn();
    const consent = await json("/v1/consents", user.token, {
      kind: CONSENT_KIND,
      textVersion: CONSENT_TEXT_VERSION,
    });
    expect(consent.status).toBe(201);
    return user;
  }

  /** 「이대로 입히기」 접수. 옷은 올리기 없는 옷 하나다. */
  const submit = (token: string, twin: unknown) =>
    json("/v1/generation-jobs", token, {
      requestId: `req-${randomUUID()}`,
      manifest: { twin, items: [randomUUID()] },
      consentVersion: CONSENT_TEXT_VERSION,
    });

  async function submitted(token: string, twin: unknown): Promise<string> {
    const response = await submit(token, twin);
    expect(response.status).toBe(202);
    return ((await response.json()) as { jobId: string }).jobId;
  }

  return { now, app, signIn, put, latest, json, readyUser, submit, submitted };
}

/** 공급사가 받은 요청을 모으는 가짜 공급사 worker. `failCheckOnce` 면 첫 차례 검사를 떨어뜨려 둘째 차례를 부른다. */
function countingWorker(now: Date, options: { store?: ResultStore; failCheckOnce?: boolean } = {}) {
  const seen = { calls: 0, requests: [] as GenerationRequest[] };
  const fake = createFakeProvider("succeed", 0.04);
  const provider: GenerationProvider = {
    name: fake.name,
    generate(request, signal) {
      seen.calls += 1;
      seen.requests.push(request);
      return fake.generate(request, signal);
    },
  };
  const deps: WorkerDeps = {
    db: api,
    store: options.store ?? store,
    check: createFakeImageCheck(),
    push: { send: () => Promise.resolve() },
    now: () => now,
    chooseProvider: () =>
      Promise.resolve({ provider, model: "m", failCheckOnce: options.failCheckOnce ?? false }),
  };
  return { deps, seen };
}

/** 그 작업이 선점될 때까지 돌린다. 앞선 시험이 남긴 대기 상한 지난 작업은 선점이 끝내고 지나간다. */
async function runJob(deps: WorkerDeps, jobId: string): Promise<string> {
  for (let i = 0; i < 50; i += 1) {
    const ran = await runNextJob(deps);
    if (!ran) throw new Error(`작업 ${jobId} 을 선점하지 못했다`);
    if (ran.jobId === jobId) return ran.outcome;
  }
  throw new Error(`작업 ${jobId} 까지 가지 못했다`);
}

async function jobRow(jobId: string) {
  const [row] = await admin.query<{
    status: string;
    failure_code: string | null;
    twin_version: string | null;
  }>(
    `SELECT status, failure_code, input_manifest -> 'twin' ->> 'version' AS twin_version
     FROM generation_jobs WHERE id = $1`,
    [jobId],
  );
  return row;
}

async function countOf(table: "generation_jobs" | "gold_holds", userId: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`,
    [userId],
  );
  return row?.n ?? -1;
}

interface Row {
  version: number;
  sha256: string;
  params_hash: string;
  front_image_key: string;
}

const rowsOf = (userId: string) =>
  admin.query<Row>(
    `SELECT version, sha256, params_hash, front_image_key FROM twin_reference_sets
     WHERE user_id = $1 ORDER BY preset_key, version`,
    [userId],
  );

/** `u/<사용자>/twin/` 아래 파일(폴더 빼고) 경로. */
async function twinFiles(userId: string): Promise<string[]> {
  try {
    const entries = await readdir(join(resultDir, "u", userId, "twin"), {
      recursive: true,
      withFileTypes: true,
    });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return [];
    throw error;
  }
}

describe("트윈 사진 올리기와 이미지 검사", () => {
  it("검사에 걸린 사진은 422 twin_image_blocked 이고 행과 파일이 남지 않는다", async () => {
    const blocked = countingCheck("fail");
    const day = at("2034-01-02T03:00:00Z", blocked);
    const user = await day.signIn();

    const response = await day.put(user.token, "harin", paramsHash("blocked"), jpeg());

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "twin_image_blocked" });
    expect(blocked.calls).toBe(1);
    expect(await rowsOf(user.userId)).toEqual([]);
    expect(await twinFiles(user.userId)).toEqual([]);
  });

  it("검사를 통과한 사진은 검사를 한 번 부르고 201 과 판 2, 사진 해시를 준다", async () => {
    const passed = countingCheck();
    const day = at("2034-01-03T03:00:00Z", passed);
    const user = await day.signIn();
    const bytes = jpeg();

    const response = await day.put(user.token, "harin", paramsHash("a"), bytes);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ version: 2, sha256: sha256(bytes) });
    expect(passed.calls).toBe(1);
    const [row] = await rowsOf(user.userId);
    expect(row?.front_image_key).toBe(`u/${user.userId}/twin/harin/${sha256(bytes)}.jpg`);
    expect(new Uint8Array((await store.read(row?.front_image_key ?? "")) ?? [])).toEqual(bytes);
  });

  it("모르는 프리셋은 404, 꼴이 틀린 꾸민 값 해시는 400, 큰 본문은 413, JPEG 와 PNG 가 아니면 415 이다", async () => {
    const check = countingCheck();
    const day = at("2034-01-04T03:00:00Z", check);
    const user = await day.signIn();

    expect((await day.put(user.token, "nobody", paramsHash("x"), jpeg())).status).toBe(404);
    expect((await day.latest(user.token, "nobody")).status).toBe(404);
    expect((await day.put(user.token, "harin", "abc", jpeg())).status).toBe(400);
    const big = new Uint8Array(TWIN_REFERENCE_MAX_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    big.set([0xff, 0xd9], big.length - 2);
    expect((await day.put(user.token, "harin", paramsHash("x"), big)).status).toBe(413);
    expect(
      (await day.put(user.token, "harin", paramsHash("x"), new Uint8Array([1, 2, 3]))).status,
    ).toBe(415);
    expect(check.calls).toBe(0);
    expect(await rowsOf(user.userId)).toEqual([]);
  });
});

describe("판 번호 규칙", () => {
  it("같은 꾸민 값은 행 하나와 같은 번호, 다른 값은 다음 번호, 다른 사용자도 2 부터다", async () => {
    const check = countingCheck();
    const day = at("2034-02-01T03:00:00Z", check);
    const first = await day.signIn();
    const second = await day.signIn();
    const bytes = jpeg();

    const a1 = await day.put(first.token, "yuna", paramsHash("a"), bytes);
    const a2 = await day.put(first.token, "yuna", paramsHash("a"), jpeg());
    const b = await day.put(first.token, "yuna", paramsHash("b"), jpeg());
    const other = await day.put(second.token, "yuna", paramsHash("a"), jpeg());

    expect(a1.status).toBe(201);
    expect(a2.status).toBe(200);
    expect(await a2.json()).toEqual({ version: 2, sha256: sha256(bytes) });
    expect(((await b.json()) as { version: number }).version).toBe(3);
    expect(((await other.json()) as { version: number }).version).toBe(2);
    // 같은 꾸민 값의 두 번째 PUT 은 본문을 읽기 전에 끝나 검사를 부르지 않는다.
    expect(check.calls).toBe(3);
    expect((await rowsOf(first.userId)).map((row) => row.version)).toEqual([2, 3]);
    expect(await twinFiles(first.userId)).toHaveLength(2);

    const latest = await day.latest(first.token, "yuna");
    expect(await latest.json()).toEqual({ version: 3, paramsHash: paramsHash("b") });
    const none = await day.latest(first.token, "moa");
    expect(await none.json()).toEqual({ version: null, paramsHash: null });
  });

  it("첫 판 PUT 둘을 동시에 보내도 500 이 없고 번호가 겹치지 않는다", async () => {
    const day = at("2034-02-02T03:00:00Z");
    const user = await day.signIn();
    const other = await day.signIn();

    const different = await Promise.all([
      day.put(user.token, "serin", paramsHash("a"), jpeg()),
      day.put(user.token, "serin", paramsHash("b"), jpeg()),
    ]);
    expect(different.map((response) => response.status)).toEqual([201, 201]);
    const versions = await Promise.all(
      different.map(async (response) => ((await response.json()) as { version: number }).version),
    );
    expect(versions.sort()).toEqual([2, 3]);

    const bytes = jpeg();
    const same = await Promise.all([
      day.put(other.token, "serin", paramsHash("a"), bytes),
      day.put(other.token, "serin", paramsHash("a"), bytes),
    ]);
    expect(same.map((response) => response.status).sort()).toEqual([200, 201]);
    const sameBodies = await Promise.all(same.map((response) => response.json()));
    expect(sameBodies).toEqual([
      { version: 2, sha256: sha256(bytes) },
      { version: 2, sha256: sha256(bytes) },
    ]);
    expect(await rowsOf(other.userId)).toHaveLength(1);
    expect(
      new Uint8Array((await store.read(`u/${other.userId}/twin/serin/${sha256(bytes)}.jpg`)) ?? []),
    ).toEqual(bytes);
  });

  it("한국 날짜 하루 상한을 넘으면 429 이고 검사를 부르지 않는다. 다음 날에는 다시 받는다", async () => {
    const check = countingCheck();
    const day = at("2034-02-03T03:00:00Z", check);
    const user = await day.signIn();
    for (let i = 0; i < TWIN_REFERENCES_PER_DAY; i += 1) {
      expect((await day.put(user.token, "lulu", paramsHash(`limit-${i}`), jpeg())).status).toBe(
        201,
      );
    }
    expect(check.calls).toBe(TWIN_REFERENCES_PER_DAY);

    const over = await day.put(user.token, "noel", paramsHash("over"), jpeg());
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "twin_reference_daily_limit" });
    expect(check.calls).toBe(TWIN_REFERENCES_PER_DAY);

    // 마지막 판과 같은 꾸민 값은 새 행을 만들지 않아 상한에 걸리지 않는다.
    const again = await day.put(
      user.token,
      "lulu",
      paramsHash(`limit-${TWIN_REFERENCES_PER_DAY - 1}`),
      jpeg(),
    );
    expect(again.status).toBe(200);

    const nextDay = at(new Date(day.now.getTime() + DAY_MS).toISOString(), check);
    expect((await nextDay.put(user.token, "noel", paramsHash("over"), jpeg())).status).toBe(201);
    expect(check.calls).toBe(TWIN_REFERENCES_PER_DAY + 1);
  });

  it("활성이 아닌 계정은 사진을 올리지 못하고 검사를 부르지 않으며, 판 더하기 함수는 account_inactive 다", async () => {
    const check = countingCheck();
    const day = at("2034-02-04T03:00:00Z", check);
    const user = await day.signIn();
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [user.userId]);

    // 정지 계정의 세션은 로그인 확인에서 먼저 막힌다.
    expect((await day.put(user.token, "harin", paramsHash("a"), jpeg())).status).toBe(401);
    expect(check.calls).toBe(0);

    const [latest] = await api.query<{ account_status: string }>(
      "SELECT * FROM nuno_latest_twin_reference($1, 'harin', $2)",
      [user.userId, day.now],
    );
    expect(latest?.account_status).toBe("suspended");
    const key = `u/${user.userId}/twin/harin/${"0".repeat(64)}.jpg`;
    const [added] = await api.query<{ error_code: string | null; created: boolean }>(
      "SELECT * FROM nuno_add_twin_reference($1, 'harin', $2, $3, $4, $5, $6, true)",
      [user.userId, key, "0".repeat(64), paramsHash("a"), day.now, TWIN_REFERENCES_PER_DAY],
    );
    expect(added).toMatchObject({ error_code: "account_inactive", created: false });
    expect(await rowsOf(user.userId)).toEqual([]);
  });

  it("마지막 판의 파일이 없거나 바뀌었으면 latest 가 판을 주지 않고, 같은 꾸민 값과 같은 바이트라도 파일을 다시 쓴 새 판을 받는다", async () => {
    const day = at("2034-02-05T03:00:00Z");
    const user = await day.signIn();
    const hash = paramsHash("same");
    // 같은 꾸민 값으로 다시 그리면 같은 바이트가 나와 키가 앞 판과 같다.
    const bytes = jpeg();
    expect((await day.put(user.token, "moa", hash, bytes)).status).toBe(201);
    const [first] = await rowsOf(user.userId);
    await store.remove(first?.front_image_key ?? "");

    expect(await (await day.latest(user.token, "moa")).json()).toEqual({
      version: null,
      paramsHash: null,
    });
    const renewed = await day.put(user.token, "moa", hash, bytes);
    expect(renewed.status).toBe(201);
    expect(((await renewed.json()) as { version: number }).version).toBe(3);
    expect(await (await day.latest(user.token, "moa")).json()).toEqual({
      version: 3,
      paramsHash: hash,
    });

    const [, second] = await rowsOf(user.userId);
    expect(second?.front_image_key).toBe(first?.front_image_key);
    await writeFile(join(resultDir, second?.front_image_key ?? ""), Buffer.from("changed"));
    expect(await (await day.latest(user.token, "moa")).json()).toEqual({
      version: null,
      paramsHash: null,
    });
    const third = await day.put(user.token, "moa", hash, bytes);
    expect(third.status).toBe(201);
    expect(await third.json()).toEqual({ version: 4, sha256: sha256(bytes) });
    expect(await (await day.latest(user.token, "moa")).json()).toEqual({
      version: 4,
      paramsHash: hash,
    });
    const rewritten = await store.read(second?.front_image_key ?? "");
    expect(rewritten && sha256(rewritten)).toBe(sha256(bytes));
  });

  it("판 번호 1 은 프리셋 기본 행, 2 이상은 그 사용자의 행만 준다", async () => {
    const day = at("2034-02-06T03:00:00Z");
    const owner = await day.signIn();
    const stranger = await day.signIn();
    expect((await day.put(owner.token, "harin", paramsHash("a"), jpeg())).status).toBe(201);
    const lookup = (userId: string, preset: string, version: number) =>
      api.query<{ front_image_key: string; sha256: string | null }>(
        "SELECT * FROM nuno_twin_reference($1, $2, $3)",
        [userId, preset, version],
      );

    expect(await lookup(stranger.userId, "harin", 1)).toEqual([
      { front_image_key: "preset/harin/1.jpg", sha256: null },
    ]);
    expect(await lookup(owner.userId, "harin", 2)).toHaveLength(1);
    expect(await lookup(stranger.userId, "harin", 2)).toEqual([]);
    expect(await lookup(owner.userId, "harin", 9)).toEqual([]);
    expect(await lookup(owner.userId, "yuna", 2)).toEqual([]);
  });
});

describe("계정 삭제", () => {
  it("twin_reference_sets.user_id 외래 키는 CASCADE 다", async () => {
    const [fk] = await admin.query<{ action: string }>(
      `SELECT c.confdeltype::text AS action FROM pg_constraint c
       WHERE c.contype = 'f' AND c.conrelid = 'twin_reference_sets'::regclass
         AND c.confrelid = 'users'::regclass`,
    );
    expect(fk?.action).toBe("c");
  });

  it("한 사용자의 삭제를 확정하면 그 사용자의 행과 u/<사용자>/twin/ 파일이 0 이고 프리셋 기본 행 여섯은 남는다", async () => {
    const day = at("2034-03-01T03:00:00Z");
    const user = await day.signIn();
    expect((await day.put(user.token, "harin", paramsHash("a"), jpeg())).status).toBe(201);
    expect((await day.put(user.token, "yuna", paramsHash("b"), jpeg())).status).toBe(201);
    expect(await rowsOf(user.userId)).toHaveLength(2);
    expect(await twinFiles(user.userId)).toHaveLength(2);

    const request = await day.app.request("/v1/account/deletion-request", {
      method: "POST",
      headers: { Authorization: `Bearer ${user.token}`, "Content-Type": "application/json" },
      body: "{}",
    });
    expect(request.status).toBe(200);
    const due = new Date(day.now.getTime() + 8 * DAY_MS);
    // 확정 단계는 다른 시험의 삭제 대기 사용자까지 훑으므로 이 사용자만 직접 확정한다.
    await admin.query("UPDATE users SET deletion_started_at = $2 WHERE id = $1", [
      user.userId,
      due,
    ]);
    await store.removePrefix(`u/${user.userId}/`);
    const [confirmed] = await api.query<{ error_code: string | null }>(
      "SELECT * FROM nuno_deletion_confirm($1, $2)",
      [user.userId, due],
    );

    expect(confirmed?.error_code).toBeNull();
    expect(await rowsOf(user.userId)).toEqual([]);
    expect(await twinFiles(user.userId)).toEqual([]);
    const presets = await admin.query<{
      preset_key: string;
      version: number;
      front_image_key: string;
    }>(
      `SELECT preset_key, version, front_image_key FROM twin_reference_sets
       WHERE user_id IS NULL ORDER BY preset_key`,
    );
    expect(presets).toEqual(
      [...PRESETS].sort().map((preset) => ({
        preset_key: preset,
        version: 1,
        front_image_key: `preset/${preset}/1.jpg`,
      })),
    );
  });
});

describe("접수와 worker 의 트윈 사진", () => {
  it("공급사는 꾸민 정면 사진을 받고, 다시 만들기 둘째 차례에도 같은 해시이며, 룩과 복사한 룩이 같은 판 번호다", async () => {
    const day = at("2034-04-01T03:00:00Z");
    const user = await day.readyUser();
    const bytes = jpeg();
    const put = await day.put(user.token, "harin", paramsHash("d1"), bytes);
    expect(put.status).toBe(201);
    const uploaded = (await put.json()) as { version: number; sha256: string };
    const [row] = await rowsOf(user.userId);

    const jobId = await day.submitted(user.token, { preset: "harin", version: uploaded.version });
    const { deps, seen } = countingWorker(day.now, { failCheckOnce: true });
    expect(await runJob(deps, jobId)).toBe("succeeded");

    expect(seen.calls).toBe(2);
    const hashes = seen.requests.map((request) => sha256(request.twinImage));
    expect(hashes).toEqual([sha256(bytes), sha256(bytes)]);
    expect(hashes[0]).toBe(uploaded.sha256);
    expect(hashes[0]).toBe(row?.sha256);

    const keep = await day.json(`/v1/generation-jobs/${jobId}/keep`, user.token, {
      wornItems: [],
    });
    expect(keep.status).toBe(200);
    const { lookId } = (await keep.json()) as { lookId: string };
    expect((await jobRow(jobId))?.twin_version).toBe(String(uploaded.version));

    const book = await day.json("/v1/lookbooks", user.token, { title: "트윈 판 번호" });
    expect(book.status).toBe(201);
    const { id: lookbookId } = (await book.json()) as { id: string };
    const copied = await day.json(`/v1/looks/${lookId}/copy`, user.token, { lookbookId });
    expect(copied.status).toBe(201);
    const { lookId: copyId } = (await copied.json()) as { lookId: string };

    const looks = await admin.query<{ id: string; twin_version: number | null }>(
      "SELECT id, twin_version FROM looks WHERE user_id = $1 ORDER BY lookbook_id NULLS FIRST",
      [user.userId],
    );
    expect(looks).toEqual([
      { id: lookId, twin_version: uploaded.version },
      { id: copyId, twin_version: uploaded.version },
    ]);
  });

  it("판 번호 1 이면 공급사는 그 프리셋의 기본 사진을 받고, 기본 사진이 없는 저장소면 공급사를 부르지 않고 input_invalid 다", async () => {
    const day = at("2034-04-02T03:00:00Z");
    const user = await day.readyUser();
    const jobId = await day.submitted(user.token, { preset: "serin", version: 1 });
    const { deps, seen } = countingWorker(day.now);
    expect(await runJob(deps, jobId)).toBe("succeeded");
    const preset = await readFile(
      new URL("../../../mobile/assets/twins/serin/base.jpg", import.meta.url),
    );
    expect(seen.requests.map((request) => sha256(request.twinImage))).toEqual([sha256(preset)]);
    expect(sha256((await store.read("preset/serin/1.jpg")) ?? new Uint8Array())).toBe(
      sha256(preset),
    );

    const other = await day.readyUser();
    const lostJob = await day.submitted(other.token, { preset: "serin", version: 1 });
    const empty = countingWorker(day.now, { store: emptyStore });
    expect(await runJob(empty.deps, lostJob)).toBe("failed");
    expect(empty.seen.calls).toBe(0);
    expect(await jobRow(lostJob)).toMatchObject({
      status: "failed",
      failure_code: "input_invalid",
    });
  });

  it("판 번호가 없는 트윈 칸은 판 1 로 받아 기본 사진을 쓴다", async () => {
    const day = at("2034-04-03T03:00:00Z");
    const user = await day.readyUser();
    const jobId = await day.submitted(user.token, { preset: "moa" });
    const { deps, seen } = countingWorker(day.now);
    expect(await runJob(deps, jobId)).toBe("succeeded");
    const preset = await store.read("preset/moa/1.jpg");
    expect(seen.requests.map((request) => sha256(request.twinImage))).toEqual([
      sha256(preset ?? new Uint8Array()),
    ]);
  });

  it("남의 판 번호, 없는 판 번호, 다른 프리셋의 판 번호, 꼴이 틀린 트윈 칸은 422 invalid_twin 이고 골드가 묶이지 않는다", async () => {
    const day = at("2034-04-04T03:00:00Z");
    const owner = await day.readyUser();
    const stranger = await day.readyUser();
    expect((await day.put(owner.token, "harin", paramsHash("d9"), jpeg())).status).toBe(201);

    const cases: [SignedIn, unknown][] = [
      [stranger, { preset: "harin", version: 2 }],
      [owner, { preset: "harin", version: 9 }],
      [owner, { preset: "yuna", version: 2 }],
      [owner, { preset: "nobody", version: 1 }],
      [owner, { preset: "harin", version: 0 }],
      [owner, { preset: "harin", version: "2" }],
      [owner, "harin"],
    ];
    for (const [user, twin] of cases) {
      const response = await day.submit(user.token, twin);
      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ error: "invalid_twin" });
    }
    for (const user of [owner, stranger]) {
      expect(await countOf("generation_jobs", user.userId)).toBe(0);
      expect(await countOf("gold_holds", user.userId)).toBe(0);
    }
  });

  it("행이 가리키는 사진 파일을 바꾸거나 지우면 worker 는 공급사를 부르지 않고 input_invalid 로 끝낸다", async () => {
    const day = at("2034-04-05T03:00:00Z");
    for (const spoil of ["changed", "removed"] as const) {
      const user = await day.readyUser();
      const put = await day.put(user.token, "lulu", paramsHash(spoil), jpeg());
      expect(put.status).toBe(201);
      const { version } = (await put.json()) as { version: number };
      const [row] = await rowsOf(user.userId);
      const key = row?.front_image_key ?? "";
      if (spoil === "changed") await writeFile(join(resultDir, key), Buffer.from("바꿔치기"));
      else await store.remove(key);

      const jobId = await day.submitted(user.token, { preset: "lulu", version });
      const { deps, seen } = countingWorker(day.now);
      expect(await runJob(deps, jobId)).toBe("failed");
      expect(seen.calls).toBe(0);
      expect(await jobRow(jobId)).toMatchObject({
        status: "failed",
        failure_code: "input_invalid",
      });
    }
  });
});

describe("룩의 트윈 판 번호 채우기", () => {
  it("판 0022 를 적용하면 그 전에 저장한 룩은 모두 판 1 이고, 지금 DB 의 룩에 판 번호가 빈 줄이 없다", async () => {
    const name = `nuno_twin_backfill_${randomUUID().replaceAll("-", "")}`;
    const before = await mkdtemp(join(tmpdir(), "nuno-migrations-"));
    for (const file of await readdir(MIGRATIONS_DIR)) {
      if (/^\d{4}_/.test(file) && Number(file.slice(0, 4)) <= 21) {
        await copyFile(join(MIGRATIONS_DIR, file), join(before, file));
      }
    }
    await admin.query(`CREATE DATABASE ${name}`);
    const url = new URL(adminUrl ?? "");
    url.pathname = `/${name}`;
    const fresh = openPostgres(url.toString());
    try {
      // 역할은 클러스터 것이라 있다. 스키마 권한만 setup.sql 처럼 이 DB 에 준다.
      await fresh.query("GRANT CREATE, USAGE ON SCHEMA public TO nuno_owner");
      await fresh.query("GRANT USAGE ON SCHEMA public TO nuno_api, nuno_ops");
      expect((await migrate(fresh, before)).to).toBe(21);
      const now = new Date("2034-05-01T03:00:00Z");
      const [user] = await fresh.query<{ id: string }>(
        "INSERT INTO users (created_at) VALUES ($1) RETURNING id",
        [now],
      );
      const userId = user?.id ?? "";
      for (const manifest of [{ twin: { preset: "harin", version: 1 }, items: [] }, {}]) {
        const [job] = await fresh.query<{ id: string }>(
          `INSERT INTO generation_jobs
             (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status, created_at, finished_at)
           VALUES ($1, $2, 'x', $3, 'trial', 'succeeded', $4, $4) RETURNING id`,
          [userId, `db-test-${randomUUID()}`, JSON.stringify(manifest), now],
        );
        const resultId = randomUUID();
        await fresh.query(
          `INSERT INTO generation_results (id, job_id, user_id, r2_key, storage_state, created_at)
           VALUES ($1, $2, $3, $4, 'kept', $5)`,
          [resultId, job?.id, userId, `u/${userId}/looks/${resultId}.jpg`, now],
        );
        await fresh.query("INSERT INTO looks (user_id, result_id, saved_at) VALUES ($1, $2, $3)", [
          userId,
          resultId,
          now,
        ]);
      }

      expect((await migrate(fresh)).to).toBeGreaterThanOrEqual(22);
      const versions = await fresh.query<{ twin_version: number | null }>(
        "SELECT twin_version FROM looks",
      );
      expect(versions).toEqual([{ twin_version: 1 }, { twin_version: 1 }]);
    } finally {
      await fresh.close();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await rm(before, { recursive: true, force: true });
    }

    const [empty] = await admin.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM looks WHERE twin_version IS NULL",
    );
    expect(empty?.n).toBe(0);
  });
});
