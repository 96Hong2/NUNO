import { apiRequest } from "../adapters/api-client";
import { sessionToken } from "./account";

/** 서버 이름을 정하지 않은 사용자의 「차단 목록」 줄 이름. */
export const UNNAMED_USER = "이름을 정하지 않은 사용자";

/** 「차단 목록」 한 줄. 이름은 서버 이름이고, 정하지 않았으면 null 이다. */
export interface BlockedUser {
  userId: string;
  name: string | null;
  blockedAt: string;
}

/** 내가 차단한 사람. 가입 전이거나 서버를 읽지 못하면 null 이다. */
export async function loadBlocks(): Promise<BlockedUser[] | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ blocks: BlockedUser[] }>("/v1/blocks", { token });
  return result.ok ? result.data.blocks : null;
}

/** 「차단 풀기」. 서버가 받으면 true 다. */
export async function unblockUser(userId: string): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest(`/v1/blocks/${encodeURIComponent(userId)}/remove`, {
    method: "POST",
    token,
  });
  return result.ok;
}
