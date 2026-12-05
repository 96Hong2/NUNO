import { describe, expect, it } from "vitest";
import { releaseConfigErrors } from "./release-config.ts";
import { socialAuthFromEnv } from "./social-auth.ts";

// 기대값은 간편 가입 계획의 결정과 완료 기준에서 가져온다. 환경 변수로 연 검증기 종류가 출시 판정으로 이어지는지 본다.
const RELEASE = {
  NUNO_RELEASE: "1",
  NUNO_STORAGE: "r2",
  NUNO_PUBLIC_API_URL: "https://api.example.com",
};
const KEYS = {
  KAKAO_APP_ID: "1234567",
  GOOGLE_CLIENT_IDS: "ios.apps.googleusercontent.com, web.apps.googleusercontent.com",
};
const api = (env: Record<string, string>, devRoutes: boolean) =>
  releaseConfigErrors(env, {
    role: "api",
    imageCheck: "real",
    ...socialAuthFromEnv(env, devRoutes).kinds,
  });

describe("카카오, Google 검증기 열기", () => {
  it("키가 없고 개발 주소도 꺼져 있으면 둘 다 없고, 출시 설정은 키 누락 오류 둘이다", () => {
    const social = socialAuthFromEnv({}, false);
    expect(social.kakao).toBeNull();
    expect(social.google).toBeNull();
    const errors = api(RELEASE, false);
    expect(errors).toHaveLength(2);
    expect(errors.join("\n")).toContain("KAKAO_APP_ID");
    expect(errors.join("\n")).toContain("GOOGLE_CLIENT_IDS");
  });

  it("키가 있으면 실제 검증기이고 출시 설정 오류가 없다", () => {
    const social = socialAuthFromEnv(KEYS, false);
    expect(social.kinds).toEqual({ kakao: "real", google: "real" });
    expect(api({ ...RELEASE, ...KEYS }, false)).toEqual([]);
  });

  it("개발 주소를 켜면 키가 없어도 가짜 검증기가 있고, 가짜는 접두어 토큰만 dev 신원으로 받는다", async () => {
    const social = socialAuthFromEnv({}, true);
    expect(social.kinds).toEqual({ kakao: "fake", google: "fake" });
    const now = new Date("2036-01-01T00:00:00Z");
    expect(await social.kakao?.verifyAccessToken("dev-kakao:abc-1", now)).toEqual({
      ok: true,
      identity: { provider: "dev", subject: "kakao:abc-1" },
    });
    expect(await social.google?.verifyIdToken("dev-google:abc-1", now)).toEqual({
      ok: true,
      identity: { provider: "dev", subject: "google:abc-1" },
    });
    expect(await social.kakao?.verifyAccessToken("real-looking-token", now)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await social.google?.verifyIdToken("dev-kakao:abc-1", now)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });
});
