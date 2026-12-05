import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 룩 줄의 트윈 키(`twinKey`) 시험. 실제 Postgres 에 붙는다.
// API 는 nuno_api 로 붙고, 작업과 결과 행 넣기는 관리자로 한다. 2045년 시각을 쓴다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const NOW = new Date("2045-02-01T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-twin-preset-"));
  const store = createLocalResultStore({ dir: resultDir, secret: "db-test", publicUrl: "http://api.test" });
  app = createApp(api, { devRoutes: true, now: () => NOW, results: store });
});

afterAll(async () => {
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

interface SignedIn {
  token: string;
  userId: string;
}

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(): Promise<SignedIn> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as SignedIn;
}

/** 입력 목록이 manifest 인 다 만든 결과 하나를 관리자로 넣고 「모든 룩」 줄로 저장한다. 결과 ID 를 준다. */
async function savedLook(user: SignedIn, manifest: unknown): Promise<string> {
  const [job] = await admin.query<{ id: string }>(
    `INSERT INTO generation_jobs
       (user_id, idempotency_key, request_hash, input_manifest, payment_kind, status, created_at, finished_at)
     VALUES ($1, $2, 'x', $3, 'trial', 'succeeded', $4, $4) RETURNING id`,
    [user.userId, `db-test-${randomUUID()}`, JSON.stringify(manifest), NOW],
  );
  const resultId = randomUUID();
  await admin.query(
    `INSERT INTO generation_results (id, job_id, user_id, r2_key, storage_state, created_at)
     VALUES ($1, $2, $3, $4, 'kept', $5)`,
    [resultId, job?.id, user.userId, `u/${user.userId}/looks/${resultId}.jpg`, NOW],
  );
  const keep = await call(`/v1/generation-jobs/${job?.id}/keep`, user.token, {
    method: "POST",
    body: { wornItems: [] },
  });
  expect(keep.status).toBe(200);
  return resultId;
}

async function twinKeys(user: SignedIn, lookbook = "all"): Promise<Record<string, unknown>> {
  const response = await call(`/v1/looks?lookbook=${lookbook}`, user.token);
  expect(response.status).toBe(200);
  const { looks } = (await response.json()) as { looks: { resultId: string; twinKey: unknown }[] };
  return Object.fromEntries(looks.map((look) => [look.resultId, look.twinKey]));
}

describe("룩 줄의 트윈 키", () => {
  it("「모든 룩」 과 룩북 줄 모두 그 결과를 만든 작업의 프리셋 키를 준다", async () => {
    const user = await newUser();
    const serin = await savedLook(user, { twin: { preset: "serin", version: 1 }, items: [] });
    const harin = await savedLook(user, { twin: { preset: "harin", version: 3 }, items: [] });
    expect(await twinKeys(user)).toEqual({ [serin]: "serin", [harin]: "harin" });

    const book = await call("/v1/lookbooks", user.token, { method: "POST", body: { title: "겨울" } });
    const bookId = ((await book.json()) as { id: string }).id;
    const [row] = await api.query<{ id: string }>(
      "SELECT id FROM looks WHERE user_id = $1 AND result_id = $2 AND lookbook_id IS NULL",
      [user.userId, serin],
    );
    const copy = await call(`/v1/looks/${row?.id}/copy`, user.token, {
      method: "POST",
      body: { lookbookId: bookId },
    });
    expect(copy.status).toBe(201);
    expect(await twinKeys(user, bookId)).toEqual({ [serin]: "serin" });
  });

  it("입력 목록의 트윈이 프리셋 여섯이 아니거나 없으면 빈 값이다", async () => {
    const user = await newUser();
    const custom = await savedLook(user, { twin: { preset: "my-twin", version: 1 } });
    const none = await savedLook(user, {});
    const notText = await savedLook(user, { twin: { preset: 7 } });
    expect(await twinKeys(user)).toEqual({ [custom]: null, [none]: null, [notText]: null });
  });

  it("함수는 남의 결과와 없는 결과에 빈 값이다", async () => {
    const owner = await newUser();
    const other = await newUser();
    const resultId = await savedLook(owner, { twin: { preset: "moa", version: 1 } });
    const ask = async (userId: string, id: string) =>
      (
        await api.query<{ preset: string | null }>(
          "SELECT nuno_result_twin_preset($1, $2) AS preset",
          [userId, id],
        )
      )[0]?.preset;
    expect(await ask(owner.userId, resultId)).toBe("moa");
    expect(await ask(other.userId, resultId)).toBeNull();
    expect(await ask(owner.userId, randomUUID())).toBeNull();
  });
});
