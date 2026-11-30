// 「계정 삭제」 화면 줄과, 기기에 남기는 계정 삭제 신청 기록의 기한 판정.
// 화면 줄은 서버에서 삭제되는 자료만 적는다. 옷장과 「내 코디」 는 기기에 남으므로 넣지 않는다.

/** 「계정 삭제」 화면 아래 안내 */
export const DELETION_NOTE =
  "법으로 보관해야 하는 결제와 환불 기록만 5년 동안 따로 보관해요. 삭제는 7일 뒤 끝나고, 그 전에 다시 로그인하면 취소돼요.";

export interface DeletionNoticeRow {
  key: "looks" | "uploads" | "paidGold" | "provider";
  label: string;
  badge: string;
}

/**
 * 「계정 삭제」 화면 줄. 유상 잔액이 0 이하이거나 모르면 「충전한 골드 N」 을,
 * 공급사 보관 기간을 모르면 「AI 업체에 보낸 기록」 을 넣지 않는다.
 */
export function deletionNoticeRows(
  paidBalance: number | null,
  retentionDays: number | null,
): DeletionNoticeRow[] {
  const rows: DeletionNoticeRow[] = [
    { key: "looks", label: "완성 룩과 룩북", badge: "모두 삭제" },
    { key: "uploads", label: "완성 룩을 만들 때 올린 옷 사진", badge: "모두 삭제" },
  ];
  if (paidBalance !== null && paidBalance > 0) {
    rows.push({
      key: "paidGold",
      label: `충전한 골드 ${paidBalance.toLocaleString("ko-KR")}`,
      badge: "환불 신청 가능",
    });
  }
  if (retentionDays !== null) {
    rows.push({
      key: "provider",
      label: "AI 업체에 보낸 기록",
      badge: `보낸 날부터 ${retentionDays}일 뒤 업체가 삭제해요`,
    });
  }
  return rows;
}

/** 신청에 성공하면 기기 세션 저장소에 적는 기록. 두 값 모두 ISO 시각이다. */
export interface DeletionRecord {
  requestedAt: string;
  dueAt: string;
}

export function serializeDeletionRecord(record: DeletionRecord): string {
  return JSON.stringify({ requestedAt: record.requestedAt, dueAt: record.dueAt });
}

const validTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/** 저장한 글을 기록으로 읽는다. 없거나 깨졌으면 null 이다. */
export function parseDeletionRecord(text: string | null): DeletionRecord | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { requestedAt, dueAt } = value as Record<string, unknown>;
  if (!validTime(requestedAt) || !validTime(dueAt)) return null;
  return { requestedAt, dueAt };
}

/** 기한이 지나 서버가 계정을 지웠을 때다. 기한 시각과 같으면 지난 것으로 본다. 서버 확정 조건과 같다. */
export function isDeletionFinished(record: DeletionRecord, now: Date): boolean {
  return now.getTime() >= Date.parse(record.dueAt);
}

/** 시험 로그인(앞으로 Apple 로그인)의 결과 */
export type SignInOutcome = "signedIn" | "deletionCancelled" | "accountDeleted" | "failed";

/** 로그인해 이어 갈 수 있는 결과인지. 삭제 대기 계정은 로그인하며 삭제가 취소된다 */
export function isSignedIn(outcome: SignInOutcome): boolean {
  return outcome === "signedIn" || outcome === "deletionCancelled";
}

/** 로그인 뒤 띄울 알림. 그냥 로그인했으면 null 이다 */
export function signInNotice(outcome: SignInOutcome): string | null {
  switch (outcome) {
    case "signedIn":
      return null;
    case "deletionCancelled":
      return "계정 삭제를 취소했어요";
    case "accountDeleted":
      return "삭제된 계정이에요";
    case "failed":
      return "로그인하지 못했어요. 잠시 후 다시 시도해 주세요";
  }
}
