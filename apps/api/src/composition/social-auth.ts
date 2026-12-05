import type { GoogleAuth } from "../account/google.ts";
import type { KakaoAuth } from "../account/kakao.ts";
import { createDevGoogleAuth, createDevKakaoAuth } from "../adapters/fake-social-auth.ts";
import { createGoogleAuth } from "../adapters/google-auth.ts";
import { createKakaoAuth } from "../adapters/kakao-auth.ts";
import type { SocialAuthKind } from "./release-config.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface SocialAuth {
  kakao: KakaoAuth | null;
  google: GoogleAuth | null;
  /** 출시 설정 판정에 넘기는 꽂은 검증기 종류. */
  kinds: { kakao: SocialAuthKind; google: SocialAuthKind };
}

/**
 * 카카오, Google 검증기를 환경 변수로 연다. 키가 없으면 실제 어댑터가 없다.
 * 개발 주소를 켜면 가짜를 앞에 둔다. 가짜는 접두어 토큰만 받고 나머지는 실제 어댑터로 넘긴다.
 * 둘 다 없으면 null 이라 그 주소가 503 이다.
 */
export function socialAuthFromEnv(env: Env, devRoutes: boolean): SocialAuth {
  const appId = (env.KAKAO_APP_ID ?? "").trim();
  const clientIds = (env.GOOGLE_CLIENT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  const realKakao = appId ? createKakaoAuth({ appId }) : null;
  const realGoogle = clientIds.length > 0 ? createGoogleAuth({ clientIds }) : null;
  const kind = (real: unknown): SocialAuthKind => (devRoutes ? "fake" : real ? "real" : "none");
  return {
    kakao: devRoutes ? createDevKakaoAuth(realKakao) : realKakao,
    google: devRoutes ? createDevGoogleAuth(realGoogle) : realGoogle,
    kinds: { kakao: kind(realKakao), google: kind(realGoogle) },
  };
}
