import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import type { ResultStore } from "../generation/ports.ts";

// 게시물 카드 꼴, 결과 서명 주소 묶음, 시각 커서. 홈 피드와 탐색 주소가 같이 쓴다.

/** 피드 스위치가 열렸는지. 판 34 nuno_feed_on 과 같이 프로필이 열리는 두 스위치를 함께 본다 */
export async function feedOn(db: SqlClient): Promise<boolean> {
  const rows = await db.query<{ key: string }>(
    `SELECT key FROM feature_switches
     WHERE key IN ('feed_posts', 'profile_follow', 'lookbook_visibility') AND enabled`,
  );
  return rows.length === 3;
}

/** 카드 한 장을 만들 DB 줄. nuno_feed, nuno_post_detail, 탐색 함수가 같은 칸 이름을 낸다 */
export interface CardRow {
  post_id: string;
  author_id: string;
  nickname: string | null;
  title: string;
  r2_key: string;
  created_at: Date;
  comment_count: number;
  sponsored: boolean;
  viewer_follows: boolean;
}

/** 한 응답 안에서 같은 그림 키의 서명 주소를 한 번만 만든다 */
export function urlSigner(store: ResultStore, now: () => Date): (key: string) => Promise<string> {
  const urls = new Map<string, string>();
  return async (key: string) => {
    const known = urls.get(key);
    if (known) return known;
    const { url } = await store.signedUrl(key, now());
    urls.set(key, url);
    return url;
  };
}

/** 앱 `PostCard` 꼴. 이름 칸은 닉네임 그대로이고 앱이 빈 이름을 채운다 */
export async function postCardOf(row: CardRow, viewer: string, urlOf: (key: string) => Promise<string>) {
  return {
    postId: row.post_id,
    author: {
      userId: row.author_id,
      nickname: row.nickname,
      following: row.viewer_follows,
      isMe: row.author_id === viewer,
    },
    imageUrl: await urlOf(row.r2_key),
    title: row.title,
    createdAt: new Date(row.created_at).toISOString(),
    commentCount: row.comment_count,
    sponsored: row.sponsored,
  };
}

/** Postgres timestamptz 글자 꼴(「2046-03-02 03:00:00.123+00」) */
const CURSOR_AT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

/** 다음 쪽 커서: 만든 시각 글자와 게시물 또는 댓글 ID */
export const encodeCursor = (at: string, id: string) =>
  Buffer.from(JSON.stringify([at, id])).toString("base64url");

export function decodeCursor(raw: string | undefined): { at: string; id: string } | null | "invalid" {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      typeof value[0] === "string" &&
      CURSOR_AT.test(value[0]) &&
      typeof value[1] === "string" &&
      UUID.test(value[1])
    ) {
      return { at: value[0], id: value[1] };
    }
  } catch {
    // 아래 invalid
  }
  return "invalid";
}
