// 「신고하기」 시트: 신고 사유 여덟, 시트 상태, 보낸 뒤 알림 문구.
// 사유 코드는 서버 `reports.reason` CHECK 와 같다. 어떤 사유가 결과를 바로 숨기는지는 서버가 정한다.

export type ReportReason =
  | "child_safety"
  | "impersonation"
  | "identity_theft"
  | "personal_info"
  | "seen_outside"
  | "sexual"
  | "rights_infringement"
  | "other";

export interface ReportReasonOption {
  reason: ReportReason;
  label: string;
  /** 사유 아래 작은 설명. 없으면 null */
  note: string | null;
}

/** 시트에 보이는 순서대로의 사유 여덟 */
export const REPORT_REASONS: readonly ReportReasonOption[] = [
  { reason: "child_safety", label: "아동 안전이 걱정돼요", note: "가장 먼저 확인해요" },
  { reason: "impersonation", label: "특정인을 흉내 내거나 놀려요", note: null },
  { reason: "identity_theft", label: "내 명의가 도용됐어요", note: null },
  { reason: "personal_info", label: "내 개인정보가 보여요", note: null },
  { reason: "seen_outside", label: "앱 밖에서 봤어요", note: null },
  { reason: "sexual", label: "성적이거나 불쾌해요", note: null },
  {
    reason: "rights_infringement",
    label: "내 사진이나 상품 사진이 허락 없이 쓰였어요",
    note: null,
  },
  { reason: "other", label: "기타", note: null },
];

/** 본 곳의 주소 글자 수 상한. 서버 `reports.seen_url` CHECK 와 같다 */
export const SEEN_URL_MAX = 2000;

/** 「신고하기」 시트에서 고른 사유와 본 곳의 주소 칸 */
export interface ReportDraft {
  reason: ReportReason;
  seenUrl: string;
}

/** 시트를 열 때의 상태. 와이어프레임처럼 첫 사유가 골라져 있다 */
export const EMPTY_REPORT_DRAFT: ReportDraft = { reason: "child_safety", seenUrl: "" };

/** 사유를 고른다. 다른 사유로 바꾸면 주소 칸은 비운다 */
export function chooseReportReason(draft: ReportDraft, reason: ReportReason): ReportDraft {
  if (draft.reason === reason) return draft;
  return { reason, seenUrl: "" };
}

/** 「본 곳의 주소」 칸을 보일지. 「앱 밖에서 봤어요」 일 때만 보인다 */
export function showsSeenUrl(draft: ReportDraft): boolean {
  return draft.reason === "seen_outside";
}

/** 서버에 보낼 사유와 주소. 주소는 「앱 밖에서 봤어요」 에서만, 앞뒤 공백을 지우고 비었으면 보내지 않는다 */
export function reportPayload(draft: ReportDraft): {
  reason: ReportReason;
  seenUrl: string | null;
} {
  const seenUrl = showsSeenUrl(draft) ? draft.seenUrl.trim().slice(0, SEEN_URL_MAX) : "";
  return { reason: draft.reason, seenUrl: seenUrl.length > 0 ? seenUrl : null };
}

/** 신고 주소의 응답을 앱이 나눈 결과 */
export type ReportOutcome = "sent" | "already_reported" | "failed";

/** 서버 응답(성공 여부와 오류 코드)을 결과로 나눈다 */
export function reportOutcomeOf(ok: boolean, error: string | null): ReportOutcome {
  if (ok) return "sent";
  return error === "already_reported" ? "already_reported" : "failed";
}

/** 신고 대상. 댓글만 「이미 신고한 댓글이에요」 로 다르다 */
export type ReportTarget = "content" | "comment";

/** 보낸 뒤 띄우는 알림 글자 */
export function reportOutcomeMessage(outcome: ReportOutcome, target: ReportTarget = "content"): string {
  switch (outcome) {
    case "sent":
      return "신고를 보냈어요. 사람이 확인해요";
    case "already_reported":
      return target === "comment" ? "이미 신고한 댓글이에요" : "이미 신고한 게시물이에요";
    case "failed":
      return "신고를 보내지 못했어요. 잠시 후 다시 시도해 주세요";
  }
}
