import type { SqlClient } from "../db/sql-client.ts";

/** 닉네임 글자 수 상한. 앞뒤 공백을 뺀 뒤 센다. 화면 닉네임 칸과 같다. */
export const NICKNAME_MAX_LENGTH = 20;

/** 앞뒤 공백을 빼고 1~20자면 그 값, 아니면 null. 글자 수는 코드 포인트로 센다(DB 의 char_length 와 같다). */
export function normalizeNickname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const length = [...trimmed].length;
  return length >= 1 && length <= NICKNAME_MAX_LENGTH ? trimmed : null;
}

/** 다른 사용자가 쓰지 않는 닉네임인지. 대소문자와 앞뒤 공백은 같은 것으로 보고, 자기 닉네임은 쓸 수 있다. */
export async function nicknameAvailable(db: SqlClient, userId: string, nickname: string) {
  const [row] = await db.query<{ available: boolean }>(
    "SELECT nuno_nickname_available($1, $2) AS available",
    [userId, nickname],
  );
  return row?.available === true;
}

/** 닉네임을 저장한다. 그 순간 다른 사용자가 먼저 가져갔으면 false 다. */
export async function saveNickname(db: SqlClient, userId: string, nickname: string) {
  const [row] = await db.query<{ saved: boolean }>("SELECT nuno_set_nickname($1, $2) AS saved", [
    userId,
    nickname,
  ]);
  return row?.saved === true;
}

/** 저장한 닉네임. 아직 없으면 null. */
export async function readNickname(db: SqlClient, userId: string): Promise<string | null> {
  const [row] = await db.query<{ nickname: string | null }>(
    "SELECT nuno_user_nickname($1) AS nickname",
    [userId],
  );
  return row?.nickname ?? null;
}
