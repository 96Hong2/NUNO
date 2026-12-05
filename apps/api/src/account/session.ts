import { createHash, randomBytes } from "node:crypto";
import type { SqlClient } from "../db/sql-client.ts";

/** 세션 토큰이 살아 있는 날 수. 다 지나면 다시 로그인한다. */
export const SESSION_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 로그인 신원을 낸 곳. `dev` 는 개발 전용 로그인과 가짜 간편 가입이라 실제 공급자 신원과 섞이지 않는다. */
export type IdentityProvider = "apple" | "kakao" | "google" | "dev";

export interface SignedIn {
  token: string;
  userId: string;
  created: boolean;
  /** 이 로그인으로 삭제 대기 중이던 계정의 삭제를 취소했다. 앱은 「계정 삭제를 취소했어요」 를 띄운다. */
  deletionCancelled: boolean;
}

/** 삭제 기한이 지났거나 확정을 시작한 계정. 세션을 만들지 않는다. */
export const ACCOUNT_DELETED = "account_deleted";

/** DB 에는 토큰 원문 대신 이 값을 둔다. */
export function hashSessionToken(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}

/**
 * 신원으로 사용자를 찾거나 만들고 새 세션 토큰을 낸다. 토큰 원문은 응답으로만 나간다.
 * 삭제 기한 안의 계정이면 삭제를 취소하고, 기한이 지났거나 확정을 시작한 계정이면 `ACCOUNT_DELETED` 다.
 */
export async function signIn(
  db: SqlClient,
  provider: IdentityProvider,
  subject: string,
  now: Date,
): Promise<SignedIn | typeof ACCOUNT_DELETED> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
  const [row] = await db.query<{
    user_id: string;
    created: boolean;
    deletion_cancelled: boolean;
    account_deleted: boolean;
  }>(
    // 시험 계정은 개발 DB 와 시험 DB 에만 권한이 있는 함수로 들어간다(판 21).
    provider === "dev"
      ? "SELECT user_id, created, deletion_cancelled, account_deleted FROM nuno_dev_sign_in($1, $2, $3, $4)"
      : "SELECT user_id, created, deletion_cancelled, account_deleted FROM nuno_sign_in($5, $1, $2, $3, $4)",
    provider === "dev"
      ? [subject, hashSessionToken(token), expiresAt, now]
      : [subject, hashSessionToken(token), expiresAt, now, provider],
  );
  if (!row) throw new Error("로그인 함수가 행을 주지 않았다");
  if (row.account_deleted) return ACCOUNT_DELETED;
  return {
    token,
    userId: row.user_id,
    created: row.created,
    deletionCancelled: row.deletion_cancelled,
  };
}

/** 살아 있는 세션의 사용자 ID. 만료, 철회, 정지 계정이면 null. */
export async function sessionUser(
  db: SqlClient,
  tokenHash: Buffer,
  now: Date,
): Promise<string | null> {
  const [row] = await db.query<{ user_id: string | null }>(
    "SELECT nuno_session_user($1, $2) AS user_id",
    [tokenHash, now],
  );
  return row?.user_id ?? null;
}
