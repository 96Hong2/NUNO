import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGoogleAuth } from "../adapters/google-auth.ts";
import { createKakaoAuth } from "../adapters/kakao-auth.ts";
import { openPostgres } from "../adapters/postgres.ts";
import {
  startGoogleStandIn,
  startKakaoStandIn,
  type GoogleStandIn,
  type KakaoStandIn,
} from "../adapters/social-auth-stand-ins.ts";
import { createApp } from "../app.ts";
import { socialAuthFromEnv } from "../composition/social-auth.ts";

// 기대값은 카카오, Google 로그인 계획의 완료 기준과 결정에서 가져온다.
// 실제 Postgres 에 nuno_api 로 붙고, 실제 카카오, Google 어댑터가 로컬 HTTP 대역을 부른다.
// 시각은 2036년이다(apps/api/AGENTS.md 해 배정). 덤프 복원본에서 다시 돌므로 회원번호는 매번 새로 만든다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const KAKAO_APP_ID = "1234567";
const GOOGLE_CLIENT = "web-client.apps.googleusercontent.com";
const NOW = new Date("2036-02-01T09:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

let kakao: KakaoStandIn;
let google: GoogleStandIn;
beforeAll(async () => {
  kakao = await startKakaoStandIn();
  google = await startGoogleStandIn();
});
afterAll(async () => {
  await kakao.close();
  await google.close();
  await api.close();
  await admin.close();
});

/** 실제 어댑터를 꽂은 출시 꼴 앱. 개발 주소는 끈다. */
const appAt = (at: Date) =>
  createApp(api, {
    now: () => at,
    kakao: createKakaoAuth({ appId: KAKAO_APP_ID, apiUrl: kakao.url }),
    google: createGoogleAuth({ clientIds: [GOOGLE_CLIENT], jwksUrl: google.url }),
  });

const post = (app: ReturnType<typeof createApp>, path: string, body: object, token?: string) =>
  app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });

interface SignedIn {
  token: string;
  userId: string;
  created: boolean;
  deletionCancelled: boolean;
}

const newKakaoId = () => randomInt(1, 2 ** 47);
const googleToken = (sub: string, at: Date, extra: Record<string, unknown> = {}) =>
  google.idToken({
    iss: "https://accounts.google.com",
    aud: GOOGLE_CLIENT,
    sub,
    exp: Math.floor(at.getTime() / 1000) + 3600,
    ...extra,
  });

/** 카카오와 Google 로그인을 같은 꼴로 부른다. */
const providers = {
  kakao: {
    newSubject: () => String(newKakaoId()),
    login: (at: Date, subject: string) =>
      post(appAt(at), "/v1/auth/kakao", {
        accessToken: kakao.token(Number(subject), KAKAO_APP_ID),
      }),
  },
  google: {
    newSubject: () => `g-${randomUUID()}`,
    login: (at: Date, subject: string) =>
      post(appAt(at), "/v1/auth/google", { idToken: googleToken(subject, at) }),
  },
} as const;

async function loginOk(name: keyof typeof providers, at: Date, subject: string) {
  const response = await providers[name].login(at, subject);
  expect(response.status).toBe(200);
  return (await response.json()) as SignedIn;
}

const identities = (userId: string) =>
  admin.query<{ provider: string; subject: string }>(
    "SELECT provider, subject FROM auth_identities WHERE user_id = $1",
    [userId],
  );

describe("D1: 카카오 로그인", () => {
  it("검증된 토큰이면 세션과 사용자가 오고, 같은 카카오 계정으로 다시 로그인하면 같은 사용자다", async () => {
    const id = newKakaoId();
    const first = await loginOk("kakao", NOW, String(id));
    expect(first.created).toBe(true);
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const again = await loginOk("kakao", later(NOW, 60_000), String(id));
    expect(again).toMatchObject({ userId: first.userId, created: false });
    expect(await identities(first.userId)).toEqual([{ provider: "kakao", subject: String(id) }]);
    const me = await appAt(NOW).request("/v1/me", {
      headers: { Authorization: `Bearer ${again.token}` },
    });
    expect(me.status).toBe(200);
  });

  it("앱 ID 가 다르거나 만료된 토큰은 401 invalid_access_token 이고 사용자가 생기지 않는다", async () => {
    const id = newKakaoId();
    for (const accessToken of [kakao.token(id, "7654321"), kakao.expiredToken]) {
      const response = await post(appAt(NOW), "/v1/auth/kakao", { accessToken });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "invalid_access_token" });
    }
    const rows = await admin.query(
      "SELECT 1 FROM auth_identities WHERE provider = 'kakao' AND subject = $1",
      [String(id)],
    );
    expect(rows).toHaveLength(0);
  });

  it("머리글에 넣을 수 없는 글자가 든 토큰은 502 가 아니라 401 invalid_access_token 이다", async () => {
    for (const accessToken of ["가", "a\r\nb"]) {
      const res = await post(appAt(NOW), "/v1/auth/kakao", { accessToken });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "invalid_access_token" });
    }
  });

  it("카카오에 닿지 못하면 502 kakao_unavailable 이고, 토큰이 빠진 본문은 400 이다", async () => {
    const failed = await post(appAt(NOW), "/v1/auth/kakao", { accessToken: kakao.failingToken });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: "kakao_unavailable" });
    expect((await post(appAt(NOW), "/v1/auth/kakao", {})).status).toBe(400);
  });
});

describe("D2: Google 로그인", () => {
  it("서명, 발급자, 대상, 만료가 맞으면 세션이 오고, 같은 sub 는 같은 사용자다", async () => {
    const sub = providers.google.newSubject();
    const first = await loginOk("google", NOW, sub);
    expect(first.created).toBe(true);
    const again = await loginOk("google", later(NOW, 60_000), sub);
    expect(again).toMatchObject({ userId: first.userId, created: false });
    expect(await identities(first.userId)).toEqual([{ provider: "google", subject: sub }]);
  });

  it("서명, 발급자, 대상, 만료 가운데 하나라도 틀리면 401 invalid_identity_token 이다", async () => {
    const sub = providers.google.newSubject();
    const forged = googleToken(sub, NOW).split(".");
    const wrong = [
      `${forged[0]}.${forged[1]}.${Buffer.from("forged").toString("base64url")}`,
      googleToken(sub, NOW, { iss: "https://evil.example.com" }),
      googleToken(sub, NOW, { aud: "other.apps.googleusercontent.com" }),
      googleToken(sub, NOW, { exp: Math.floor(NOW.getTime() / 1000) - 1 }),
    ];
    for (const idToken of wrong) {
      const response = await post(appAt(NOW), "/v1/auth/google", { idToken });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "invalid_identity_token" });
    }
    const rows = await admin.query("SELECT 1 FROM auth_identities WHERE subject = $1", [sub]);
    expect(rows).toHaveLength(0);
  });

  it("키가 없고 개발 주소가 꺼진 서버에서 카카오, Google 주소는 503 이다", async () => {
    const social = socialAuthFromEnv({}, false);
    const app = createApp(api, { now: () => NOW, kakao: social.kakao, google: social.google });
    const kakaoRes = await post(app, "/v1/auth/kakao", {
      accessToken: kakao.token(1, KAKAO_APP_ID),
    });
    expect(kakaoRes.status).toBe(503);
    expect(await kakaoRes.json()).toEqual({ error: "kakao_not_configured" });
    const googleRes = await post(app, "/v1/auth/google", { idToken: googleToken("g-1", NOW) });
    expect(googleRes.status).toBe(503);
    expect(await googleRes.json()).toEqual({ error: "google_not_configured" });
  });
});

describe("가짜 검증기(개발 주소)", () => {
  it("접두어 토큰은 dev 신원 kakao:<subject>, google:<subject> 로만 들어가고 같은 토큰은 같은 사용자다", async () => {
    const social = socialAuthFromEnv({}, true);
    const app = createApp(api, { devRoutes: true, now: () => NOW, ...social });
    const subject = randomUUID();
    const kakaoRes = await post(app, "/v1/auth/kakao", { accessToken: `dev-kakao:${subject}` });
    expect(kakaoRes.status).toBe(200);
    const signed = (await kakaoRes.json()) as SignedIn;
    expect(await identities(signed.userId)).toEqual([
      { provider: "dev", subject: `kakao:${subject}` },
    ]);
    const again = (await (
      await post(app, "/v1/auth/kakao", { accessToken: `dev-kakao:${subject}` })
    ).json()) as SignedIn;
    expect(again.userId).toBe(signed.userId);

    const googleRes = await post(app, "/v1/auth/google", { idToken: `dev-google:${subject}` });
    expect(googleRes.status).toBe(200);
    const googleUser = (await googleRes.json()) as SignedIn;
    expect(googleUser.userId).not.toBe(signed.userId);
    expect(await identities(googleUser.userId)).toEqual([
      { provider: "dev", subject: `google:${subject}` },
    ]);
    const real = await admin.query(
      "SELECT 1 FROM auth_identities WHERE provider IN ('kakao', 'google') AND subject LIKE $1",
      [`%${subject}`],
    );
    expect(real).toHaveLength(0);
  });

  it("키가 없는 개발 서버에서 접두어가 아닌 토큰은 401 이다", async () => {
    const social = socialAuthFromEnv({}, true);
    const app = createApp(api, { devRoutes: true, now: () => NOW, ...social });
    expect((await post(app, "/v1/auth/kakao", { accessToken: "kakao-real-token" })).status).toBe(
      401,
    );
    expect((await post(app, "/v1/auth/google", { idToken: googleToken("g-1", NOW) })).status).toBe(
      401,
    );
  });

  it("개발 전용 로그인은 kakao:, google: 으로 시작하는 subject 를 400 으로 막아 가짜 간편 가입 사용자로 들어가지 못한다", async () => {
    const social = socialAuthFromEnv({}, true);
    const app = createApp(api, { devRoutes: true, now: () => NOW, ...social });
    const subject = randomUUID();
    const kakaoUser = (await (
      await post(app, "/v1/auth/kakao", { accessToken: `dev-kakao:${subject}` })
    ).json()) as SignedIn;
    expect(kakaoUser.userId).toBeTruthy();
    for (const devSubject of [`kakao:${subject}`, `google:${subject}`]) {
      const res = await post(app, "/v1/dev/login", { subject: devSubject });
      expect(res.status).toBe(400);
    }
    expect((await post(app, "/v1/dev/login", { subject: `e2e-${subject}` })).status).toBe(200);
  });
});

describe("D3: 삭제 대기 계정의 카카오, Google 로그인", () => {
  const requestDeletion = async (at: Date, token: string) => {
    const response = await post(appAt(at), "/v1/account/deletion-request", {}, token);
    expect(response.status).toBe(200);
  };
  const userStatus = async (userId: string) =>
    (await admin.query<{ status: string }>("SELECT status FROM users WHERE id = $1", [userId]))[0]
      ?.status;

  for (const name of ["kakao", "google"] as const) {
    it(`${name}: 기한 안의 로그인은 삭제를 취소하고, 기한이 된 뒤의 로그인은 409 account_deleted 다`, async () => {
      const at = later(NOW, (name === "kakao" ? 30 : 60) * DAY_MS);
      const keep = providers[name].newSubject();
      const gone = providers[name].newSubject();
      const keepUser = await loginOk(name, at, keep);
      const goneUser = await loginOk(name, at, gone);
      await requestDeletion(at, keepUser.token);
      await requestDeletion(at, goneUser.token);
      const due = later(at, 7 * DAY_MS);

      const cancelled = await loginOk(name, later(due, -1000), keep);
      expect(cancelled).toMatchObject({ userId: keepUser.userId, deletionCancelled: true });
      expect(await userStatus(keepUser.userId)).toBe("active");

      const refused = await providers[name].login(due, gone);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({ error: "account_deleted" });
      expect(await userStatus(goneUser.userId)).toBe("deletion_pending");
    });
  }
});
