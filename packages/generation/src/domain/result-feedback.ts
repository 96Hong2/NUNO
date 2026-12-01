// 완성 룩 결과 화면의 「결과가 이상해요」 시트 글자와 사유 코드.

/** 서버 `result_feedback.reason` 코드 */
export type ResultFeedbackReason = "wrong_garment" | "body_face" | "other";

/** 결과 화면에서 시트를 여는 버튼 */
export const RESULT_FEEDBACK_BUTTON = "결과가 이상해요";
/** 시트 제목 */
export const RESULT_FEEDBACK_TITLE = "어떤 점이 이상한가요?";
/** 시트 아래 버튼. 사유를 고르기 전에는 눌리지 않는다 */
export const RESULT_FEEDBACK_SEND = "보내기";
/** 보낸 뒤 알림 */
export const RESULT_FEEDBACK_SENT = "의견을 보냈어요";
/** 보내지 못했을 때 알림. 시트는 닫지 않는다 */
export const RESULT_FEEDBACK_FAILED = "의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요";

/** 시트의 사유 셋. 화면 순서다 */
export const RESULT_FEEDBACK_REASONS: readonly {
  reason: ResultFeedbackReason;
  label: string;
}[] = [
  { reason: "wrong_garment", label: "옷이 다르게 입혀졌어요" },
  { reason: "body_face", label: "몸이나 얼굴이 이상해요" },
  { reason: "other", label: "그 밖의 문제" },
];
