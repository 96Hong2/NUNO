import type { SocialCheck } from "./social.ts";

/**
 * 카카오 액세스 토큰을 확인한다. 구현은 `adapters/kakao-auth.ts` 다.
 * 토큰이 틀리면 ok false, 카카오에 닿지 못하면 던진다.
 * 설정 환경 변수가 없고 개발 주소도 꺼져 있으면 composition 이 넘기지 않고, 주소는 503 이다.
 */
export interface KakaoAuth {
  verifyAccessToken(accessToken: string, now: Date): Promise<SocialCheck>;
}

/** 카카오 `access_token_info` 응답에서 쓰는 칸. */
export interface KakaoTokenInfo {
  id?: unknown;
  app_id?: unknown;
}

/**
 * `access_token_info` 응답을 판정한다. 토큰의 앱 ID 가 우리 앱이어야 하고, 회원번호를 subject 로 쓴다.
 * 다른 앱에서 받은 토큰을 들고 와도 같은 사용자로 들어오지 못하게 앱 ID 를 꼭 본다.
 */
export function checkKakaoTokenInfo(info: KakaoTokenInfo, appId: string): SocialCheck {
  const tokenAppId =
    typeof info.app_id === "number" || typeof info.app_id === "string" ? String(info.app_id) : "";
  if (tokenAppId === "" || tokenAppId !== appId) return { ok: false, reason: "wrong_app" };
  const id = info.id;
  const numeric = typeof id === "number" && Number.isSafeInteger(id) && id > 0;
  if (!numeric && (typeof id !== "string" || !/^\d+$/.test(id))) {
    return { ok: false, reason: "malformed" };
  }
  return { ok: true, identity: { provider: "kakao", subject: String(id) } };
}
