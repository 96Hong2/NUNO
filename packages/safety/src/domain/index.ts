// safety 도메인: 「신고하기」 시트의 사유와 상태, 「계정 삭제」 화면 줄과 신청 기록. 시각과 ID 는 인자로 받는다.
export {
  chooseReportReason,
  EMPTY_REPORT_DRAFT,
  REPORT_REASONS,
  reportOutcomeMessage,
  reportOutcomeOf,
  reportPayload,
  SEEN_URL_MAX,
  showsSeenUrl,
} from "./report";
export type { ReportDraft, ReportOutcome, ReportReason, ReportReasonOption, ReportTarget } from "./report";
export {
  DELETION_GRACE_DAYS,
  DELETION_NOTE,
  deletionNoticeRows,
  deletionRecordState,
  deletionRequestNotice,
  isDeletionFinished,
  isSignedIn,
  parseDeletionRecord,
  provisionalDeletionRecord,
  serializeDeletionRecord,
  signInNotice,
} from "./account-deletion";
export type {
  DeletionNoticeRow,
  DeletionRecord,
  DeletionRecordState,
  DeletionRequestOutcome,
  SignInOutcome,
} from "./account-deletion";
