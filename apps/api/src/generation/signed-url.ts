import { createHmac, timingSafeEqual } from "node:crypto";

/** 결과 보기 주소가 살아 있는 초. */
export const RESULT_URL_TTL_SECONDS = 10 * 60;

/**
 * 저장소가 받는 키 꼴. 「gen30/」, 「u/」, 「job-in/」, 「preset/」 아래, 영문, 숫자, `_`, `-`, `.` 조각만 받는다.
 * 「preset/」 은 프리셋 트윈 기본 사진(생성 입력)이다.
 */
const KEY = /^(gen30|u|job-in|preset)(\/[A-Za-z0-9_.-]+)+$/;
/** 서명 주소로 내보내는 키 꼴. 생성 입력 사진(`job-in/`, `preset/`)은 앱에 내보내지 않는다. */
const RESULT_KEY = /^(gen30|u)\//;

const noDotParts = (key: string) => !key.split("/").some((part) => part === "." || part === "..");

/** 상위 폴더로 나가거나 절대 경로가 될 수 있는 키는 받지 않는다. */
export function isSafeKey(key: string): boolean {
  return KEY.test(key) && noDotParts(key);
}

/** 서명 주소로 내보낼 수 있는 키인지. 두 저장 어댑터가 같은 규칙을 쓴다. */
export const isResultKey = (key: string): boolean => isSafeKey(key) && RESULT_KEY.test(key);

/**
 * 서명 주소의 끝 시각(초). `now` 에서 {@link RESULT_URL_TTL_SECONDS} 뒤이고, `notAfter` 가 더 이르면 그 시각이다.
 * 보관 기한 직전에 받은 주소가 기한 뒤에 열리지 않는다.
 */
export function signedUrlExpiry(now: Date, notAfter?: Date): number {
  const ttlEnd = Math.floor(now.getTime() / 1000) + RESULT_URL_TTL_SECONDS;
  return notAfter ? Math.min(ttlEnd, Math.floor(notAfter.getTime() / 1000)) : ttlEnd;
}

const signature = (secret: string, key: string, exp: number) =>
  createHmac("sha256", secret).update(`${key}\n${exp}`).digest("base64url");

/**
 * 서명 주소에 1초 넘게 남는 기한을 줄 수 있는지. S3 쿼리 서명은 1초 이상이어야 하므로
 * 보관 기한이 1초도 남지 않은 결과는 두 저장소 모두 주소를 주지 않고 기한이 지난 것으로 본다.
 */
export function hasSignableTime(now: Date, notAfter?: Date): boolean {
  return signedUrlExpiry(now, notAfter) * 1000 - now.getTime() >= 1000;
}

/**
 * `/v1/files/<키>?exp=<초>&sig=<HMAC-SHA256>` 주소를 만든다.
 * 기한은 {@link signedUrlExpiry} 로 정한다.
 */
export function signFileUrl(
  baseUrl: string,
  secret: string,
  key: string,
  now: Date,
  notAfter?: Date,
): { url: string; expiresAt: string } {
  if (!isResultKey(key)) throw new Error(`결과 파일 키 꼴이 아니다: ${key}`);
  const exp = signedUrlExpiry(now, notAfter);
  const url = `${baseUrl.replace(/\/$/, "")}/v1/files/${key}?exp=${exp}&sig=${signature(secret, key, exp)}`;
  return { url, expiresAt: new Date(exp * 1000).toISOString() };
}

/** 키 꼴, 기한, 서명이 모두 맞아야 참이다. */
export function verifyFileUrl(
  secret: string,
  key: string,
  exp: string | undefined,
  sig: string | undefined,
  now: Date,
): boolean {
  if (!isResultKey(key) || !exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  const seconds = Number(exp);
  if (seconds * 1000 <= now.getTime()) return false;
  const expected = Buffer.from(signature(secret, key, seconds));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
