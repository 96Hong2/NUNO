import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createKakaoAuth } from "./kakao-auth.ts";
import { startKakaoStandIn, type KakaoStandIn } from "./social-auth-stand-ins.ts";

// 기대값은 카카오 로그인 계획의 완료 기준에서 가져온다. 실제 어댑터가 로컬 HTTP 대역을 진짜로 부른다.
const APP_ID = "1234567";
const NOW = new Date("2036-01-01T00:00:00Z");
let kakao: KakaoStandIn;

beforeAll(async () => {
  kakao = await startKakaoStandIn();
});
afterAll(async () => {
  await kakao.close();
});

const auth = (timeoutMs?: number) =>
  createKakaoAuth({ appId: APP_ID, apiUrl: kakao.url, timeoutMs });

describe("카카오 액세스 토큰 확인", () => {
  it("토큰의 앱 ID 가 우리 앱이면 회원번호를 kakao 신원으로 준다", async () => {
    expect(await auth().verifyAccessToken(kakao.token(3141592653, APP_ID), NOW)).toEqual({
      ok: true,
      identity: { provider: "kakao", subject: "3141592653" },
    });
  });

  it("다른 앱에서 받은 토큰은 받지 않는다", async () => {
    expect(await auth().verifyAccessToken(kakao.token(3141592653, "7654321"), NOW)).toEqual({
      ok: false,
      reason: "wrong_app",
    });
  });

  it("카카오가 만료나 없는 토큰으로 401 을 주면 받지 않는다", async () => {
    expect(await auth().verifyAccessToken(kakao.expiredToken, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("카카오가 500 을 주거나 시간 한도 안에 답하지 않으면 던진다", async () => {
    await expect(auth().verifyAccessToken(kakao.failingToken, NOW)).rejects.toThrow("500");
    await expect(auth(200).verifyAccessToken(kakao.hangingToken, NOW)).rejects.toThrow();
  });

  it("머리글에 넣을 수 없는 글자(한글, 줄바꿈, 공백)가 든 토큰은 던지지 않고 틀린 토큰으로 받지 않는다", async () => {
    for (const token of ["가", "a\r\nb", "a b"]) {
      expect(await auth().verifyAccessToken(token, NOW)).toEqual({ ok: false, reason: "invalid" });
    }
  });
});
