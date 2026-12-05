import type { SqlClient } from "../db/sql-client.ts";

export interface LikeState {
  likeCount: number;
  liked: boolean;
}

const NO_LIKES: LikeState = { likeCount: 0, liked: false };

async function likeStates(
  db: SqlClient,
  fn: "nuno_post_like_states" | "nuno_comment_like_states",
  viewer: string,
  ids: readonly string[],
): Promise<Map<string, LikeState>> {
  if (ids.length === 0) return new Map();
  const rows = await db.query<{ id: string; like_count: number; liked: boolean }>(
    `SELECT s.${fn === "nuno_post_like_states" ? "post_id" : "comment_id"} AS id, s.like_count, s.liked
     FROM ${fn}($1, $2::uuid[]) s`,
    [viewer, ids],
  );
  return new Map(rows.map((row) => [row.id, { likeCount: row.like_count, liked: row.liked }]));
}

/**
 * 게시물 카드마다 좋아요 수와 내가 눌렀는지를 붙인다. 피드, 상세, 남의 프로필 게시물, 탐색 카드가 모두 이 함수를 쓴다.
 * 수는 보는 사람에게 열린 게시물만 받는다. 목록을 읽은 뒤 닫힌 게시물은 0 이다.
 */
export async function withPostLikes<T extends { postId: string }>(
  db: SqlClient,
  viewer: string,
  cards: readonly T[],
): Promise<(T & LikeState)[]> {
  const states = await likeStates(
    db,
    "nuno_post_like_states",
    viewer,
    cards.map((card) => card.postId),
  );
  return cards.map((card) => ({ ...card, ...(states.get(card.postId) ?? NO_LIKES) }));
}

/** 댓글 줄마다 좋아요 수와 내가 눌렀는지를 붙인다 */
export async function withCommentLikes<T extends { commentId: string }>(
  db: SqlClient,
  viewer: string,
  rows: readonly T[],
): Promise<(T & LikeState)[]> {
  const states = await likeStates(
    db,
    "nuno_comment_like_states",
    viewer,
    rows.map((row) => row.commentId),
  );
  return rows.map((row) => ({ ...row, ...(states.get(row.commentId) ?? NO_LIKES) }));
}

export interface SaveState {
  saveCount: number;
  saved: boolean;
}

const NO_SAVES: SaveState = { saveCount: 0, saved: false };

/** 게시물 카드마다 저장 수(활성 계정만)와 내가 저장했는지를 붙인다. 닫힌 게시물은 0 이다 */
export async function withPostSaves<T extends { postId: string }>(
  db: SqlClient,
  viewer: string,
  cards: readonly T[],
): Promise<(T & SaveState)[]> {
  if (cards.length === 0) return [];
  const rows = await db.query<{ post_id: string; save_count: number; saved: boolean }>(
    "SELECT s.post_id, s.save_count, s.saved FROM nuno_post_save_states($1, $2::uuid[]) s",
    [viewer, cards.map((card) => card.postId)],
  );
  const states = new Map(rows.map((row) => [row.post_id, { saveCount: row.save_count, saved: row.saved }]));
  return cards.map((card) => ({ ...card, ...(states.get(card.postId) ?? NO_SAVES) }));
}

/**
 * 게시물 카드에 좋아요와 저장 상태를 함께 붙인다. 게시물 카드를 내는 주소는 모두 이 함수를 부른다.
 */
export async function withPostStates<T extends { postId: string }>(
  db: SqlClient,
  viewer: string,
  cards: readonly T[],
): Promise<(T & LikeState & SaveState)[]> {
  return withPostSaves(db, viewer, await withPostLikes(db, viewer, cards));
}
