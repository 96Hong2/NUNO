// @nuno/share 공개 면. 밖에서 쓰는 이름을 하나씩 적어 내보낸다(export * 금지).
export {
  SHARE_DEAD_BODY,
  SHARE_DEAD_TITLE,
  SHARE_SIGNED_OUT_BODY,
  SHARE_SIGNED_OUT_TITLE,
  SHARE_LINKS_EMPTY_BODY,
  SHARE_LINKS_EMPTY_TITLE,
  SHARE_LINKS_NOTE,
  SHARE_REJECTED_NOTE,
  SHARE_SIGNED_OUT_NOTE,
  SHARE_SWITCH_OFF_NOTE,
  shareButtonState,
  shareCardDates,
  shareCardState,
  shareOutcomeMessage,
  shareWornLines,
  shareDateLabel,
  shareLinksRowSub,
  shareOpenCountLabel,
  openShareLinkCount,
  shareRejectionOutcome,
} from "./domain";
export type {
  ShareButtonState,
  ShareCardState,
  ShareCreateOutcome,
  ShareLinkDates,
} from "./domain";
export { createShareNoticeTable, hasSeenShareNotice, markShareNoticeSeen } from "./application";
