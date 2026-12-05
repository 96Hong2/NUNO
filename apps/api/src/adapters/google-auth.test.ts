import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGoogleAuth, JWKS_REFETCH_MIN_MS } from "./google-auth.ts";
import { startGoogleStandIn, type GoogleStandIn } from "./social-auth-stand-ins.ts";

// 기대값은 Google 로그인 계획의 완료 기준에서 가져온다. 시험 RSA 키로 서명한 토큰을 로컬 JWKS 서버로 확인한다.
const CLIENT_IDS = [
  "ios-client.apps.googleusercontent.com",
  "web-client.apps.googleusercontent.com",
];
const NOW = new Date("2036-01-01T00:00:00Z");
const NOW_SECONDS = NOW.getTime() / 1000;
const MAX_AGE_SECONDS = 600;
const at = (ms: number) => new Date(NOW.getTime() + ms);

let google: GoogleStandIn;
beforeEach(async () => {
  google = await startGoogleStandIn(MAX_AGE_SECONDS);
});
afterEach(async () => {
  await google.close();
});

const auth = () => createGoogleAuth({ clientIds: CLIENT_IDS, jwksUrl: google.url });
const claims = (extra: Record<string, unknown> = {}) => ({
  iss: "https://accounts.google.com",
  aud: CLIENT_IDS[0],
  sub: "110169484474386276334",
  exp: NOW_SECONDS + 3600,
  ...extra,
});

describe("Google ID 토큰 확인", () => {
  it("Google 키로 서명하고 iss, aud, exp 가 맞으면 sub 를 google 신원으로 준다", async () => {
    const verifier = auth();
    const ok = { ok: true, identity: { provider: "google", subject: "110169484474386276334" } };
    expect(await verifier.verifyIdToken(google.idToken(claims()), NOW)).toEqual(ok);
    // 웹 클라이언트 ID 와 접두어 없는 발급자도 받는다.
    const web = claims({ aud: CLIENT_IDS[1], iss: "accounts.google.com" });
    expect(await verifier.verifyIdToken(google.idToken(web), NOW)).toEqual(ok);
  });

  it("서명, 발급자, 대상, 만료 가운데 하나라도 틀리면 받지 않는다", async () => {
    const verifier = auth();
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    const cases: [string, string][] = [
      ["bad_signature", google.idToken(claims(), { signWith: other })],
      ["bad_claims", google.idToken(claims({ iss: "https://evil.example.com" }))],
      ["bad_claims", google.idToken(claims({ aud: "other-client.apps.googleusercontent.com" }))],
      ["expired", google.idToken(claims({ exp: NOW_SECONDS }))],
      ["malformed", "not-a-jwt"],
    ];
    for (const [reason, token] of cases) {
      expect(await verifier.verifyIdToken(token, NOW)).toEqual({ ok: false, reason });
    }
  });

  it("키 목록은 max-age 동안 다시 받지 않고, 지나면 다시 받는다", async () => {
    const verifier = auth();
    await verifier.verifyIdToken(google.idToken(claims()), NOW);
    await verifier.verifyIdToken(google.idToken(claims()), at(MAX_AGE_SECONDS * 1000 - 1000));
    expect(google.fetches()).toBe(1);
    await verifier.verifyIdToken(google.idToken(claims()), at(MAX_AGE_SECONDS * 1000));
    expect(google.fetches()).toBe(2);
  });

  it("모르는 kid 를 연달아 보내도 마지막으로 받은 뒤 최소 간격 안에는 키 목록을 다시 받지 않는다", async () => {
    const verifier = auth();
    await verifier.verifyIdToken(google.idToken(claims()), NOW);
    for (let i = 1; i <= 5; i += 1) {
      const unknown = google.idToken(claims(), { kid: `unknown-${i}` });
      expect(await verifier.verifyIdToken(unknown, at(i * 1000))).toEqual({
        ok: false,
        reason: "unknown_key",
      });
    }
    expect(google.fetches()).toBe(1);

    // Google 이 키를 바꾼 뒤 최소 간격이 지나면 한 번 다시 받아 새 키로 확인한다.
    google.publish("key-2");
    const rotated = google.idToken(claims(), { kid: "key-2" });
    expect(await verifier.verifyIdToken(rotated, at(JWKS_REFETCH_MIN_MS - 1))).toMatchObject({
      ok: false,
    });
    expect(google.fetches()).toBe(1);
    expect(await verifier.verifyIdToken(rotated, at(JWKS_REFETCH_MIN_MS))).toMatchObject({
      ok: true,
    });
    expect(google.fetches()).toBe(2);
  });

  it("모르는 kid 토큰이 한꺼번에 몰려도 받는 중인 요청을 함께 기다려 키 목록을 한 번만 받는다", async () => {
    const verifier = auth();
    const unknown = (i: number) => google.idToken(claims(), { kid: `unknown-${i}` });
    // 처음 받기와 만료 뒤 다시 받기 둘 다 동시에 몰린 요청이 한 번만 부른다.
    const first = await Promise.all(
      Array.from({ length: 20 }, (_, i) => verifier.verifyIdToken(unknown(i), NOW)),
    );
    expect(first.every((r) => !r.ok && r.reason === "unknown_key")).toBe(true);
    expect(google.fetches()).toBe(1);

    const expired = at(MAX_AGE_SECONDS * 1000);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => verifier.verifyIdToken(unknown(i), expired)),
    );
    expect(google.fetches()).toBe(2);

    // 키 목록이 아직 살아 있고 최소 간격이 지난 뒤의 모르는 kid 다시 받기도 한 번만 부른다.
    const afterGap = at(MAX_AGE_SECONDS * 1000 + JWKS_REFETCH_MIN_MS);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => verifier.verifyIdToken(unknown(i), afterGap)),
    );
    expect(google.fetches()).toBe(3);
  });
});
