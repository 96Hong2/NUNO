import type { SqlExecutor } from "@nuno/device-db";
import { normalizeDisplayName } from "../domain";
import { saveDisplayName } from "./profile-store";
import { saveProfileEdit, validateProfileEdit, type ProfileEdit } from "./profile-details-store";

/** 닉네임을 다른 사람이 쓰는지 묻는 포트. 서버가 있는 빌드는 서버 주소가, 없는 빌드는 앱의 가짜 어댑터가 답한다. */
export interface NicknameAvailability {
  isAvailable(nickname: string): Promise<boolean>;
}

/** 서버 계정의 닉네임을 저장하고 읽는 포트. 서버에 닿지 못하면 던진다. */
export interface ServerNickname {
  /** 다른 사람이 먼저 가져갔으면 "taken" 이다 */
  save(nickname: string): Promise<"saved" | "taken">;
  /** 서버 계정에 저장된 닉네임. 없으면 null */
  read(): Promise<string | null>;
}

export type NicknameCheck =
  | { kind: "invalid" }
  | { kind: "taken"; nickname: string }
  | { kind: "available"; nickname: string };

/** 「중복 확인」. 이름 규칙(1~20자)에 맞지 않으면 포트를 부르지 않는다. */
export async function checkNickname(
  port: NicknameAvailability,
  value: string,
): Promise<NicknameCheck> {
  const nickname = normalizeDisplayName(value);
  if (nickname === null) return { kind: "invalid" };
  return (await port.isAvailable(nickname))
    ? { kind: "available", nickname }
    : { kind: "taken", nickname };
}

export type NicknameSave = "saved" | "taken";

/**
 * 닉네임 화면 「다음」. 서버 계정이 있으면 서버에 먼저 저장하고, 성공했을 때만 마이 프로필 이름에 적는다.
 * 그래야 서버 닉네임과 마이 이름이 어긋나지 않는다. server 가 null 이면 기기에만 적는다.
 */
export async function saveNickname(
  db: SqlExecutor,
  server: ServerNickname | null,
  value: string,
): Promise<NicknameSave> {
  const nickname = normalizeDisplayName(value);
  if (nickname !== null && server && (await server.save(nickname)) === "taken") return "taken";
  await saveDisplayName(db, value);
  return "saved";
}

/**
 * 「프로필 편집」 의 「저장」. 이름, 소개, 링크를 먼저 검사해, 받을 수 없는 값이면 서버를 부르기 전에 던진다.
 * 서버 계정이 있으면 서버 닉네임과 비교해 다를 때만 서버에 먼저 저장한다.
 * 다른 계정으로 로그인해 서버 닉네임이 마이 이름과 다른 경우도 이 저장으로 맞춰진다.
 * 서버 닉네임을 읽지 못하면 기기 이름과 비교한다. 그래서 소개와 링크만 고칠 때는 서버에 닿지 못해도 저장된다.
 */
export async function saveProfileEditWithNickname(
  db: SqlExecutor,
  server: ServerNickname | null,
  edit: ProfileEdit,
): Promise<NicknameSave> {
  const nickname = validateProfileEdit(edit).displayName;
  if (server) {
    const current = await currentNickname(db, server);
    if (current !== nickname && (await server.save(nickname)) === "taken") return "taken";
  }
  await saveProfileEdit(db, edit);
  return "saved";
}

async function currentNickname(db: SqlExecutor, server: ServerNickname): Promise<string | null> {
  try {
    return await server.read();
  } catch {
    const row = await db.get<{ display_name: string | null }>(
      "SELECT display_name FROM profile WHERE id = 1",
    );
    return row?.display_name ?? null;
  }
}
