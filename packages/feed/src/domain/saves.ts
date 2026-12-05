// 게시물 저장(북마크)과 마이 「게시물 저장」 에서 여는 「저장」 화면. 화면은 누른 직후 바꾸고 서버가 실패하면 되돌린다.

export interface SaveState {
  saved: boolean;
  saveCount: number;
}

/** 북마크를 눌렀을 때. 수는 0 아래로 내려가지 않는다 */
export function toggleSave(state: SaveState): SaveState {
  return state.saved
    ? { saved: false, saveCount: Math.max(0, state.saveCount - 1) }
    : { saved: true, saveCount: state.saveCount + 1 };
}

export const POST_SAVED = "게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요";
export const POST_UNSAVED = "게시물 저장을 취소했어요";
export const SAVE_FAILED = "게시물을 저장하지 못했어요. 다시 시도해 주세요";

/** 마이 메뉴 행과 북마크 접근 이름 */
export const POST_SAVE_LABEL = "게시물 저장";
/** 「저장」 화면 머리 줄 제목 */
export const SAVED_POSTS_TITLE = "저장";

/** 「저장」 화면 탭: 「좋아요」(좋아요한 게시물), 「저장」(저장한 게시물), 「입혀 본 코디」(대표 트윈의 최근 코디) */
export type SavedTab = "liked" | "saved" | "tried";
export const SAVED_TABS: readonly SavedTab[] = ["liked", "saved", "tried"];

const TAB_NAMES: Record<SavedTab, string> = { liked: "좋아요", saved: "저장", tried: "입혀 본 코디" };

/** 탭 글자 「좋아요 N」. 수를 아직 모르면 이름만이다 */
export function savedTabLabel(tab: SavedTab, count: number | null): string {
  const name = TAB_NAMES[tab];
  return count === null ? name : `${name} ${count.toLocaleString("en-US")}`;
}

/** 마이 「게시물 저장」 줄 값 「N개」 */
export function savedCountLabel(count: number): string {
  return `${count.toLocaleString("en-US")}개`;
}

export const SAVED_EMPTY = "아직 없어요";
export const TRIED_EMPTY = "「입혀 보기」로 입힌 코디가 여기에 모여요";
export const SAVED_POSTS_CLOSED = "지금은 게시물 저장을 볼 수 없어요";
export const SAVED_LOAD_FAILED = "목록을 불러오지 못했어요";
export const SAVED_RELOAD = "다시 불러오기";
/** 「입혀 본 코디」 칸을 눌러 그 코디를 다시 입혔을 때 「코디」 무대 알림 */
export const TRIED_REWORN = "입혀 본 코디를 다시 담았어요";
