// 게시물과 댓글 좋아요. 화면은 누른 직후 이 값으로 바꾸고 서버가 실패하면 앞 값으로 되돌린다.

export interface LikeState {
  liked: boolean;
  likeCount: number;
}

/** 하트를 눌렀을 때. 수는 0 아래로 내려가지 않는다 */
export function toggleLike(state: LikeState): LikeState {
  return state.liked
    ? { liked: false, likeCount: Math.max(0, state.likeCount - 1) }
    : { liked: true, likeCount: state.likeCount + 1 };
}

/** 사진을 두 번 눌렀을 때. 켜기만 하고 이미 좋아요면 그대로다 */
export function likeOnDoubleTap(state: LikeState): LikeState {
  return state.liked ? state : { liked: true, likeCount: state.likeCount + 1 };
}

/** 한 번 누르기와 두 번 누르기를 가르는 시간 */
export const DOUBLE_TAP_MS = 250;

export const LIKE_FAILED = "좋아요를 누르지 못했어요. 다시 시도해 주세요";
