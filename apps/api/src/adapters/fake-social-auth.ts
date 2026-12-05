import type { GoogleAuth } from "../account/google.ts";
import type { KakaoAuth } from "../account/kakao.ts";
import type { SocialCheck } from "../account/social.ts";

/** 개발 서버와 e2e 의 가짜 간편 가입 토큰 꼴. `dev-kakao:<subject>`, `dev-google:<subject>` 다. */
export const DEV_KAKAO_TOKEN_PREFIX = "dev-kakao:";
export const DEV_GOOGLE_TOKEN_PREFIX = "dev-google:";

const SUBJECT = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * 접두어 토큰을 `dev` 신원으로 바꾼다. 실제 공급자 이름으로는 저장하지 않는다.
 * subject 는 `kakao:<subject>` 꼴이다. 개발 전용 로그인(`/v1/dev/login`)은 이 꼴을 400 으로 막아 둘이 겹치지 않는다.
 */
function devCheck(token: string, prefix: string, kind: "kakao" | "google"): SocialCheck | null {
  if (!token.startsWith(prefix)) return null;
  const subject = token.slice(prefix.length);
  if (!SUBJECT.test(subject)) return { ok: false, reason: "malformed" };
  return { ok: true, identity: { provider: "dev", subject: `${kind}:${subject}` } };
}

const NOT_DEV: SocialCheck = { ok: false, reason: "invalid" };

/**
 * 가짜 카카오 확인. NUNO_DEV_ROUTES=1 일 때만 composition 이 꽂는다.
 * 접두어 토큰만 받고, 다른 토큰은 실제 어댑터가 있으면 그쪽으로 넘긴다.
 */
export function createDevKakaoAuth(real: KakaoAuth | null): KakaoAuth {
  return {
    verifyAccessToken(accessToken, now) {
      const dev = devCheck(accessToken, DEV_KAKAO_TOKEN_PREFIX, "kakao");
      if (dev) return Promise.resolve(dev);
      return real ? real.verifyAccessToken(accessToken, now) : Promise.resolve(NOT_DEV);
    },
  };
}

/** 가짜 Google 확인. 꽂는 조건과 넘기는 규칙은 카카오와 같다. */
export function createDevGoogleAuth(real: GoogleAuth | null): GoogleAuth {
  return {
    verifyIdToken(idToken, now) {
      const dev = devCheck(idToken, DEV_GOOGLE_TOKEN_PREFIX, "google");
      if (dev) return Promise.resolve(dev);
      return real ? real.verifyIdToken(idToken, now) : Promise.resolve(NOT_DEV);
    },
  };
}
