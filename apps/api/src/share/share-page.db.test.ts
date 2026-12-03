import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createJpegAiLabeler } from "../adapters/jpeg-ai-label.ts";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import { expireQueuedJobs, runNextJob, type WorkerDeps } from "../generation/worker.ts";
import { PREVIEW_BOT_AGENTS } from "./page.ts";
import { sweepShareCopies } from "./worker.ts";

// 공유 링크 공개 주소(받는 화면 HTML, 사본 그림, 앱 JSON, 웹 신고)와 토큰 신고, 차단, 닫힌 링크 사본 지우기 시험.
// 작업 선점이 모든 사용자를 훑으므로 2031년 시각만 쓴다. share.db.test.ts 가 1~4월, share-api.db.test.ts 가
// 5~7월을 쓰므로 이 파일은 8월부터 쓴다. 단언은 이 파일이 만든 사용자와 링크로만 한다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const SEED_PROVIDER = `db-test-share-page-${randomUUID()}`;
const SECRET = "db-test";
const PUBLIC_URL = "http://share.test";
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let resultDir = "";
let store: LocalResultStore;

const twinJpeg = new Uint8Array(
  await readFile(new URL("../../../mobile/assets/twins/harin/base.jpg", import.meta.url)),
);

async function setSwitch(key: string, enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = $2", [enabled, key]);
}

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-share-page-"));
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

interface Call {
  method?: string;
  token?: string | null;
  body?: unknown;
  form?: Record<string, string>;
  userAgent?: string;
}

function appAt(at: Date) {
  const app = createApp(api, {
    devRoutes: true,
    now: () => at,
    results: store,
    files: { secret: SECRET, read: (key) => store.read(key) },
    share: {
      labeler: createJpegAiLabeler(),
      newToken: () => randomBytes(24).toString("base64url"),
      newId: randomUUID,
      publicUrl: PUBLIC_URL,
      appIntroUrl: "https://intro.test/nuno",
    },
  });
  return (path: string, call: Call = {}) => {
    const headers: Record<string, string> = { "User-Agent": call.userAgent ?? BROWSER_UA };
    if (call.token) headers.Authorization = `Bearer ${call.token}`;
    let body: string | undefined;
    if (call.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(call.form).toString();
    } else if (call.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(call.body);
    }
    const method = call.method ?? (body === undefined ? "GET" : "POST");
    return app.request(path, { method, headers, body });
  };
}

interface User {
  token: string;
  userId: string;
  subject: string;
}

async function login(at: Date, subject = `db-test-${randomUUID()}`): Promise<User> {
  const call = appAt(at);
  const response = await call("/v1/dev/login", { body: { subject } });
  expect(response.status).toBe(200);
  const user = (await response.json()) as Omit<User, "subject">;
  const consent = await call("/v1/consents", {
    token: user.token,
    body: { kind: CONSENT_KIND, textVersion: CONSENT_TEXT_VERSION },
  });
  expect([200, 201]).toContain(consent.status);
  return { ...user, subject };
}

const DEFAULT_WORN = [
  { name: "그레이 더블 울 하프코트", category: "outer" },
  { name: "블랙 프레피 플리츠 초미니", category: "bottom" },
];

/** 그 시각에 완성 룩을 만들어 저장하고 링크를 하나 만든다 */
async function sharedLook(at: Date, owner: User, wornItems: unknown[] = DEFAULT_WORN) {
  const call = appAt(at);
  const submitted = await call("/v1/generation-jobs", {
    token: owner.token,
    body: {
      requestId: `req-${randomUUID()}`,
      manifest: { twin: { preset: "harin", version: 1 }, items: [randomUUID()] },
      consentVersion: CONSENT_TEXT_VERSION,
    },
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
        provider: createFakeProvider("succeed", 0.04, { image: twinJpeg }),
        model: "m",
        failCheckOnce: false,
      }),
  };
  await expireQueuedJobs(deps);
  expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
  const kept = await call(`/v1/generation-jobs/${jobId}/keep`, {
    token: owner.token,
    body: { wornItems },
  });
  expect(kept.status).toBe(200);
  const { lookId } = (await kept.json()) as { lookId: string };
  const created = await call("/v1/share-links", {
    token: owner.token,
    body: { lookId, clientRequestId: randomUUID() },
  });
  expect(created.status).toBe(201);
  const { url, linkId, expiresAt } = (await created.json()) as {
    url: string;
    linkId: string;
    expiresAt: string | null;
  };
  const [row] = await admin.query<{ result_id: string; r2_key: string; copy_r2_key: string }>(
    `SELECT s.result_id, g.r2_key, s.copy_r2_key FROM share_links s
     JOIN generation_results g ON g.id = s.result_id WHERE s.id = $1`,
    [linkId],
  );
  if (!row) throw new Error("링크가 없다");
  const token = url.slice(`${PUBLIC_URL}/l/`.length);
  return {
    lookId,
    linkId,
    token,
    resultId: row.result_id,
    resultKey: row.r2_key,
    copyKey: row.copy_r2_key,
    expiresAt,
  };
}

const openCount = async (linkId: string) =>
  (
    await admin.query<{ open_count: number }>("SELECT open_count FROM share_links WHERE id = $1", [
      linkId,
    ])
  )[0]?.open_count;

/** 받는 화면 HTML, 사본 그림, 앱 JSON 세 주소의 응답 코드 */
async function threeStatuses(at: Date, token: string, viewer: User) {
  const call = appAt(at);
  const html = await call(`/l/${token}`);
  const image = await call(`/l/${token}/image.jpg`);
  const json = await call(`/v1/share-links/${token}/view`, { token: viewer.token });
  return {
    html: html.status,
    image: image.status,
    json: json.status,
    cache: [html, image, json].map((response) => response.headers.get("Cache-Control")),
    deadText: html.status === 404 ? await html.text() : "",
  };
}

const OPEN = { html: 200, image: 200, json: 200 };
const CLOSED = { html: 404, image: 404, json: 404 };

describe("받는 화면 HTML 과 사본 그림", () => {
  it("D5: 로그인 없이 열면 제목, 입은 옷 이름과 분류, 「NUNO 에서 나도 입어 보기」, 맨 아래 「AI로 만든 이미지」 와 「신고」 가 있고, 그림 밖 딱지, 만료일, 차단, 프로필 링크는 없다", async () => {
    const at = new Date("2031-08-02T01:00:00Z");
    const owner = await login(at);
    const link = await sharedLook(at, owner);
    const response = await appAt(at)(`/l/${link.token}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^text\/html/);
    expect(response.headers.get("Cache-Control")).toBe("no-store, private");
    const html = await response.text();

    expect(html).not.toContain('class="badge"');
    expect(html).toContain("<h1>그레이 더블 울 하프코트와 블랙 프레피 플리츠 초미니</h1>");
    expect(link.expiresAt).toBeNull();
    expect(html).not.toContain("만료");
    expect(html).toContain(
      '<span class="k">그레이 더블 울 하프코트</span><span class="v">아우터</span>',
    );
    expect(html).toContain(
      '<span class="k">블랙 프레피 플리츠 초미니</span><span class="v">하의</span>',
    );
    expect(html).toContain('href="https://intro.test/nuno">NUNO 에서 나도 입어 보기</a>');
    expect(html).toContain(
      `<footer class="foot"><span>AI로 만든 이미지</span><a href="${PUBLIC_URL}/l/${link.token}/report">신고</a></footer>`,
    );
    expect(html).not.toContain("차단");
    expect(html).not.toMatch(/profile|프로필/i);
    // 링크는 버튼 하나와 맨 아래 「신고」 뿐이다.
    expect(html.match(/<a /g)).toHaveLength(2);

    // OG 머리글은 사본 그림 주소를 가리킨다.
    expect(html).toContain(
      `<meta property="og:image" content="${PUBLIC_URL}/l/${link.token}/image.jpg">`,
    );
    expect(html).toContain(`<meta property="og:url" content="${PUBLIC_URL}/l/${link.token}">`);

    // 그림 주소는 「AI 생성」 을 얹은 사본이고, 원본과 바이트가 다르다.
    const image = await appAt(at)(`/l/${link.token}/image.jpg`);
    expect(image.status).toBe(200);
    expect(image.headers.get("Content-Type")).toBe("image/jpeg");
    expect(image.headers.get("Cache-Control")).toBe("no-store, private");
    const bytes = Buffer.from(await image.arrayBuffer());
    expect(bytes.equals(Buffer.from((await store.read(link.copyKey)) ?? []))).toBe(true);
    expect(bytes.equals(Buffer.from((await store.read(link.resultKey)) ?? []))).toBe(false);
  });

  it("D5: 입은 옷 이름의 꺾쇠와 따옴표는 글자로 나가고 태그가 되지 않는다", async () => {
    const at = new Date("2031-08-03T01:00:00Z");
    const owner = await login(at);
    const link = await sharedLook(at, owner, [
      { name: '<script>alert("x")</script>', category: "top" },
    ]);
    const html = await (await appAt(at)(`/l/${link.token}`)).text();
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });

  it("D8: 토큰 끝 글자를 바꾸거나 다른 계정 토큰 앞부분을 붙이면 HTML, 그림, JSON 모두 404 다", async () => {
    const at = new Date("2031-08-04T01:00:00Z");
    const owner = await login(at);
    const other = await login(at);
    const mine = await sharedLook(at, owner);
    const theirs = await sharedLook(at, other);
    const flipped = mine.token.slice(0, -1) + (mine.token.endsWith("A") ? "B" : "A");
    const spliced = theirs.token.slice(0, 16) + mine.token.slice(16);
    for (const token of [flipped, spliced, "short", `${mine.token}x`, "../../etc"]) {
      const statuses = await threeStatuses(at, encodeURIComponent(token), other);
      expect(statuses).toMatchObject(CLOSED);
      expect(statuses.deadText).toContain("이 링크는 볼 수 없어요");
    }
  });

  it("D8: HTML 과 JSON 에 누끼 주소, 주인 ID, 결과 ID, 룩 ID 가 없다(worn_items 에 다른 칸을 넣어도)", async () => {
    const at = new Date("2031-08-05T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner, [
      {
        id: "g-1",
        name: "검정 니트",
        category: "top",
        closet: "mine",
        cutoutKey: `garments/${owner.userId}/nukki.png`,
        nukkiUrl: `https://cdn.test/garments/${owner.userId}/cutout.png`,
        ownerId: owner.userId,
      },
      { name: "청바지", category: "bottom", resultId: "r-1" },
    ]);
    const call = appAt(at);
    const html = await (await call(`/l/${link.token}`)).text();
    const jsonResponse = await call(`/v1/share-links/${link.token}/view`, { token: viewer.token });
    expect(jsonResponse.status).toBe(200);
    const json = await jsonResponse.text();
    expect(JSON.parse(json)).toEqual({
      title: "검정 니트와 청바지",
      imageUrl: `${PUBLIC_URL}/l/${link.token}/image.jpg`,
      wornItems: [
        { name: "검정 니트", category: "top" },
        { name: "청바지", category: "bottom" },
      ],
    });
    for (const body of [html, json]) {
      for (const secret of [
        "nukki",
        "cutout",
        "garments/",
        owner.userId,
        link.resultId,
        link.lookId,
        link.linkId,
        link.resultKey,
        link.copyKey,
        "/v1/files/",
      ]) {
        expect(body).not.toContain(secret);
      }
    }
  });
});

describe("조회 수", () => {
  it("D3: 사람이 연 HTML 한 번에 1 오르고, 그림, JSON, 미리보기 봇, HEAD 요청 뒤에도 1이다", async () => {
    const at = new Date("2031-09-02T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    const call = appAt(at);
    expect(await openCount(link.linkId)).toBe(0);

    expect((await call(`/l/${link.token}`)).status).toBe(200);
    expect(await openCount(link.linkId)).toBe(1);

    expect((await call(`/l/${link.token}/image.jpg`)).status).toBe(200);
    expect((await call(`/v1/share-links/${link.token}/view`, { token: viewer.token })).status).toBe(
      200,
    );
    expect((await call(`/l/${link.token}`, { method: "HEAD" })).status).toBe(200);
    expect((await call(`/l/${link.token}/report`)).status).toBe(200);
    const bots = [
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Mozilla/5.0 (compatible; kakaotalk-scrap/1.0; +https://devtalk.kakao.com/)",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Twitterbot/1.0",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "TelegramBot (like TwitterBot)",
      "WhatsApp/2.23.20.0",
    ];
    for (const userAgent of bots) {
      expect((await call(`/l/${link.token}`, { userAgent })).status).toBe(200);
    }
    expect(await openCount(link.linkId)).toBe(1);

    // 목록 상수의 모든 조각이 봇으로 걸린다.
    for (const agent of PREVIEW_BOT_AGENTS) {
      await call(`/l/${link.token}`, { userAgent: `Mozilla/5.0 (compatible; ${agent}/1.0)` });
    }
    expect(await openCount(link.linkId)).toBe(1);

    // 「내 공유 링크」 목록에도 조회 1회로 나온다.
    const listed = (await (await call("/v1/share-links", { token: owner.token })).json()) as {
      links: { linkId: string; openCount: number }[];
    };
    expect(listed.links.find((row) => row.linkId === link.linkId)?.openCount).toBe(1);

    // 사람이 한 번 더 열면 2다.
    await call(`/l/${link.token}`);
    expect(await openCount(link.linkId)).toBe(2);
  });
});

describe("다섯 닫힘에서 받는 화면과 그림 주소", () => {
  it("D7, D20: 공유 중지하면 다음 요청부터 HTML, 그림, JSON 이 404 이고 모두 no-store 다", async () => {
    const at = new Date("2031-10-02T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(OPEN);
    const revoked = await appAt(at)(`/v1/share-links/${link.linkId}/revoke`, {
      token: owner.token,
      body: {},
    });
    expect(revoked.status).toBe(200);
    const after = await threeStatuses(at, link.token, viewer);
    expect(after).toMatchObject(CLOSED);
    expect(after.cache).toEqual(["no-store, private", "no-store, private", "no-store, private"]);
    expect(after.deadText).toContain("이 링크는 볼 수 없어요");
    expect(after.deadText).toContain("기간이 지났거나 만든 사람이 공유를 중지했어요.");
  });

  it("D7: 앱 받는 화면에서 바로 숨기는 사유(sexual)로 신고하면 세 주소가 바로 닫힌다", async () => {
    const at = new Date("2031-10-03T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(OPEN);
    const reported = await appAt(at)(`/v1/share-links/${link.token}/report`, {
      token: viewer.token,
      body: { reason: "sexual" },
    });
    expect(reported.status).toBe(201);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(CLOSED);
  });

  it("D7: 주인 계정을 정지하면 세 주소가 바로 닫힌다", async () => {
    const at = new Date("2031-10-04T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(OPEN);
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [owner.userId]);
    try {
      expect(await threeStatuses(at, link.token, viewer)).toMatchObject(CLOSED);
    } finally {
      await admin.query("UPDATE users SET status = 'active' WHERE id = $1", [owner.userId]);
    }
  });

  it("D7: 계정 삭제를 신청하면 세 주소가 바로 닫히고, 기한 안에 로그인해 취소해도 닫힌 채다", async () => {
    const at = new Date("2031-10-05T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(OPEN);
    const requested = await appAt(at)("/v1/account/deletion-request", {
      token: owner.token,
      body: {},
    });
    expect(requested.status).toBe(200);
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(CLOSED);

    const later = new Date("2031-10-06T01:00:00Z");
    await login(later, owner.subject);
    const [user] = await admin.query<{ status: string }>("SELECT status FROM users WHERE id = $1", [
      owner.userId,
    ]);
    expect(user?.status).toBe("active");
    expect(await threeStatuses(later, link.token, viewer)).toMatchObject(CLOSED);
  });

  it("만료 없는 링크는 만든 지 31일 뒤에도 세 주소가 열린다", async () => {
    const at = new Date("2031-10-06T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    const later = new Date(at.getTime() + 31 * 24 * 60 * 60 * 1000);
    expect(await threeStatuses(later, link.token, viewer)).toMatchObject(OPEN);
  });

  it("D7, D20: 만료가 있던 옛 링크는 만료 1초 전에는 열리고, 만료 시각과 그 1초 뒤에는 세 주소가 닫힌다", async () => {
    const at = new Date("2031-10-07T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    // 판 24 전에 만든 7일 링크를 흉내 내 만료 시각을 적는다.
    const expires = at.getTime() + 7 * 24 * 60 * 60 * 1000;
    await admin.query("UPDATE share_links SET expires_at = $1 WHERE id = $2", [
      new Date(expires),
      link.linkId,
    ]);
    expect(await threeStatuses(new Date(expires - 1000), link.token, viewer)).toMatchObject(OPEN);
    const atExpiry = await threeStatuses(new Date(expires), link.token, viewer);
    expect(atExpiry).toMatchObject(CLOSED);
    const after = await threeStatuses(new Date(expires + 1000), link.token, viewer);
    expect(after).toMatchObject(CLOSED);
    expect(after.cache).toEqual(["no-store, private", "no-store, private", "no-store, private"]);
  });

  it("「공유 링크 보기」 스위치가 꺼지면 열린 링크도 세 주소가 404 다", async () => {
    const at = new Date("2031-10-08T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    await setSwitch("view_share_link", false);
    try {
      expect(await threeStatuses(at, link.token, viewer)).toMatchObject(CLOSED);
    } finally {
      await setSwitch("view_share_link", true);
    }
    expect(await threeStatuses(at, link.token, viewer)).toMatchObject(OPEN);
  });
});

describe("웹 신고 양식", () => {
  const reportsOf = (resultId: string) =>
    admin.query<{
      reporter_id: string | null;
      source: string;
      reason: string;
      seen_url: string | null;
    }>(
      "SELECT reporter_id, source, reason, seen_url FROM reports WHERE target_result_id = $1 ORDER BY created_at",
      [resultId],
    );

  it("양식에서 「기타」 로 보내면 신고자 없이 web 신고가 남고, 숨기지 않으며, 같은 사유로 다시 보내면 한 줄, 다른 사유는 한 줄 더 남는다", async () => {
    const at = new Date("2031-11-02T01:00:00Z");
    const owner = await login(at);
    const link = await sharedLook(at, owner);
    const call = appAt(at);

    const form = await call(`/l/${link.token}/report`);
    expect(form.status).toBe(200);
    expect(form.headers.get("Cache-Control")).toBe("no-store, private");
    const formHtml = await form.text();
    expect(formHtml).toContain("<h1>신고하기</h1>");
    expect(formHtml).toContain('value="other" required> 기타</label>');
    expect(formHtml).toContain(`action="${PUBLIC_URL}/l/${link.token}/report"`);

    const sent = await call(`/l/${link.token}/report`, { form: { reason: "other", seenUrl: "" } });
    expect(sent.status).toBe(200);
    expect(await sent.text()).toContain("신고를 보냈어요. 사람이 확인해요");
    expect(await reportsOf(link.resultId)).toEqual([
      { reporter_id: null, source: "web", reason: "other", seen_url: null },
    ]);

    const again = await call(`/l/${link.token}/report`, { form: { reason: "other" } });
    expect(again.status).toBe(200);
    expect(await again.text()).toContain("신고를 보냈어요. 사람이 확인해요");
    expect(await reportsOf(link.resultId)).toHaveLength(1);

    // 처리하지 않은 신고는 사유마다 한 줄이다(판 20). 두 줄의 시각이 같아 사유로 정렬해 본다.
    const other = await call(`/l/${link.token}/report`, { form: { reason: "sexual" } });
    expect(other.status).toBe(200);
    const reasons = (await reportsOf(link.resultId)).map((row) => row.reason).sort();
    expect(reasons).toEqual(["other", "sexual"]);

    // 웹 신고는 사유와 관계없이 바로 숨기지 않는다. 받는 화면은 열린 채다.
    const [result] = await admin.query<{ hidden_at: Date | null }>(
      "SELECT hidden_at FROM generation_results WHERE id = $1",
      [link.resultId],
    );
    expect(result?.hidden_at).toBeNull();
    expect((await call(`/l/${link.token}`)).status).toBe(200);
  });

  it("바로 숨기는 사유(sexual)도 웹 신고면 숨기지 않고, 「앱 밖에서 봤어요」 만 본 곳의 주소를 적는다", async () => {
    const at = new Date("2031-11-03T01:00:00Z");
    const owner = await login(at);
    const first = await sharedLook(at, owner);
    const second = await sharedLook(at, owner);
    const call = appAt(at);
    await call(`/l/${first.token}/report`, {
      form: { reason: "sexual", seenUrl: "https://ignored.test" },
    });
    expect(await reportsOf(first.resultId)).toEqual([
      { reporter_id: null, source: "web", reason: "sexual", seen_url: null },
    ]);
    expect((await call(`/l/${first.token}`)).status).toBe(200);

    await call(`/l/${second.token}/report`, {
      form: { reason: "seen_outside", seenUrl: " https://seen.test/post/1 " },
    });
    expect(await reportsOf(second.resultId)).toEqual([
      {
        reporter_id: null,
        source: "web",
        reason: "seen_outside",
        seen_url: "https://seen.test/post/1",
      },
    ]);
  });

  it("사유가 없거나 모르는 값이면 400 으로 양식을 다시 보이고, 닫힌 링크는 양식과 보내기 모두 404 다", async () => {
    const at = new Date("2031-11-04T01:00:00Z");
    const owner = await login(at);
    const link = await sharedLook(at, owner);
    const call = appAt(at);
    for (const form of [{}, { reason: "spam" }] as Record<string, string>[]) {
      const response = await call(`/l/${link.token}/report`, { form });
      expect(response.status).toBe(400);
      expect(await response.text()).toContain("신고 사유를 골라 주세요");
    }
    expect(await reportsOf(link.resultId)).toEqual([]);

    await call(`/v1/share-links/${link.linkId}/revoke`, { token: owner.token, body: {} });
    expect((await call(`/l/${link.token}/report`)).status).toBe(404);
    const closed = await call(`/l/${link.token}/report`, { form: { reason: "other" } });
    expect(closed.status).toBe(404);
    expect(await closed.text()).toContain("이 링크는 볼 수 없어요");
    expect(await reportsOf(link.resultId)).toEqual([]);
  });
});

describe("앱 받는 화면의 토큰 신고와 차단", () => {
  it("D9: 「기타」 로 신고하면 201 이고, 같은 룩을 다른 링크로 다시 신고하면 409 already_reported 다", async () => {
    const at = new Date("2031-11-10T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const link = await sharedLook(at, owner);
    const call = appAt(at);
    const another = await call("/v1/share-links", {
      token: owner.token,
      body: { lookId: link.lookId, clientRequestId: randomUUID() },
    });
    const anotherToken = ((await another.json()) as { url: string }).url.split("/l/")[1] ?? "";

    const first = await call(`/v1/share-links/${link.token}/report`, {
      token: viewer.token,
      body: { reason: "other" },
    });
    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({ reported: true });
    const again = await call(`/v1/share-links/${anotherToken}/report`, {
      token: viewer.token,
      body: { reason: "other" },
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_reported" });
    // 숨기지 않는 사유라 링크는 열린 채다.
    expect((await call(`/l/${link.token}`)).status).toBe(200);

    expect(
      (await call(`/v1/share-links/${link.token}/report`, { token: viewer.token, body: {} }))
        .status,
    ).toBe(400);
    expect(
      (await call(`/v1/share-links/${link.token}/report`, { body: { reason: "other" } })).status,
    ).toBe(401);
    expect(
      (
        await call("/v1/share-links/short/report", {
          token: viewer.token,
          body: { reason: "other" },
        })
      ).status,
    ).toBe(404);
  });

  it("「이 사용자 차단」 뒤에는 그 사람의 앱 받는 화면만 404 이고, 자기 링크는 400 self, 응답에 상대 ID 가 없다", async () => {
    const at = new Date("2031-11-11T01:00:00Z");
    const owner = await login(at);
    const viewer = await login(at);
    const stranger = await login(at);
    const link = await sharedLook(at, owner);
    const call = appAt(at);

    const blocked = await call(`/v1/share-links/${link.token}/block`, {
      token: viewer.token,
      body: {},
    });
    expect(blocked.status).toBe(200);
    const blockedText = await blocked.text();
    expect(JSON.parse(blockedText)).toEqual({ blocked: true });
    expect(blockedText).not.toContain(owner.userId);

    expect((await call(`/v1/share-links/${link.token}/view`, { token: viewer.token })).status).toBe(
      404,
    );
    expect(
      (await call(`/v1/share-links/${link.token}/view`, { token: stranger.token })).status,
    ).toBe(200);
    expect((await call(`/l/${link.token}`)).status).toBe(200);
    // 차단한 사람은 그 링크를 앱에서 신고하지도 못한다(열리지 않는 링크).
    expect(
      (
        await call(`/v1/share-links/${link.token}/report`, {
          token: viewer.token,
          body: { reason: "other" },
        })
      ).status,
    ).toBe(404);

    const self = await call(`/v1/share-links/${link.token}/block`, {
      token: owner.token,
      body: {},
    });
    expect(self.status).toBe(400);
    expect(await self.json()).toEqual({ error: "self" });
    expect(
      (await call("/v1/share-links/short/block", { token: viewer.token, body: {} })).status,
    ).toBe(404);
    expect((await call(`/v1/share-links/${link.token}/block`, { body: {} })).status).toBe(401);
  });
});

describe("닫힌 링크 사본 지우기", () => {
  it("공유 중지, 옛 링크 만료, 주인 정지 링크의 사본은 예약 단계가 지우고 시각을 적으며, 만료 없는 열린 링크의 사본은 그대로다", async () => {
    const at = new Date("2031-12-02T01:00:00Z");
    const owner = await login(at);
    const suspended = await login(at);
    const open = await sharedLook(at, owner);
    const revoked = await sharedLook(at, owner);
    const expiring = await appAt(at)("/v1/share-links", {
      token: owner.token,
      body: { lookId: open.lookId, clientRequestId: randomUUID() },
    });
    const expiringId = ((await expiring.json()) as { linkId: string }).linkId;
    // 판 24 전에 만든 1일 링크를 흉내 내 만료 시각을 적는다.
    await admin.query("UPDATE share_links SET expires_at = $1 WHERE id = $2", [
      new Date(at.getTime() + 24 * 60 * 60 * 1000),
      expiringId,
    ]);
    const suspendedLink = await sharedLook(at, suspended);
    await appAt(at)(`/v1/share-links/${revoked.linkId}/revoke`, { token: owner.token, body: {} });
    await admin.query("UPDATE users SET status = 'suspended' WHERE id = $1", [suspended.userId]);

    const keyOf = async (linkId: string) =>
      (
        await admin.query<{ copy_r2_key: string; copy_deleted_at: Date | null }>(
          "SELECT copy_r2_key, copy_deleted_at FROM share_links WHERE id = $1",
          [linkId],
        )
      )[0];
    const expiringKey = (await keyOf(expiringId))?.copy_r2_key ?? "";
    for (const key of [open.copyKey, revoked.copyKey, expiringKey, suspendedLink.copyKey]) {
      expect(await store.read(key)).not.toBeNull();
    }

    // 1일 링크가 만료된 뒤 하루 안의 시각. 다른 시험이 남긴 닫힌 링크까지 비울 때까지 돈다.
    const sweepAt = new Date("2031-12-03T02:00:00Z");
    try {
      for (let round = 0; round < 100; round += 1) {
        if ((await sweepShareCopies({ db: api, store, now: () => sweepAt })) === 0) break;
      }
    } finally {
      await admin.query("UPDATE users SET status = 'active' WHERE id = $1", [suspended.userId]);
    }

    for (const [linkId, key] of [
      [revoked.linkId, revoked.copyKey],
      [expiringId, expiringKey],
      [suspendedLink.linkId, suspendedLink.copyKey],
    ] as const) {
      expect(await store.read(key)).toBeNull();
      expect((await keyOf(linkId))?.copy_deleted_at).toEqual(sweepAt);
    }
    expect(await store.read(open.copyKey)).not.toBeNull();
    expect((await keyOf(open.linkId))?.copy_deleted_at).toBeNull();
    // 정지를 풀어도 사본을 지운 링크는 닫힌 채다.
    expect((await appAt(sweepAt)(`/l/${suspendedLink.token}`)).status).toBe(404);
    expect((await appAt(sweepAt)(`/l/${open.token}`)).status).toBe(200);
  });

  it("사본을 쓰기 전에 닫힌 링크는 만든 지 10분이 지나야 가져가, 뒤에 쓴 사본도 지운다", async () => {
    const at = new Date("2031-12-05T01:00:00Z");
    const owner = await login(at);
    const { lookId } = await sharedLook(at, owner);
    // 만들기 주소가 행을 넣고 사본을 쓰기 전, 그 사이에 공유가 중지된 링크.
    const linkId = randomUUID();
    const key = `u/${owner.userId}/share/${linkId}.jpg`;
    await api.query("SELECT * FROM nuno_create_share_link($1, $2, $3, $4, $5, $6, $7, $8)", [
      owner.userId,
      lookId,
      linkId,
      randomBytes(24).toString("base64url"),
      randomUUID(),
      30,
      key,
      at,
    ]);
    await api.query("SELECT nuno_revoke_share_link($1, $2, $3)", [owner.userId, linkId, at]);
    const deletedAt = async () =>
      (
        await admin.query<{ copy_deleted_at: Date | null }>(
          "SELECT copy_deleted_at FROM share_links WHERE id = $1",
          [linkId],
        )
      )[0]?.copy_deleted_at;
    const sweepUntilEmpty = async (sweepAt: Date) => {
      for (let round = 0; round < 100; round += 1) {
        if ((await sweepShareCopies({ db: api, store, now: () => sweepAt })) === 0) return;
      }
    };

    await sweepUntilEmpty(new Date(at.getTime() + 60_000));
    expect(await deletedAt()).toBeNull();

    await store.put(key, twinJpeg, "image/jpeg");
    const lateSweep = new Date(at.getTime() + 10 * 60_000);
    await sweepUntilEmpty(lateSweep);
    expect(await store.read(key)).toBeNull();
    expect(await deletedAt()).toEqual(lateSweep);
  });
});
