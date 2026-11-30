import { reportOutcomeOf, reportPayload, type ReportDraft, type ReportOutcome } from "@nuno/safety";
import { apiRequest } from "../adapters/api-client";
import { forgetSession, sessionToken } from "./account";

/** 서버 이름을 정하지 않은 사용자의 「차단 목록」 줄 이름. */
export const UNNAMED_USER = "이름을 정하지 않은 사용자";

/** 「차단 목록」 한 줄. 이름은 서버 이름이고, 정하지 않았으면 null 이다. */
export interface BlockedUser {
  userId: string;
  name: string | null;
}

/** 내가 차단한 사람. 가입 전이거나 서버를 읽지 못하면 null 이다. */
export async function loadBlocks(): Promise<BlockedUser[] | null> {
  const token = await sessionToken();
  if (!token) return null;
  const result = await apiRequest<{ blocks: BlockedUser[] }>("/v1/blocks", { token });
  return result.ok ? result.data.blocks : null;
}

/** 「차단 해제」. 서버가 받으면 true 다. */
export async function unblockUser(userId: string): Promise<boolean> {
  const token = await sessionToken();
  if (!token) return false;
  const result = await apiRequest(`/v1/blocks/${encodeURIComponent(userId)}/remove`, {
    method: "POST",
    token,
  });
  return result.ok;
}

/** 「신고 보내기」: 완성 룩 결과 하나를 신고한다. 가입 전이면 보내지 않고 실패다. */
export async function sendResultReport(
  resultId: string,
  draft: ReportDraft,
): Promise<ReportOutcome> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest("/v1/reports", {
    method: "POST",
    token,
    body: { targetKind: "generation_result", targetId: resultId, ...reportPayload(draft) },
  });
  if (!result.ok && result.status === 401) await forgetSession();
  return reportOutcomeOf(result.ok, result.ok ? null : result.error);
}
