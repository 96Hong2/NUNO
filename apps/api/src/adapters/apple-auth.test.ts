import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptRefreshToken, encryptRefreshToken } from "./apple-auth.ts";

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
