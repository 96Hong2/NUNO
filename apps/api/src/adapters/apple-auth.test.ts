import { generateKeyPairSync, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APPLE_ISSUER, hashNonce } from "../account/apple.ts";
import {
  createAppleAuth,
  decryptRefreshToken,
  encryptRefreshToken,
  JWKS_REFETCH_MIN_MS,
  JWKS_TTL_MS,
} from "./apple-auth.ts";
import { startGoogleStandIn, type GoogleStandIn } from "./social-auth-stand-ins.ts";

// 계정 삭제 때 철회할 토큰은 저장한 암호문을 풀어 얻는다. 풀지 못하면 철회도 하지 못한다.
describe("Apple refresh token 암호문", () => {
  const key = randomBytes(32);

  it("암호화한 글을 같은 키로 풀면 원래 토큰이다", () => {
    const token = "r.apple-refresh-token.원문";
    expect(decryptRefreshToken(encryptRefreshToken(token, key), key)).toBe(token);
  });

  it("다른 키, 바뀐 암호문, 틀린 꼴은 풀지 않고 던진다", () => {
    const stored = encryptRefreshToken("token", key);
    const parts = stored.split(".");
    const body = parts[3] ?? "";
    const flipped = [
      ...parts.slice(0, 3),
      `${body.startsWith("A") ? "B" : "A"}${body.slice(1)}`,
    ].join(".");
    expect(() => decryptRefreshToken(stored, randomBytes(32))).toThrow();
    expect(() => decryptRefreshToken(flipped, key)).toThrow();
    expect(() => decryptRefreshToken(`v2.${parts.slice(1).join(".")}`, key)).toThrow();
    expect(() => decryptRefreshToken("v1.a.b", key)).toThrow();
  });
});

// 기대값은 plan_W4G DoD D1~D3 에서 가져온다. Google 시험 대역은 RS256 공개 키(JWKS) 서버라 Apple 공개 키 주소 대신 쓴다.
describe("Apple 공개 키 받기", () => {
  const BUNDLE_ID = "app.nuno.test";
  const RAW_NONCE = "nonce-원문";
  const NOW = new Date("2036-01-01T00:00:00Z");
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  const claims = () => ({
    iss: APPLE_ISSUER,
    aud: BUNDLE_ID,
    sub: "001234.apple-subject.0001",
    exp: NOW.getTime() / 1000 + 24 * 3600,
    nonce: hashNonce(RAW_NONCE),
  });

  let apple: GoogleStandIn;
  beforeEach(async () => {
    apple = await startGoogleStandIn();
  });
  afterEach(async () => {
    await apple.close();
  });

  const auth = () =>
    createAppleAuth({
      bundleId: BUNDLE_ID,
      teamId: "TEAM000000",
      keyId: "KEY0000000",
      privateKey: generateKeyPairSync("ec", { namedCurve: "P-256" })
        .privateKey.export({ format: "pem", type: "pkcs8" })
        .toString(),
      tokenEncryptionKey: randomBytes(32).toString("base64"),
      jwksUrl: apple.url,
    });
  const check = (verifier: ReturnType<typeof auth>, token: string, now: Date) =>
    verifier.verifyIdentityToken(token, RAW_NONCE, now);

  it("D3: 키 목록은 1시간 동안 다시 받지 않고, 1시간이 지나면 다시 받는다", async () => {
    const verifier = auth();
    expect(await check(verifier, apple.idToken(claims()), NOW)).toMatchObject({ ok: true });
    await check(verifier, apple.idToken(claims()), at(JWKS_TTL_MS - 1));
    expect(apple.fetches()).toBe(1);
    await check(verifier, apple.idToken(claims()), at(JWKS_TTL_MS));
    expect(apple.fetches()).toBe(2);
  });

  it("D1: 모르는 kid 를 연달아 보내도 마지막으로 받은 뒤 5분 안에는 다시 받지 않고, 지나면 새 키를 받아들인다", async () => {
    expect(JWKS_REFETCH_MIN_MS).toBe(5 * 60 * 1000);
    const verifier = auth();
    await check(verifier, apple.idToken(claims()), NOW);
    for (let i = 1; i <= 5; i += 1) {
      const unknown = apple.idToken(claims(), { kid: `unknown-${i}` });
      expect(await check(verifier, unknown, at(i * 1000))).toEqual({
        ok: false,
        reason: "unknown_key",
      });
    }
    expect(apple.fetches()).toBe(1);

    apple.publish("key-2");
    const rotated = apple.idToken(claims(), { kid: "key-2" });
    expect(await check(verifier, rotated, at(JWKS_REFETCH_MIN_MS - 1))).toEqual({
      ok: false,
      reason: "unknown_key",
    });
    expect(apple.fetches()).toBe(1);
    expect(await check(verifier, rotated, at(JWKS_REFETCH_MIN_MS))).toEqual({
      ok: true,
      subject: "001234.apple-subject.0001",
    });
    expect(apple.fetches()).toBe(2);
  });

  it("D2: 모르는 kid 토큰이 한꺼번에 몰려도 받는 중인 요청을 함께 기다려 키 목록을 한 번만 받는다", async () => {
    const verifier = auth();
    const unknown = (i: number) => apple.idToken(claims(), { kid: `unknown-${i}` });
    const first = await Promise.all(
      Array.from({ length: 20 }, (_, i) => check(verifier, unknown(i), NOW)),
    );
    expect(first.every((r) => !r.ok && r.reason === "unknown_key")).toBe(true);
    expect(apple.fetches()).toBe(1);

    const afterGap = at(JWKS_REFETCH_MIN_MS);
    await Promise.all(Array.from({ length: 20 }, (_, i) => check(verifier, unknown(i), afterGap)));
    expect(apple.fetches()).toBe(2);
  });
});
