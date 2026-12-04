import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 실제 Postgres 에 붙는 「룩북 편집」(이름과 태그) 시험. 판 0025 의 lookbooks.tags 와 PATCH /v1/lookbooks/:id 를 본다.
// API 는 nuno_api 로 붙는다. 사용자는 시험마다 새로 만든다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
if (!apiUrl) throw new Error("TEST_DATABASE_API_URL 이 없다. pnpm test:db 로 돌린다");
const api = openPostgres(apiUrl);

const NOW = new Date("2030-06-01T03:00:00Z");
let resultDir = "";
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-lookbook-tags-"));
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
  const made = (await response.json()) as { id: string; tags: string[] };
  expect(made.tags).toEqual([]);
  return made.id;
}

const edit = (token: string, id: string, body: unknown) =>
  call(`/v1/lookbooks/${id}`, token, { method: "PATCH", body });

async function shelf(token: string): Promise<{ title: string; tags: string[] }[]> {
  const response = await call("/v1/lookbooks", token);
  expect(response.status).toBe(200);
  const { books } = (await response.json()) as { books: { title: string; tags: string[] }[] };
  return books.map(({ title, tags }) => ({ title, tags }));
}

describe("룩북 편집: 태그", () => {
  it("태그는 # 와 공백을 빼고 같은 태그를 한 번만 저장하며, 책장 목록 응답에 실린다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    const saved = await edit(token, id, {
      title: "겨울 출근룩",
      tags: ["#겨울", " 출근 ", "겨울", "##데이 트"],
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({
      id,
      title: "겨울 출근룩",
      tags: ["겨울", "출근", "데이트"],
    });
    expect(await shelf(token)).toEqual([
      { title: "겨울 출근룩", tags: ["겨울", "출근", "데이트"] },
    ]);
  });

  it("본문에 온 칸만 바꾼다. 태그만 보내면 이름이, 이름만 보내면 태그가 그대로다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    expect((await edit(token, id, { tags: ["겨울"] })).status).toBe(200);
    expect((await edit(token, id, { title: "출근룩" })).status).toBe(200);
    expect(await shelf(token)).toEqual([{ title: "출근룩", tags: ["겨울"] }]);
    expect((await edit(token, id, { tags: [] })).status).toBe(200);
    expect(await shelf(token)).toEqual([{ title: "출근룩", tags: [] }]);
  });

  it("빈 태그, 10자를 넘는 태그, 열한 개, 문자열이 아닌 값은 invalid_tags 400 이고 그대로다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    expect((await edit(token, id, { tags: ["겨울"] })).status).toBe(200);
    const eleven = Array.from({ length: 11 }, (_, n) => `태그${n}`);
    for (const tags of [
      ["#"],
      ["  "],
      ["열한글자짜리태그입니다"],
      ["가#나"],
      eleven,
      [3],
      "겨울",
      null,
    ]) {
      const refused = await edit(token, id, { title: "바뀌면 안 됨", tags });
      expect({ tags, status: refused.status, body: await refused.json() }).toEqual({
        tags,
        status: 400,
        body: { error: "invalid_tags" },
      });
    }
    expect(await shelf(token)).toEqual([{ title: "겨울 여행", tags: ["겨울"] }]);
    // 이름도 태그도 없는 본문은 바꿀 것이 없어 400 이다.
    expect((await edit(token, id, {})).status).toBe(400);
  });

  it("남의 룩북과 「모든 룩」 의 태그는 바꿀 수 없다(404)", async () => {
    const owner = await newUser();
    const other = await newUser();
    const id = await newBook(owner, "겨울 여행");
    for (const target of [id, "all"]) {
      const refused = await edit(other, target, { tags: ["남의태그"] });
      expect({ target, status: refused.status }).toEqual({ target, status: 404 });
    }
    expect(await shelf(owner)).toEqual([{ title: "겨울 여행", tags: [] }]);
  });

  it("판 0025 의 CHECK 가 API 를 거치지 않은 # 태그, 공백 태그, 겹친 태그, 열한 개를 막는다", async () => {
    const token = await newUser();
    const id = await newBook(token, "겨울 여행");
    const eleven = Array.from({ length: 11 }, (_, n) => `t${n}`);
    for (const tags of [["#겨울"], ["출근 룩"], ["겨울", "겨울"], [""], eleven]) {
      await expect(
        api.query("UPDATE lookbooks SET tags = $2 WHERE id = $1", [id, tags]),
      ).rejects.toMatchObject({ code: "23514" });
    }
    await api.query("UPDATE lookbooks SET tags = $2 WHERE id = $1", [id, ["겨울", "출근"]]);
    expect(await shelf(token)).toEqual([{ title: "겨울 여행", tags: ["겨울", "출근"] }]);
  });
});
