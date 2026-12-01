// @nuno/share 공개 면. 밖에서 쓰는 이름을 하나씩 적어 내보낸다(export * 금지).
export {
  DEFAULT_SHARE_EXPIRY_DAYS,
  expiryLabel,
  SAVE_TO_SHARE_NOTE,
  SHARE_EXPIRY_DAYS,
  SHARE_LINK_NOTE,
  SHARE_NOTICE_ITEMS,
  SHARE_REJECTED_NOTE,
  SHARE_SIGNED_OUT_NOTE,
  SHARE_SWITCH_OFF_NOTE,
  shareButtonState,
  shareCardDates,
  shareCardState,
  shareConfirmBody,
  shareCreateResult,
  shareDateLabel,
  shareRejectionOutcome,
} from "./domain";
export type {
  ShareButtonState,
  ShareCardState,
  ShareCreateOutcome,
  ShareCreateResult,
  ShareExpiryDays,
  ShareLinkDates,
  ShareNoticeItem,
} from "./domain";
export { createShareNoticeTable, hasSeenShareNotice, markShareNoticeSeen } from "./application";
