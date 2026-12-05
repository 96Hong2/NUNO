// 「계정 삭제」 화면 줄과, 기기에 남기는 계정 삭제 신청 기록의 기한 판정.
// 화면 줄은 서버에서 삭제되는 자료만 적는다. 옷장과 「내 코디」 는 기기에 남으므로 넣지 않는다.

/** 「계정 삭제」 화면 아래 안내 */
export const DELETION_NOTE =
  "법으로 보관해야 하는 결제와 환불 기록만 5년 동안 따로 보관해요. 삭제는 7일 뒤 끝나고, 그 전에 다시 로그인하면 취소돼요.";

export interface DeletionNoticeRow {
  key: "looks" | "uploads" | "paidGold" | "shareLinks" | "provider";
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
  openShareLinks: number | null = null,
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
  // 서버가 삭제 신청 때 그 사용자의 열린 공유 링크를 닫는다
  if (openShareLinks !== null && openShareLinks > 0) {
    rows.push({
      key: "shareLinks",
      label: `공유 링크 ${openShareLinks}개`,
      badge: "바로 공유 종료돼요",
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

/** 서버가 신청 기한을 두는 날 수. 서버 응답을 받기 전 임시 기한에 쓴다. */
export const DELETION_GRACE_DAYS = 7;

/**
 * 기기 세션 저장소에 적는 신청 기록. 시각은 ISO 글이다.
 * `installMarker` 는 기록을 적은 설치의 표지다. iOS 키체인은 앱을 지워도 남아, 다시 설치한 빈 앱이
 * 앞 설치의 기록을 읽지 않게 표지가 다르면 버린다.
 * `confirmed` 는 서버 응답으로 기한을 받았는지다. 응답을 받기 전에는 지금 + 7일을 임시 기한으로 적는다.
 */
export interface DeletionRecord {
  requestedAt: string;
  dueAt: string;
  installMarker: number;
  confirmed: boolean;
}

/** 「계정 삭제 신청」 을 보내기 직전에 적는 임시 기록 */
export function provisionalDeletionRecord(now: Date, installMarker: number): DeletionRecord {
  return {
    requestedAt: now.toISOString(),
    dueAt: new Date(now.getTime() + DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    installMarker,
    confirmed: false,
  };
}

export function serializeDeletionRecord(record: DeletionRecord): string {
  return JSON.stringify({
    requestedAt: record.requestedAt,
    dueAt: record.dueAt,
    installMarker: record.installMarker,
    confirmed: record.confirmed,
  });
}

const validTime = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/** 저장한 글을 기록으로 읽는다. 없거나 깨졌거나 설치 표지가 없으면 null 이다. */
export function parseDeletionRecord(text: string | null): DeletionRecord | null {
  if (!text) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { requestedAt, dueAt, installMarker, confirmed } = value as Record<string, unknown>;
  if (!validTime(requestedAt) || !validTime(dueAt)) return null;
  if (typeof installMarker !== "number" || !Number.isInteger(installMarker)) return null;
  if (typeof confirmed !== "boolean") return null;
  return { requestedAt, dueAt, installMarker, confirmed };
}

/** 기한이 지나 서버가 계정을 지웠을 때다. 기한 시각과 같으면 지난 것으로 본다. 서버 확정 조건과 같다. */
export function isDeletionFinished(record: DeletionRecord, now: Date): boolean {
  return now.getTime() >= Date.parse(record.dueAt);
}

/**
 * 앱을 열 때 저장된 신청 기록을 어떻게 할지.
 * - `none`: 기록이 없다.
 * - `discard`: 깨졌거나 다른 설치가 적은 기록이라 조용히 지운다.
 * - `waiting`: 기한 전이다. 그대로 둔다.
 * - `finished`: 기한이 지났다. 온보딩을 마친 상태면 「계정 삭제가 끝났어요」 를 띄운다.
 */
export type DeletionRecordState = "none" | "discard" | "waiting" | "finished";

export function deletionRecordState(
  text: string | null,
  installMarker: number,
  now: Date,
): DeletionRecordState {
  if (!text) return "none";
  const record = parseDeletionRecord(text);
  if (record === null || record.installMarker !== installMarker) return "discard";
  return isDeletionFinished(record, now) ? "finished" : "waiting";
}

/** 「계정 삭제 신청」 결과. `signedOut` 은 서버가 토큰을 받지 않은 때(401)다. 앞 신청이 이미 세션을 철회했을 수 있다. */
export type DeletionRequestOutcome = "requested" | "signedOut" | "failed";

/** 「계정 삭제 신청」 뒤 띄울 알림 */
export function deletionRequestNotice(outcome: DeletionRequestOutcome): string {
  switch (outcome) {
    case "requested":
      return "계정 삭제를 신청했어요";
    case "signedOut":
      return "로그아웃됐어요. 계정 삭제 신청이 이미 접수됐을 수 있어요";
    case "failed":
      return "계정 삭제를 신청하지 못했어요. 잠시 후 다시 시도해 주세요";
  }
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
