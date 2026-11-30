import type { AppleAuth } from "../account/apple.ts";

/** 시험 짝이 받는 신원 토큰 꼴. `fake-apple:<subject>` 면 그 subject 로 통과한다. */
export const FAKE_APPLE_TOKEN_PREFIX = "fake-apple:";

export interface FakeAppleAuth extends AppleAuth {
  /** 철회를 부른 암호문. 부른 차례대로다. 실패한 호출도 남는다. */
  revoked: string[];
  /** 앞으로 실패시킬 철회 호출 수. Infinity 면 늘 실패한다. */
  failRevokes: number;
}

/**
 * Apple 로그인과 토큰 철회의 시험 짝. 바깥을 부르지 않는다.
 * 인가 코드는 `fake-enc:<코드>` 암호문으로 바꾸고, 철회는 부른 암호문을 기억한다.
 */
export function createFakeAppleAuth(): FakeAppleAuth {
  const fake: FakeAppleAuth = {
    revoked: [],
    failRevokes: 0,
    verifyIdentityToken(identityToken) {
      const subject = identityToken.startsWith(FAKE_APPLE_TOKEN_PREFIX)
        ? identityToken.slice(FAKE_APPLE_TOKEN_PREFIX.length)
        : "";
      return Promise.resolve(
        subject ? { ok: true, subject } : { ok: false, reason: "malformed" as const },
      );
    },
    exchangeAuthorizationCode(authorizationCode) {
      return Promise.resolve(`fake-enc:${authorizationCode}`);
    },
    revokeRefreshToken(encrypted) {
      fake.revoked.push(encrypted);
      if (fake.failRevokes > 0) {
        fake.failRevokes -= 1;
        return Promise.reject(new Error("시험 짝: Apple 토큰 철회 실패"));
      }
      return Promise.resolve();
    },
  };
  return fake;
}
