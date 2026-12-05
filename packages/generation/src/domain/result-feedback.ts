// 완성 룩 결과 화면의 「결과가 이상해요」 시트 글자와 사유 코드.

/** 서버 `result_feedback.reason` 코드 */
export type ResultFeedbackReason = "wrong_garment" | "body_face" | "other";

/**
 * 시트에서 고르는 사유. `inappropriate` 는 의견 표에 남기지 않고 운영자 신고로 접수한다.
 */
export type ResultFeedbackChoice = ResultFeedbackReason | "inappropriate";

/** 고른 사유를 어디로 보내는지. 신고면 기존 신고 주소에 사유 `other` 로 보낸다 */
export function resultFeedbackRoute(
  choice: ResultFeedbackChoice,
): { kind: "report" } | { kind: "feedback"; reason: ResultFeedbackReason } {
  return choice === "inappropriate" ? { kind: "report" } : { kind: "feedback", reason: choice };
}

/** 「기타」 를 고르면 나오는 글 칸의 글자 수 상한. 서버 `result_feedback.note` 상한과 같다 */
export const RESULT_FEEDBACK_NOTE_MAX = 200;
/** 「기타」 글 칸 이름 */
export const RESULT_FEEDBACK_NOTE_LABEL = "기타 내용";
/** 「기타」 글 칸의 안내 글자 */
export const RESULT_FEEDBACK_NOTE_PLACEHOLDER = "어떤 점이 이상한지 적어 주세요";

/** 글 칸 아래 오른쪽 글자 수. 「12/200」 꼴이고 글 칸의 maxLength 와 같은 단위(UTF-16)로 센다 */
export function resultFeedbackNoteCount(note: string): string {
  return `${note.length}/${RESULT_FEEDBACK_NOTE_MAX}`;
}

/** 서버에 보낼 「기타」 글. 「기타」 가 아니거나 공백뿐이면 null 이다 */
export function resultFeedbackNote(choice: ResultFeedbackChoice, note: string): string | null {
  if (choice !== "other") return null;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 완성 룩 사진 바로 아래 회색 작은 글자. 인공지능 생성물 표시다 */
export const AI_IMAGE_NOTE = "AI로 만든 이미지";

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

/** 시트의 사유 넷. 화면 순서다 */
export const RESULT_FEEDBACK_REASONS: readonly {
  reason: ResultFeedbackChoice;
  label: string;
}[] = [
  { reason: "wrong_garment", label: "옷이 다르게 입혀졌어요" },
  { reason: "body_face", label: "몸이나 얼굴이 이상해요" },
  { reason: "inappropriate", label: "불쾌하거나 부적절해요" },
  { reason: "other", label: "기타" },
];
