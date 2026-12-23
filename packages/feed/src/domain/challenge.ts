// 이번 주 챌린지: 카드 문구, 「챌린지에 올리기」 줄 문구, 카드를 끼우는 자리.

/** 챌린지 제목 최대 글자 수. 서버 판 37 challenges_title_len 과 같다 */
export const CHALLENGE_TITLE_MAX = 20;
/** 챌린지 카드의 작은 사진 수 */
export const CHALLENGE_THUMBS = 3;
/** 챌린지 카드를 끼우는 자리: 이 수의 카드 뒤 */
const CHALLENGE_AFTER_CARDS = 4;

export const CHALLENGE_JOIN = "참여하기";
/** 「올리기」 를 눌렀는데 이번 주 챌린지가 끝났다(서버 409 challenge_closed) */
export const CHALLENGE_CLOSED = "이번 주 챌린지가 끝났어요";
/** 챌린지를 읽지 못한 채 무대 「챌린지」 를 눌렀을 때 알림 */
export const CHALLENGE_LOAD_FAILED = "챌린지를 불러오지 못했어요. 다시 시도해 주세요";
/** 결과 화면 룩북 저장 알림의 단추 */
export const CHALLENGE_POST_ACTION = "챌린지에 올리기";

/** 카드 첫 줄: 「이번 주 챌린지: 가을 레이어드」 */
export function challengeHeadline(title: string): string {
  return `이번 주 챌린지: ${title}`;
}

/** 카드 둘째 줄: 「2,316명이 입어봤어요」. 아무도 없으면 「아직 참여한 사람이 없어요」 */
export function challengeJoinedText(count: number): string {
  if (count <= 0) return "아직 참여한 사람이 없어요";
  return `${count.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}명이 입어봤어요`;
}

/** 「글 쓰기」 의 체크 줄: 「「가을 레이어드」 챌린지에 올리기」 */
export function challengeOptInLabel(title: string): string {
  return `「${title}」 챌린지에 올리기`;
}

/** 피드 카드 목록에서 챌린지 카드가 들어갈 자리(그 앞 카드 수). 넷째 카드 뒤, 넷보다 적으면 맨 뒤다 */
export function challengeSlot(cardCount: number): number {
  return Math.min(CHALLENGE_AFTER_CARDS, Math.max(0, cardCount));
}
