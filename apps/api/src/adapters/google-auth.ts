import { verifyGoogleIdToken, type GoogleAuth, type GoogleJwk } from "../account/google.ts";

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
/** 공개 키를 받는 요청이 늦으면 이 시간 뒤 끊는다. */
export const GOOGLE_TIMEOUT_MS = 5_000;
/** 응답에 Cache-Control max-age 가 없을 때 키 목록을 두는 시간. */
export const JWKS_DEFAULT_TTL_MS = 60 * 60 * 1000;
/**
 * 모르는 kid 로 키 목록을 다시 받는 최소 간격. 마지막으로 받은 뒤 이 시간 안에는 다시 받지 않는다.
 * 틀린 kid 를 단 토큰을 연달아 보내 Google 을 계속 부르게 하는 것을 막는다.
 * 받는 중인 요청은 동시에 들어온 확인이 함께 기다려, 한꺼번에 몰린 토큰도 한 번만 부른다.
 */
export const JWKS_REFETCH_MIN_MS = 5 * 60 * 1000;

export interface GoogleConfig {
  /** 받을 aud. iOS 와 웹 OAuth 클라이언트 ID 둘 다 넣는다. */
  clientIds: readonly string[];
  /** 시험이 로컬 JWKS 서버 주소를 넣는다. 없으면 Google 공개 키 주소다. */
  jwksUrl?: string;
  timeoutMs?: number;
}

const maxAgeMs = (cacheControl: string | null): number | null => {
  const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? "");
  return match?.[1] ? Number(match[1]) * 1000 : null;
};

/** Google ID 토큰 확인. 공개 키 목록은 응답의 max-age 동안 두고, 모르는 kid 면 최소 간격을 지켜 다시 받는다. */
export function createGoogleAuth(config: GoogleConfig): GoogleAuth {
  const jwksUrl = config.jwksUrl ?? GOOGLE_JWKS_URL;
  let cached: { keys: GoogleJwk[]; fetchedAt: number; expiresAt: number } | null = null;
  let inFlight: Promise<GoogleJwk[]> | null = null;

  async function download(now: Date): Promise<GoogleJwk[]> {
    const response = await fetch(jwksUrl, {
      signal: AbortSignal.timeout(config.timeoutMs ?? GOOGLE_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google 공개 키를 받지 못했다: ${response.status}`);
    const body = (await response.json()) as { keys?: GoogleJwk[] };
    const ttl = maxAgeMs(response.headers.get("cache-control")) ?? JWKS_DEFAULT_TTL_MS;
    cached = { keys: body.keys ?? [], fetchedAt: now.getTime(), expiresAt: now.getTime() + ttl };
    return cached.keys;
  }

  function fetchKeys(now: Date): Promise<GoogleJwk[]> {
    inFlight ??= download(now).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    async verifyIdToken(idToken, now) {
      const expected = { clientIds: config.clientIds, now };
      const keys = cached && now.getTime() < cached.expiresAt ? cached.keys : await fetchKeys(now);
      const first = verifyGoogleIdToken(idToken, keys, expected);
      if (first.ok || first.reason !== "unknown_key") return first;
      if (cached && now.getTime() - cached.fetchedAt < JWKS_REFETCH_MIN_MS) return first;
      return verifyGoogleIdToken(idToken, await fetchKeys(now), expected);
    },
  };
}
