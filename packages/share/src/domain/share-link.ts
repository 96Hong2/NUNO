// 「공유 링크 만들기」 화면, 공유 전 안내, 「링크를 만들까요?」 시트의 규칙과 문구.
// 만료일 칸 셋은 서버 `nuno_create_share_link` 가 받는 값(1, 7, 30)과 같다.

import { toKstDateString } from "@nuno/clock";

export type ShareExpiryDays = 1 | 7 | 30;

/** 「링크 만료일」 칸 순서 */
export const SHARE_EXPIRY_DAYS: readonly ShareExpiryDays[] = [1, 7, 30];

/** 화면을 열 때 골라져 있는 만료일 */
export const DEFAULT_SHARE_EXPIRY_DAYS: ShareExpiryDays = 7;

export const expiryLabel = (days: ShareExpiryDays): string => `${days}일`;

/** 「링크 만료일」 아래 안내 글 */
export const SHARE_LINK_NOTE =
  "이 링크로는 이 룩 1장만 볼 수 있어요. 한 번 보낸 미리보기는 메신저에 남아 삭제할 수 없어요. 링크를 받은 사람은 누구나 보고 다시 보낼 수 있어요.";

export interface ShareNoticeItem {
  title: string;
  body: string;
}

/** 「링크를 만들기 전에 꼭 알아 두세요」 항목 넷 */
export const SHARE_NOTICE_ITEMS: readonly ShareNoticeItem[] = [
  {
    title: "링크를 받은 사람은 누구나 볼 수 있어요",
    body: "다시 보내거나 캡처하는 것은 막을 수 없어요.",
  },
  {
    title: "이름표나 집 주소가 보이지 않게",
    body: "옷 사진에 이름표나 명찰이 있으면 저장 전에 가려 드려요.",
  },
  {
    title: "링크는 7일 뒤 자동으로 만료돼요",
    body: "마이 > 설정 > 내 공유 링크에서 언제든 공유를 중지할 수 있어요.",
  },
  { title: "불편한 연락을 받으면 신고해 주세요", body: "신고하면 사람이 확인해요." },
];

/** 「링크를 만들까요?」 본문. 끝 문장의 일 수만 고른 만료일로 바꾼다 */
export function shareConfirmBody(days: ShareExpiryDays): string {
  return `링크를 받은 사람은 누구나 볼 수 있고, 다시 보낼 수 있어요. 받은 사람이 캡처한 화면은 공유를 중지해도 지울 수 없어요. ${days}일 뒤 자동으로 만료돼요.`;
}

export const SAVE_TO_SHARE_NOTE = "내 룩북에 저장하면 링크를 만들 수 있어요";
export const SHARE_SWITCH_OFF_NOTE = "지금은 공유 링크를 만들 수 없어요";

/** 「공유 링크 만들기」 버튼 상태. note 는 버튼 아래 글이고 누를 수 있으면 null 이다 */
export interface ShareButtonState {
  enabled: boolean;
  note: string | null;
}

/**
 * 진입점 버튼 상태. 스위치가 꺼졌으면 저장해도 만들 수 없으므로 스위치 글을 먼저 보인다.
 * 링크는 저장한 룩에서만 만든다.
 */
export function shareButtonState(saved: boolean, switchOn: boolean): ShareButtonState {
  if (!switchOn) return { enabled: false, note: SHARE_SWITCH_OFF_NOTE };
  if (!saved) return { enabled: false, note: SAVE_TO_SHARE_NOTE };
  return { enabled: true, note: null };
}

/**
 * 「만들고 복사하기」 결과.
 * copied 와 copy_failed 는 링크를 만든 것이다. failed 만 다시 보내면 결과가 바뀔 수 있다.
 * rejected 는 다시 보내도 같은 거절이고, signed_out 은 서버가 세션을 받지 않은 것이다.
 */
export type ShareCreateOutcome =
  | "copied"
  | "copy_failed"
  | "switch_off"
  | "failed"
  | "rejected"
  | "signed_out";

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

export interface ShareCreateResult {
  message: string;
  /** 시트를 닫는다. 닫지 않으면 같은 요청 ID 로 다시 보낸다 */
  closeSheet: boolean;
}

export function shareCreateResult(
  outcome: ShareCreateOutcome,
  days: ShareExpiryDays,
): ShareCreateResult {
  switch (outcome) {
    case "copied":
      return { message: `링크를 복사했어요. ${days}일 뒤 만료돼요`, closeSheet: true };
    case "copy_failed":
      return {
        message: "링크를 만들었어요. 「내 공유 링크」 에서 복사해 주세요",
        closeSheet: true,
      };
    case "switch_off":
      return { message: SHARE_SWITCH_OFF_NOTE, closeSheet: true };
    case "failed":
      return { message: "링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요", closeSheet: false };
    case "rejected":
      return { message: SHARE_REJECTED_NOTE, closeSheet: true };
    case "signed_out":
      return { message: SHARE_SIGNED_OUT_NOTE, closeSheet: true };
  }
}

/** 「내 공유 링크」 카드 상태: 열림, 「공유 종료」, 「만료됨」 */
export type ShareCardState = "open" | "revoked" | "expired";

export interface ShareLinkDates {
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

/** 중지가 만료보다 먼저 본다. 만료 시각과 같은 순간부터 만료다(서버 `expires_at > now` 와 같다) */
export function shareCardState(link: ShareLinkDates, now: Date): ShareCardState {
  if (link.revokedAt !== null) return "revoked";
  if (new Date(link.expiresAt).getTime() <= now.getTime()) return "expired";
  return "open";
}

/** 한국 날짜의 「M월 D일」 */
export function shareDateLabel(iso: string): string {
  const [, month = "1", day = "1"] = toKstDateString(new Date(iso)).split("-");
  return `${Number(month)}월 ${Number(day)}일`;
}

/** 카드 날짜 줄. 열린 링크는 만료 예정일, 중지한 링크는 중지한 날, 만료된 링크는 만료일을 쓴다 */
export function shareCardDates(link: ShareLinkDates, now: Date): string {
  const made = `${shareDateLabel(link.createdAt)} 생성`;
  const state = shareCardState(link, now);
  if (state === "revoked" && link.revokedAt !== null) {
    return `${made}, ${shareDateLabel(link.revokedAt)} 공유 중지`;
  }
  if (state === "expired") return `${made}, ${shareDateLabel(link.expiresAt)} 만료`;
  return `${made}, ${shareDateLabel(link.expiresAt)} 만료 예정`;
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
export const SHARE_LINKS_EMPTY_BODY =
  "완성 룩 화면에서 「공유 링크 만들기」를 누르면 여기에 모여요";

/** 받는 화면의 만료 줄 */
export const shareExpiryNotice = (expiresAt: string): string =>
  `${shareDateLabel(expiresAt)}에 링크가 만료돼요`;

/** 닫힌 링크를 열었을 때. 닫힌 까닭은 알리지 않는다 */
export const SHARE_DEAD_TITLE = "이 링크는 볼 수 없어요";
export const SHARE_DEAD_BODY = "기간이 지났거나 만든 사람이 공유를 중지했어요.";

/** 로그인하지 않은 기기에서 앱 안 받는 화면을 열었을 때. 링크가 닫혔는지는 알 수 없어 닫힘 문구를 쓰지 않는다 */
export const SHARE_SIGNED_OUT_TITLE = "로그인하면 공유된 룩을 볼 수 있어요";
export const SHARE_SIGNED_OUT_BODY = "앱에서 공유 링크를 열려면 로그인이 필요해요.";
