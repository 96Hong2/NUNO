// share 도메인: 순수 타입과 함수만 둔다. 시각과 ID 는 인자로 받는다.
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
} from "./share-link";
export type {
  ShareButtonState,
  ShareCardState,
  ShareCreateOutcome,
  ShareLinkDates,
} from "./share-link";
