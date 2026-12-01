// share 도메인: 순수 타입과 함수만 둔다. 시각과 ID 는 인자로 받는다.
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
} from "./share-link";
export type {
  ShareButtonState,
  ShareCardState,
  ShareCreateOutcome,
  ShareCreateResult,
  ShareExpiryDays,
  ShareLinkDates,
  ShareNoticeItem,
} from "./share-link";
