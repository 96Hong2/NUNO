import { checkKakaoTokenInfo, type KakaoAuth, type KakaoTokenInfo } from "../account/kakao.ts";

const KAKAO_API_URL = "https://kapi.kakao.com";
/** 카카오가 늦으면 이 시간 뒤 끊는다. 로그인 요청이 오래 붙잡히지 않게 한다. */
export const KAKAO_TIMEOUT_MS = 5_000;

/**
 * 머리글에 그대로 넣을 수 있는 토큰 꼴(공백 없는 ASCII). 한글이나 줄바꿈이 든 토큰은 fetch 가 보내기 전에 던지므로,
 * 카카오를 부르지 않고 틀린 토큰으로 돌려 공급자 장애(502)로 잡히지 않게 한다.
 */
const HEADER_SAFE_TOKEN = /^[\x21-\x7e]+$/;

export interface KakaoConfig {
  /** 카카오 디벨로퍼스의 앱 ID(숫자). 토큰의 app_id 와 대조한다. */
  appId: string;
  /** 시험이 로컬 HTTP 대역 주소를 넣는다. 없으면 카카오 API 주소다. */
  apiUrl?: string;
  timeoutMs?: number;
}

/**
 * 카카오 액세스 토큰 확인. `GET /v1/user/access_token_info` 로 토큰의 앱 ID 와 회원번호를 받는다.
 * 카카오가 401, 400 을 주면 만료되었거나 틀린 토큰이고, 그 밖의 실패는 던진다.
 */
export function createKakaoAuth(config: KakaoConfig): KakaoAuth {
  const url = `${config.apiUrl ?? KAKAO_API_URL}/v1/user/access_token_info`;
  return {
    async verifyAccessToken(accessToken) {
      if (!HEADER_SAFE_TOKEN.test(accessToken)) return { ok: false, reason: "invalid" };
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(config.timeoutMs ?? KAKAO_TIMEOUT_MS),
      });
      if (response.status === 400 || response.status === 401) {
        await response.body?.cancel();
        return { ok: false, reason: "invalid" };
      }
      if (!response.ok) throw new Error(`카카오 토큰 정보를 받지 못했다: ${response.status}`);
      return checkKakaoTokenInfo((await response.json()) as KakaoTokenInfo, config.appId);
    },
  };
}
