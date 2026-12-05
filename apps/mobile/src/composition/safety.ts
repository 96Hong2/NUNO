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

/** 게시물과 댓글 「신고」. 대상이 닫혔으면 서버가 404 이고 실패로 본다. 가입 전이면 보내지 않는다 */
export async function sendFeedReport(
  targetKind: "post" | "comment",
  targetId: string,
  draft: ReportDraft,
): Promise<ReportOutcome> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest("/v1/reports", {
    method: "POST",
    token,
    body: { targetKind, targetId, ...reportPayload(draft) },
  });
  if (!result.ok && result.status === 401) await forgetSession();
  return reportOutcomeOf(result.ok, result.ok ? null : result.error);
}

/**
 * 앱 안 받는 화면의 「이 콘텐츠 신고하기」. 토큰이 가리키는 완성 룩을 신고한다.
 * 서버는 링크가 닫혔으면 신고를 받지 않고 404 다. 다시 보내도 같으므로 closed 로 따로 돌려준다.
 */
export async function sendShareLinkReport(
  linkToken: string,
  draft: ReportDraft,
): Promise<ReportOutcome | "closed"> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest(`/v1/share-links/${encodeURIComponent(linkToken)}/report`, {
    method: "POST",
    token,
    body: reportPayload(draft),
  });
  if (result.ok) return "sent";
  if (result.status === 401) await forgetSession();
  if (result.status === 404) return "closed";
  return reportOutcomeOf(false, result.error);
}

/** 「이 사용자 차단」: 공유 링크 주인을 차단한다. 내 링크면 self 다 */
export async function blockShareLinkOwner(
  linkToken: string,
): Promise<"blocked" | "self" | "failed"> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest(`/v1/share-links/${encodeURIComponent(linkToken)}/block`, {
    method: "POST",
    token,
  });
  if (result.ok) return "blocked";
  if (result.status === 401) await forgetSession();
  return result.error === "self" ? "self" : "failed";
}

/** 남의 프로필 「이 사용자 차단」. 자기 자신이면 self 다 */
export async function blockUser(userId: string): Promise<"blocked" | "self" | "failed"> {
  const token = await sessionToken();
  if (!token) return "failed";
  const result = await apiRequest(`/v1/users/${encodeURIComponent(userId)}/block`, {
    method: "POST",
    token,
  });
  if (result.ok) return "blocked";
  if (result.status === 401) await forgetSession();
  return result.error === "self" ? "self" : "failed";
}
