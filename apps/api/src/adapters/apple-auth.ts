import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";
import {
  APPLE_ISSUER,
  verifyAppleIdentityToken,
  type AppleAuth,
  type AppleJwk,
} from "../account/apple.ts";

const JWKS_URL = "https://appleid.apple.com/auth/keys";
const TOKEN_URL = "https://appleid.apple.com/auth/token";
const REVOKE_URL = "https://appleid.apple.com/auth/revoke";
/** Apple 공개 키 목록을 두는 시간. */
export const JWKS_TTL_MS = 60 * 60 * 1000;
/**
 * 모르는 kid 로 키 목록을 다시 받는 최소 간격. 마지막으로 받은 뒤 이 시간 안에는 다시 받지 않는다.
 * 틀린 kid 를 단 토큰을 연달아 보내 Apple 을 계속 부르게 하는 것을 막는다.
 * 받는 중인 요청은 동시에 들어온 확인이 함께 기다려, 한꺼번에 몰린 토큰도 한 번만 부른다.
 */
export const JWKS_REFETCH_MIN_MS = 5 * 60 * 1000;
/** 공개 키를 받는 요청이 늦으면 이 시간 뒤 끊는다. */
export const APPLE_TIMEOUT_MS = 5_000;
/** client secret 은 짧게 쓰고 버린다. Apple 상한은 6개월이다. */
const CLIENT_SECRET_SECONDS = 5 * 60;

export interface AppleConfig {
  bundleId: string;
  teamId: string;
  keyId: string;
  /** .p8 키 PEM 원문 */
  privateKey: string;
  /** refresh token 암호화 키(base64, 32바이트) */
  tokenEncryptionKey: string;
  /** 시험이 로컬 JWKS 서버 주소를 넣는다. 없으면 Apple 공개 키 주소다. */
  jwksUrl?: string;
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** AES-256-GCM. 저장 글은 `v1.<iv>.<tag>.<암호문>` 이고 조각은 모두 base64url 이다. */
export function encryptRefreshToken(token: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", b64url(iv), b64url(cipher.getAuthTag()), b64url(encrypted)].join(".");
}

/** `encryptRefreshToken` 의 반대. 꼴이 틀리거나 인증 태그가 맞지 않으면 던진다. */
export function decryptRefreshToken(stored: string, key: Buffer): string {
  const [version, iv, tag, encrypted, ...rest] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted || rest.length > 0) {
    throw new Error("Apple refresh token 암호문 꼴이 아니다");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Apple 이 요구하는 ES256 client secret(JWT). */
function clientSecret(config: AppleConfig, key: KeyObject, now: Date): string {
  const issuedAt = Math.floor(now.getTime() / 1000);
  const header = b64url(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const payload = b64url(
    JSON.stringify({
      iss: config.teamId,
      iat: issuedAt,
      exp: issuedAt + CLIENT_SECRET_SECONDS,
      aud: APPLE_ISSUER,
      sub: config.bundleId,
    }),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(signature)}`;
}

/** Apple 로그인 바깥 일: 공개 키 받기, 인가 코드 교환, refresh token 암호화와 철회. */
export function createAppleAuth(config: AppleConfig): AppleAuth {
  const encryptionKey = Buffer.from(config.tokenEncryptionKey, "base64");
  if (encryptionKey.length !== 32) {
    throw new Error("APPLE_TOKEN_ENC_KEY 는 base64 로 쓴 32바이트여야 한다");
  }
  // 환경 변수에 줄바꿈을 \n 글자로 넣은 PEM 도 받는다.
  const privateKey = createPrivateKey(config.privateKey.replace(/\\n/g, "\n"));

  const jwksUrl = config.jwksUrl ?? JWKS_URL;
  let cached: { keys: AppleJwk[]; fetchedAt: number } | null = null;
  let inFlight: Promise<AppleJwk[]> | null = null;

  async function download(now: Date): Promise<AppleJwk[]> {
    const response = await fetch(jwksUrl, { signal: AbortSignal.timeout(APPLE_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Apple 공개 키를 받지 못했다: ${response.status}`);
    const body = (await response.json()) as { keys?: AppleJwk[] };
    cached = { keys: body.keys ?? [], fetchedAt: now.getTime() };
    return cached.keys;
  }

  function fetchKeys(now: Date): Promise<AppleJwk[]> {
    inFlight ??= download(now).finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  return {
    async verifyIdentityToken(identityToken, rawNonce, now) {
      const expected = { bundleId: config.bundleId, rawNonce, now };
      const fresh = cached && now.getTime() - cached.fetchedAt < JWKS_TTL_MS;
      const keys = fresh && cached ? cached.keys : await fetchKeys(now);
      const first = verifyAppleIdentityToken(identityToken, keys, expected);
      if (first.ok || first.reason !== "unknown_key") return first;
      if (cached && now.getTime() - cached.fetchedAt < JWKS_REFETCH_MIN_MS) return first;
      return verifyAppleIdentityToken(identityToken, await fetchKeys(now), expected);
    },

    async exchangeAuthorizationCode(authorizationCode, now) {
      const response = await fetch(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.bundleId,
          client_secret: clientSecret(config, privateKey, now),
          code: authorizationCode,
          grant_type: "authorization_code",
        }),
      });
      if (!response.ok) throw new Error(`Apple 인가 코드 교환 실패: ${response.status}`);
      const body = (await response.json()) as { refresh_token?: string };
      if (!body.refresh_token) throw new Error("Apple 응답에 refresh_token 이 없다");
      return encryptRefreshToken(body.refresh_token, encryptionKey);
    },

    async revokeRefreshToken(encrypted, now) {
      const response = await fetch(REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: config.bundleId,
          client_secret: clientSecret(config, privateKey, now),
          token: decryptRefreshToken(encrypted, encryptionKey),
          token_type_hint: "refresh_token",
        }),
      });
      if (!response.ok) throw new Error(`Apple 토큰 철회 실패: ${response.status}`);
    },
  };
}
