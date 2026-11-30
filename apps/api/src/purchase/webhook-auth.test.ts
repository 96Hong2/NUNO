import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook } from "./webhook-auth.ts";

const NOW = new Date("2026-06-01T00:00:00Z");
const body = new TextEncoder().encode('{"event":{"id":"e1"}}');
const sign = (secret: string, seconds: number, raw = body) =>
  `t=${seconds},v1=${createHmac("sha256", secret).update(`${seconds}.`).update(raw).digest("hex")}`;
const t = NOW.getTime() / 1000;

describe("웹훅 인증", () => {
  it("Authorization 이 없거나 다르면 막는다", () => {
    const secrets = { authorization: "Bearer good" };
    expect(verifyWebhook(secrets, "Bearer good", undefined, body, NOW)).toBe(true);
    expect(verifyWebhook(secrets, undefined, undefined, body, NOW)).toBe(false);
    expect(verifyWebhook(secrets, "Bearer bad", undefined, body, NOW)).toBe(false);
    expect(verifyWebhook(secrets, "Bearer good ", undefined, body, NOW)).toBe(false);
  });

  it("HMAC 비밀이 있으면 원문 바이트 서명과 시각 차 300초를 본다", () => {
    const secrets = { authorization: "a", hmacSecret: "s" };
    expect(verifyWebhook(secrets, "a", sign("s", t), body, NOW)).toBe(true);
    expect(
      verifyWebhook(secrets, "a", `t=${t},v1=00,${sign("s", t).split(",")[1]}`, body, NOW),
    ).toBe(true);
    expect(verifyWebhook(secrets, "a", undefined, body, NOW)).toBe(false);
    expect(verifyWebhook(secrets, "a", sign("other", t), body, NOW)).toBe(false);
    expect(verifyWebhook(secrets, "a", sign("s", t), new TextEncoder().encode("{}"), NOW)).toBe(
      false,
    );
    expect(verifyWebhook(secrets, "a", sign("s", t - 300), body, NOW)).toBe(true);
    expect(verifyWebhook(secrets, "a", sign("s", t - 301), body, NOW)).toBe(false);
    expect(verifyWebhook(secrets, "a", sign("s", t + 301), body, NOW)).toBe(false);
  });
});
