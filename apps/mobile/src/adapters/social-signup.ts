import { apiRequest } from "./api-client";

export type SocialProvider = "kakao" | "google";

export type SocialSignIn =
  | { kind: "signedIn"; token: string; deletionCancelled: boolean }
  | { kind: "unreachable" }
  | { kind: "accountDeleted" }
  | { kind: "failed" };

/** 서버가 응답하지 않을 때 기다리는 한도. 넘으면 서버에 닿지 못한 것으로 본다 */
const SIGN_IN_TIMEOUT_MS = 10_000;

/**
 * 간편 가입 시험 로그인. 카카오와 Google SDK 를 부르지 않고 시험 토큰 `dev-kakao:<subject>`,
 * `dev-google:<subject>` 를 서버 로그인 주소에 보내 세션을 받는다. 서버는 개발 주소가 켜져 있을 때만 이 토큰을 받는다.
 * 실제 SDK 를 붙일 때는 이 함수가 SDK 의 카카오 액세스 토큰, Google ID 토큰을 보내게 바꾼다.
 */
export async function socialSignIn(
  provider: SocialProvider,
  subject: string,
): Promise<SocialSignIn> {
  const result =
    provider === "kakao"
      ? await apiRequest<{ token: string; deletionCancelled?: boolean }>("/v1/auth/kakao", {
          method: "POST",
          body: { accessToken: `dev-kakao:${subject}` },
          timeoutMs: SIGN_IN_TIMEOUT_MS,
        })
      : await apiRequest<{ token: string; deletionCancelled?: boolean }>("/v1/auth/google", {
          method: "POST",
          body: { idToken: `dev-google:${subject}` },
          timeoutMs: SIGN_IN_TIMEOUT_MS,
        });
  if (result.ok) {
    return {
      kind: "signedIn",
      token: result.data.token,
      deletionCancelled: result.data.deletionCancelled === true,
    };
  }
  if (result.error === "network") return { kind: "unreachable" };
  return result.error === "account_deleted" ? { kind: "accountDeleted" } : { kind: "failed" };
}
