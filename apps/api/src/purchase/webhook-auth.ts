import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** HMAC 서명의 시각과 서버 시각 차 상한(초). 넘으면 다시 보낸 옛 요청으로 본다. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export interface WebhookSecrets {
  /** RevenueCat 대시보드에 적은 Authorization 머리글 값. */
  authorization: string;
  /** HMAC 서명 비밀. 설정하지 않았으면 서명을 보지 않는다. */
  hmacSecret?: string;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** 길이가 달라도 같은 시간이 걸리게 양쪽의 SHA-256 을 비교한다. */
function sameText(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * 웹훅 요청이 RevenueCat 에서 왔는지 본다. Authorization 이 맞아야 하고,
 * HMAC 비밀이 있으면 `t=<초>,v1=<hex>` 서명이 원문 바이트로 맞고 시각 차가 상한 안이어야 한다.
 */
export function verifyWebhook(
  secrets: WebhookSecrets,
  authorization: string | undefined,
  signature: string | undefined,
  rawBody: Uint8Array,
  now: Date,
): boolean {
  if (!authorization || !sameText(authorization, secrets.authorization)) return false;
  if (!secrets.hmacSecret) return true;
  if (!signature) return false;
  const parts = signature.split(",").map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3));
  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS)
    return false;
  const expected = createHmac("sha256", secrets.hmacSecret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");
  return signatures.some((value) => sameText(value.toLowerCase(), expected));
}
