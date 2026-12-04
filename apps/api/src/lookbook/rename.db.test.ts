import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 실제 Postgres 에 붙는 룩북 이름 바꾸기 시험. API 는 nuno_api 로 붙는다. 사용자는 시험마다 새로 만든다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
if (!apiUrl) throw new Error("TEST_DATABASE_API_URL 이 없다. pnpm test:db 로 돌린다");
const api = openPostgres(apiUrl);

const NOW = new Date("2030-06-01T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-lookbook-rename-"));
  const store = createLocalResultStore({
    dir: resultDir,
    secret: "db-test",
    publicUrl: "http://api.test",
  });
  app = createApp(api, { devRoutes: true, now: () => NOW, results: store });
});

afterAll(async () => {
  await api.close();
  await rm(resultDir, { recursive: true, force: true });
});

const call = async (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
  app.request(path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

async function newUser(): Promise<string> {
  const response = await app.request("/v1/dev/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject: `db-test-${randomUUID()}` }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

async function newBook(token: string, title: string): Promise<string> {
  const response = await call("/v1/lookbooks", token, { method: "POST", body: { title } });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}

const rename = (token: string, id: string, title: unknown) =>
  call(`/v1/lookbooks/${id}`, token, { method: "PATCH", body: { title } });

async function titles(token: string): Promise<string[]> {
  const response = await call("/v1/lookbooks", token);
  expect(response.status).toBe(200);
  return ((await response.json()) as { books: { title: string }[] }).books.map((b) => b.title);
}

describe("룩북 이름 바꾸기", () => {
  it("앞뒤 공백을 빼고 12자까지 바꾸고, 책장 이름이 바로 바뀐다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    await newBook(token, "출근룩");
    const twelve = "아주아주긴룩북이름열두글";
    expect([...twelve].length).toBe(12);

    const renamed = await rename(token, id, `  ${twelve}  `);
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toEqual({ id, title: twelve, tags: [] });
    expect(await titles(token)).toEqual([twelve, "출근룩"]);
  });

  it("빈 이름과 12자를 넘는 이름은 만들기와 같은 invalid_title 400 이고 이름은 그대로다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    for (const title of ["", "   ", "아주아주긴룩북이름열세글자", 12, null]) {
      const refused = await rename(token, id, title);
      expect({ title, status: refused.status, body: await refused.json() }).toEqual({
        title,
        status: 400,
        body: { error: "invalid_title" },
      });
      const made = await call("/v1/lookbooks", token, { method: "POST", body: { title } });
      expect({ title, status: made.status, body: await made.json() }).toEqual({
        title,
        status: 400,
        body: { error: "invalid_title" },
      });
    }
    expect(await titles(token)).toEqual(["겨울 여행"]);
  });

  it("같은 이름으로 바꿔도 막지 않는다", async () => {
    const token = await newUser();
    await newBook(token, "출근룩");
    const id = await newBook(token, "겨울 여행");
    expect((await rename(token, id, "출근룩")).status).toBe(200);
    expect(await titles(token)).toEqual(["출근룩", "출근룩"]);
  });

  it("남의 룩북, 없는 룩북, ID 꼴이 아닌 주소, 「모든 룩」 은 404 다", async () => {
    const owner = await newUser();
    const other = await newUser();
    const id = await newBook(owner, "겨울 여행");
    for (const target of [id, randomUUID(), "not-a-uuid", "all"]) {
      const refused = await rename(other, target, "남의 이름");
      expect({ target, status: refused.status }).toEqual({ target, status: 404 });
    }
    expect(await titles(owner)).toEqual(["겨울 여행"]);
  });
});
