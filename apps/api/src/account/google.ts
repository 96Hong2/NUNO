import { createPublicKey, verify, type webcrypto } from "node:crypto";
import type { SocialCheck } from "./social.ts";

/** Google ID 토큰의 발급자. Google 은 두 꼴을 함께 쓴다. */
export const GOOGLE_ISSUERS: readonly string[] = [
  "accounts.google.com",
  "https://accounts.google.com",
];

/** Google 공개 키 목록(JWKS)의 키 하나. RSA 키만 쓴다. */
export interface GoogleJwk extends webcrypto.JsonWebKey {
  kid: string;
  kty: string;
}

/**
 * Google ID 토큰을 확인한다. 구현은 `adapters/google-auth.ts` 다.
 * 토큰이 틀리면 ok false, 공개 키를 받지 못하면 던진다.
 * 설정 환경 변수가 없고 개발 주소도 꺼져 있으면 composition 이 넘기지 않고, 주소는 503 이다.
 */
export interface GoogleAuth {
  verifyIdToken(idToken: string, now: Date): Promise<SocialCheck>;
}

const decodePart = (part: string): unknown => {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Google ID 토큰(JWT)을 확인한다. 바깥을 부르지 않는 순수 함수다.
 * 서명은 RS256 만 받는다(헤더의 alg 를 따르지 않는다). iss, aud(클라이언트 ID 가운데 하나), exp 를 본다.
 */
export function verifyGoogleIdToken(
  idToken: string,
  keys: readonly GoogleJwk[],
  expected: { clientIds: readonly string[]; now: Date },
): SocialCheck {
  const parts = idToken.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [headerPart = "", payloadPart = "", signaturePart = ""] = parts;
  const header = decodePart(headerPart);
  const payload = decodePart(payloadPart);
  if (!isRecord(header) || !isRecord(payload)) return { ok: false, reason: "malformed" };
  if (header.alg !== "RS256") return { ok: false, reason: "bad_signature" };

  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return { ok: false, reason: "unknown_key" };
  const valid = verify(
    "sha256",
    Buffer.from(`${headerPart}.${payloadPart}`),
    createPublicKey({ key: jwk, format: "jwk" }),
    Buffer.from(signaturePart, "base64url"),
  );
  if (!valid) return { ok: false, reason: "bad_signature" };

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const audienceOk = audiences.some(
    (aud) => typeof aud === "string" && expected.clientIds.includes(aud),
  );
  if (typeof payload.iss !== "string" || !GOOGLE_ISSUERS.includes(payload.iss) || !audienceOk) {
    return { ok: false, reason: "bad_claims" };
  }
  if (typeof payload.sub !== "string" || payload.sub === "") {
    return { ok: false, reason: "bad_claims" };
  }
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= expected.now.getTime()) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, identity: { provider: "google", subject: payload.sub } };
}
