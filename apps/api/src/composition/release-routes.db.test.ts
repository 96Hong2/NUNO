import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeAiLabeler } from "../adapters/fake-ai-label.ts";
import { createLocalResultStore } from "../adapters/local-result-store.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createApp } from "../app.ts";

// 기대값은 로드맵 T9 DoD D22 와 plan_T9 「명령과 DB 판정 방법」 D22 (1) 에서 가져온다.
// 출시 설정 서버는 NUNO_DEV_ROUTES 없이 createApp 기본값으로 뜬다. 그때 개발 주소 넷이 404 여야 한다.
// 실제 Postgres 에 nuno_api 로 붙는다. 이 파일은 작업을 접수하지 않는다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
if (!apiUrl) throw new Error("TEST_DATABASE_API_URL 이 없다. pnpm test:db 로 돌린다");
const api = openPostgres(apiUrl);

/** 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 선택, 가짜 구매 기록. */
const DEV_ROUTES: [string, object][] = [
  ["/v1/dev/login", { subject: `db-test-${randomUUID()}` }],
  ["/v1/dev/gold", { amount: 4 }],
  ["/v1/dev/provider", { mode: "succeed", delayMs: 0 }],
  ["/v1/dev/fake-purchases", { productId: "gold_10" }],
];

let resultDir = "";
let releaseLike: ReturnType<typeof createApp>;
let devApp: ReturnType<typeof createApp>;

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-release-"));
  const store = createLocalResultStore({
    dir: resultDir,
    secret: "db-test",
    publicUrl: "http://api.test",
  });
  // main.ts 가 출시 설정으로 넘기는 것과 같은 꼴: 개발 주소만 빼고 결과 저장과 공유를 단다.
  releaseLike = createApp(api, {
    results: store,
    share: {
      labeler: createFakeAiLabeler(),
      newToken: () => randomUUID(),
      newId: randomUUID,
      publicUrl: "https://api.example.com",
    },
  });
  devApp = createApp(api, { devRoutes: true, results: store });
});

afterAll(async () => {
  await api.close();
  await rm(resultDir, { recursive: true, force: true });
});

const post = (app: ReturnType<typeof createApp>, path: string, body: object) =>
  app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("D22: 출시 설정으로 띄운 서버의 개발 주소", () => {
  it("createApp 기본값으로 만든 앱에서 개발 주소 넷이 404 다", async () => {
    const app = createApp(api);
    const health = await app.request("/v1/health");
    expect(health.status).toBe(200);
    for (const [path, body] of DEV_ROUTES) {
      expect({ path, status: (await post(app, path, body)).status }).toEqual({ path, status: 404 });
    }
  });

  it("결과 저장과 공유를 단 출시 꼴 앱에서도 개발 주소 넷이 404 다", async () => {
    for (const [path, body] of DEV_ROUTES) {
      expect({ path, status: (await post(releaseLike, path, body)).status }).toEqual({
        path,
        status: 404,
      });
    }
  });

  it("개발 주소를 켠 앱에서는 같은 주소가 있다", async () => {
    const login = await post(devApp, "/v1/dev/login", { subject: `db-test-${randomUUID()}` });
    expect(login.status).toBe(200);
    // 나머지 셋은 로그인이 필요해 401 이다. 404 가 아니면 주소가 달린 것이다.
    for (const [path, body] of DEV_ROUTES.slice(1)) {
      expect({ path, status: (await post(devApp, path, body)).status }).toEqual({
        path,
        status: 401,
      });
    }
  });
});

// 출시 DB 꼴(dev-grants 없음)에서 같은 두 호출이 42501 인 것은 `pnpm test:db` 마지막 단계가 본다.
describe("D24: 시험 계정 로그인 함수의 DB 권한(dev-grants 를 돌린 시험 DB)", () => {
  const pgError = (error: unknown) => (error as { code?: string }).code;
  const args = (subject: string) => [
    subject,
    Buffer.from(randomUUID()),
    new Date("2028-04-02T01:00:00Z"),
    new Date("2028-04-01T01:00:00Z"),
  ];

  it("nuno_api 가 nuno_dev_sign_in 으로 'dev' 신원에 가입한다", async () => {
    const rows = await api.query<{ user_id: string; created: boolean }>(
      "SELECT user_id, created FROM nuno_dev_sign_in($1, $2, $3, $4)",
      args(`db-test-${randomUUID()}`),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.created).toBe(true);
  });

  it("nuno_sign_in 에 provider 'dev' 를 넘기면 개발 DB 에서도 42501 이다", async () => {
    const error = await api
      .query("SELECT * FROM nuno_sign_in($1, $2, $3, $4, $5)", [
        "dev",
        ...args(`db-test-${randomUUID()}`),
      ])
      .catch((caught: unknown) => caught);
    expect(pgError(error)).toBe("42501");
  });
});
