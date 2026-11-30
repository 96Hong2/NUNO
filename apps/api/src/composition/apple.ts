import { createAppleAuth } from "../adapters/apple-auth.ts";
import type { AppleAuth } from "../account/apple.ts";

/**
 * API 와 worker 가 같은 환경 변수로 Apple 설정을 연다. 하나라도 빠지면 null 이다.
 * API 는 Apple 로그인 주소가 503 이고, worker 는 계정 삭제 확정 때 철회를 실패로 적는다.
 */
export function appleFromEnv(env: NodeJS.ProcessEnv): AppleAuth | null {
  const {
    APPLE_BUNDLE_ID: bundleId,
    APPLE_TEAM_ID: teamId,
    APPLE_KEY_ID: keyId,
    APPLE_PRIVATE_KEY: privateKey,
    APPLE_TOKEN_ENC_KEY: tokenEncryptionKey,
  } = env;
  return bundleId && teamId && keyId && privateKey && tokenEncryptionKey
    ? createAppleAuth({ bundleId, teamId, keyId, privateKey, tokenEncryptionKey })
    : null;
}
