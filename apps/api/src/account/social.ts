import type { IdentityProvider } from "./session.ts";

/** 검증을 거친 로그인 신원. provider 와 subject 를 그대로 `signIn` 에 넘긴다. */
export interface VerifiedIdentity {
  provider: IdentityProvider;
  subject: string;
}

/** 카카오, Google 토큰 확인 결과. 토큰이 틀리면 ok false 이고, 공급자에 닿지 못하면 확인 함수가 던진다. */
export type SocialCheck =
  | { ok: true; identity: VerifiedIdentity }
  | {
      ok: false;
      reason:
        | "invalid"
        | "wrong_app"
        | "malformed"
        | "unknown_key"
        | "bad_signature"
        | "bad_claims"
        | "expired";
    };
