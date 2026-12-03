// 「공유하기」 버튼, 공유 결과 알림, 「내 공유 링크」 카드, 받는 화면의 규칙과 문구.
// 공유 링크는 만료가 없다. 「공유 중지」 와 계정 삭제 신청으로만 닫힌다. 만료 시각은 만료가 있던 옛 링크에만 있다.

import { toKstDateString } from "@nuno/clock";

export const SHARE_SWITCH_OFF_NOTE = "지금은 공유 링크를 만들 수 없어요";

/** 「공유하기」 버튼 상태. note 는 버튼 아래 글이고 누를 수 있으면 null 이다 */
export interface ShareButtonState {
  enabled: boolean;
  note: string | null;
}

/** 버튼 상태. 저장하지 않은 룩은 누를 때 먼저 저장하므로 스위치만 본다 */
export function shareButtonState(switchOn: boolean): ShareButtonState {
  return switchOn ? { enabled: true, note: null } : { enabled: false, note: SHARE_SWITCH_OFF_NOTE };
}

/**
 * 「공유하기」 결과.
 * shared 는 시스템 공유 시트를 연 것이고, copied 와 copy_failed 는 웹에서 링크를 만든 것이다.
 * rejected 는 다시 눌러도 같은 거절이고, signed_out 은 서버가 세션을 받지 않은 것이다.
 */
export type ShareCreateOutcome =
  "shared" | "copied" | "copy_failed" | "switch_off" | "failed" | "rejected" | "signed_out";

/**
 * 만들기 요청이 거절됐을 때의 결과. status 0 은 서버에 닿지 못한 것이다.
 * 닿지 못함, 서버 오류, 409 `pending`(앞 요청이 사본을 쓰는 중)만 다시 보낸다.
 * 신고로 숨긴 결과가 있는 계정(`report_blocked`), 쉬는 계정, 없는 룩, 받지 않는 그림은 다시 보내도 같다.
 */
export function shareRejectionOutcome(status: number, error: string): ShareCreateOutcome {
  if (error === "switch_off") return "switch_off";
  if (status === 401) return "signed_out";
  if (status === 0 || status >= 500 || (status === 409 && error === "pending")) return "failed";
  return "rejected";
}

export const SHARE_REJECTED_NOTE = "이 룩은 공유 링크를 만들 수 없어요";
export const SHARE_SIGNED_OUT_NOTE = "로그아웃됐어요. 다시 로그인한 뒤 공유 링크를 만들어 주세요";

/** 「공유하기」 뒤 알림. 시스템 공유 시트를 열었으면 알림이 없다 */
export function shareOutcomeMessage(outcome: ShareCreateOutcome): string | null {
  switch (outcome) {
    case "shared":
      return null;
    case "copied":
      return "링크를 복사했어요";
    case "copy_failed":
      return "링크를 만들었어요. 「내 공유 링크」 에서 복사해 주세요";
    case "switch_off":
      return SHARE_SWITCH_OFF_NOTE;
    case "failed":
      return "링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요";
    case "rejected":
      return SHARE_REJECTED_NOTE;
    case "signed_out":
      return SHARE_SIGNED_OUT_NOTE;
  }
}

/** 「내 공유 링크」 카드 상태: 열림, 「공유 종료」, 「만료됨」 */
export type ShareCardState = "open" | "revoked" | "expired";

export interface ShareLinkDates {
  createdAt: string;
  /** 만료가 있던 옛 링크만 값이 있다 */
  expiresAt: string | null;
  revokedAt: string | null;
}

/** 중지가 만료보다 먼저 본다. 만료 시각과 같은 순간부터 만료다(서버 `expires_at > now` 와 같다) */
export function shareCardState(link: ShareLinkDates, now: Date): ShareCardState {
  if (link.revokedAt !== null) return "revoked";
  if (link.expiresAt !== null && new Date(link.expiresAt).getTime() <= now.getTime()) {
    return "expired";
  }
  return "open";
}

/** 한국 날짜의 「M월 D일」 */
export function shareDateLabel(iso: string): string {
  const [, month = "1", day = "1"] = toKstDateString(new Date(iso)).split("-");
  return `${Number(month)}월 ${Number(day)}일`;
}

/** 카드 날짜 줄. 만든 날을 쓰고, 중지한 링크는 중지한 날을 붙인다. 만료일은 쓰지 않는다 */
export function shareCardDates(link: ShareLinkDates, now: Date): string {
  const made = `${shareDateLabel(link.createdAt)} 생성`;
  if (shareCardState(link, now) === "revoked" && link.revokedAt !== null) {
    return `${made}, ${shareDateLabel(link.revokedAt)} 공유 중지`;
  }
  return made;
}

/** 카드에 보이는 입은 옷 줄 수 상한. 넘으면 마지막 줄을 「…」 로 둔다 */
export const SHARE_WORN_LINES_MAX = 4;

/** 「내 공유 링크」 카드의 입은 옷. 한 줄에 하나씩, 넷을 넘으면 넷 다음 줄을 「…」 로 줄인다 */
export function shareWornLines(names: readonly string[]): string[] {
  if (names.length <= SHARE_WORN_LINES_MAX) return [...names];
  return [...names.slice(0, SHARE_WORN_LINES_MAX), "…"];
}

/** 카드의 조회 수 줄. 사람이 받는 화면 HTML 을 연 횟수다(서버 `open_count`) */
export const shareOpenCountLabel = (count: number): string => `조회 ${count}회`;

/** 아직 열려 있는 링크 수. 「설정」 의 「내 공유 링크」 줄 부제에 쓴다 */
export function openShareLinkCount(links: readonly ShareLinkDates[], now: Date): number {
  return links.filter((link) => shareCardState(link, now) === "open").length;
}

export const shareLinksRowSub = (openCount: number): string => `링크 ${openCount}개 열려 있어요`;

/** 「내 공유 링크」 맨 위 안내 글 */
export const SHARE_LINKS_NOTE =
  "공유를 중지하면 받은 사람도 더 볼 수 없어요. 이미 보낸 미리보기는 메신저에 남을 수 있어요.";
export const SHARE_LINKS_EMPTY_TITLE = "아직 만든 공유 링크가 없어요";
export const SHARE_LINKS_EMPTY_BODY = "완성 룩 화면에서 「공유하기」를 누르면 여기에 모여요";

/** 닫힌 링크를 열었을 때. 닫힌 까닭은 알리지 않는다 */
export const SHARE_DEAD_TITLE = "이 링크는 볼 수 없어요";
export const SHARE_DEAD_BODY = "기간이 지났거나 만든 사람이 공유를 중지했어요.";

/** 로그인하지 않은 기기에서 앱 안 받는 화면을 열었을 때. 링크가 닫혔는지는 알 수 없어 닫힘 문구를 쓰지 않는다 */
export const SHARE_SIGNED_OUT_TITLE = "로그인하면 공유된 룩을 볼 수 있어요";
export const SHARE_SIGNED_OUT_BODY = "앱에서 공유 링크를 열려면 로그인이 필요해요.";
