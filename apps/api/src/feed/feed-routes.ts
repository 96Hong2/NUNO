import { Hono, type Context, type Next } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import type { ResultStore } from "../generation/ports.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { decodeCursor, encodeCursor, feedOn, postCardOf, urlSigner, type CardRow } from "./post-card.ts";
import { withCommentLikes, withPostStates } from "./likes.ts";
import { kstWeekStart } from "./challenge-week.ts";
import { readCommentBody, readPostInput } from "./post-input.ts";

export interface FeedDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 피드 한 쪽 게시물 수. 앱 `FEED_PAGE_SIZE`(`@nuno/feed`)와 같다 */
export const FEED_PAGE_SIZE = 20;
/** 홈 얼굴 줄 사람 수 */
export const FEED_STORIES_LIMIT = 30;
/** 남의 프로필 「전체」 탭 게시물 수 */
export const USER_POSTS_LIMIT = 30;
/** 댓글 시트 한 번에 주는 줄 수 */
export const COMMENT_PAGE_SIZE = 100;

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

const REJECTIONS: Record<string, 403 | 404 | 409 | 429 | 503> = {
  account_inactive: 403,
  account_private: 403,
  not_found: 404,
  challenge_closed: 409,
  too_many: 429,
  switch_off: 503,
};

/**
 * 홈 피드, 얼굴 줄, 게시물, 댓글, 숨김, 삭제, 남의 프로필 게시물. 열림 판정과 쓰기는 판 34 의 함수로만 한다.
 * 닫힌 게시물과 없는 게시물은 같은 404 다. 그림 주소는 결과 서명 주소이고 화면에 다시 들어올 때 다시 받는다.
 */
export function feedRoutes({ db, now, store }: FeedDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const switchOn = async (c: Context<AuthEnv>, next: Next) => {
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    await next();
  };

  const signer = () => urlSigner(store, now);
  const cardOf = postCardOf;

  routes.get("/v1/feed", auth, switchOn, async (c) => {
    const tab = c.req.query("tab") ?? "recommended";
    if (tab !== "recommended" && tab !== "following") return badRequest(c, "invalid_tab");
    const cursor = decodeCursor(c.req.query("cursor"));
    if (cursor === "invalid") return badRequest(c, "invalid_cursor");
    const viewer = c.get("userId");
    const rows = await db.query<CardRow & { cursor_at: string }>(
      "SELECT * FROM nuno_feed($1, $2, $3::timestamptz, $4, $5)",
      [viewer, tab, cursor?.at ?? null, cursor?.id ?? null, FEED_PAGE_SIZE],
    );
    const urlOf = signer();
    const last = rows.at(-1);
    return c.json({
      posts: await withPostStates(db, viewer, await Promise.all(rows.map((row) => cardOf(row, viewer, urlOf)))),
      nextCursor: rows.length === FEED_PAGE_SIZE && last ? encodeCursor(last.cursor_at, last.post_id) : null,
    });
  });

  routes.get("/v1/feed/stories", auth, switchOn, async (c) => {
    const rows = await db.query<{
      post_id: string;
      author_id: string;
      nickname: string | null;
      r2_key: string;
    }>("SELECT * FROM nuno_feed_stories($1, $2)", [c.get("userId"), FEED_STORIES_LIMIT]);
    const urlOf = signer();
    return c.json({
      stories: await Promise.all(
        rows.map(async (row) => ({
          postId: row.post_id,
          author: { userId: row.author_id, nickname: row.nickname },
          imageUrl: await urlOf(row.r2_key),
        })),
      ),
    });
  });

  routes.post("/v1/posts", auth, switchOn, async (c) => {
    const input = readPostInput(await readJsonObject(c));
    if (!input) return badRequest(c, "invalid_body");
    if (!input.lookId) return notFound(c);
    const at = now();
    const [row] = await db.query<{ error_code: string | null; post_id: string | null; created: boolean | null }>(
      "SELECT * FROM nuno_create_post($1, $2, $3, $4, $5::text[], $6, $7, $8, $9, $10::date, $11)",
      [
        c.get("userId"),
        input.lookId,
        input.title,
        input.body,
        input.tags,
        input.sponsored,
        input.visibility,
        input.clientRequestId,
        input.challengeId,
        kstWeekStart(at),
        at,
      ],
    );
    if (!row) throw new Error("nuno_create_post 가 행을 주지 않았다");
    if (row.error_code) {
      const status = REJECTIONS[row.error_code];
      if (!status) throw new Error(`nuno_create_post 가 모르는 값을 주었다: ${row.error_code}`);
      return c.json({ error: row.error_code }, status);
    }
    return c.json({ postId: row.post_id }, row.created ? 201 : 200);
  });

  routes.get("/v1/posts/:postId", auth, switchOn, async (c) => {
    const postId = c.req.param("postId");
    if (!UUID.test(postId)) return notFound(c);
    const viewer = c.get("userId");
    const [row] = await db.query<
      CardRow & { body: string; tags: string[]; visibility: string; worn_items: unknown[] }
    >("SELECT * FROM nuno_post_detail($1, $2)", [postId, viewer]);
    if (!row) return notFound(c);
    const [card] = await withPostStates(db, viewer, [await cardOf(row, viewer, signer())]);
    return c.json({
      ...card,
      body: row.body,
      tags: row.tags,
      visibility: row.visibility,
      wornItems: row.worn_items,
    });
  });

  // 내 게시물과 내 댓글 지우기는 스위치가 꺼진 동안에도 받는다. 다시 켰을 때 지우려던 글이 보이지 않게 한다.
  routes.delete("/v1/posts/:postId", auth, async (c) => {
    const postId = c.req.param("postId");
    if (!UUID.test(postId)) return notFound(c);
    const [row] = await db.query<{ deleted: boolean }>("SELECT nuno_delete_post($1, $2) AS deleted", [
      c.get("userId"),
      postId,
    ]);
    return row?.deleted ? c.body(null, 204) : notFound(c);
  });

  routes.post("/v1/posts/:postId/hide", auth, switchOn, async (c) => {
    const postId = c.req.param("postId");
    if (!UUID.test(postId)) return notFound(c);
    const [row] = await db.query<{ outcome: string }>("SELECT nuno_hide_post($1, $2, $3) AS outcome", [
      c.get("userId"),
      postId,
      now(),
    ]);
    if (row?.outcome === "hidden") return c.body(null, 204);
    if (row?.outcome === "account_inactive") return c.json({ error: "account_inactive" }, 403);
    return notFound(c);
  });

  routes.get("/v1/posts/:postId/comments", auth, switchOn, async (c) => {
    const postId = c.req.param("postId");
    if (!UUID.test(postId)) return notFound(c);
    const cursor = decodeCursor(c.req.query("cursor"));
    if (cursor === "invalid") return badRequest(c, "invalid_cursor");
    const viewer = c.get("userId");
    // 닫힌 게시물은 빈 목록이 아니라 상세와 같은 404 다. 시트 제목의 수는 상세와 같은 보이는 댓글 수다.
    const [open] = await db.query<{ comment_count: number }>(
      "SELECT comment_count FROM nuno_post_detail($1, $2)",
      [postId, viewer],
    );
    if (!open) return notFound(c);
    const rows = await db.query<{
      comment_id: string;
      author_id: string;
      nickname: string | null;
      body: string;
      created_at: Date;
      cursor_at: string;
      is_post_author: boolean;
      author_liked: boolean;
    }>("SELECT * FROM nuno_post_comments($1, $2, $3::timestamptz, $4, $5)", [
      postId,
      viewer,
      cursor?.at ?? null,
      cursor?.id ?? null,
      COMMENT_PAGE_SIZE,
    ]);
    const last = rows.at(-1);
    return c.json({
      total: open.comment_count,
      nextCursor: rows.length === COMMENT_PAGE_SIZE && last ? encodeCursor(last.cursor_at, last.comment_id) : null,
      comments: await withCommentLikes(
        db,
        viewer,
        rows.map((row) => ({
          commentId: row.comment_id,
          author: { userId: row.author_id, nickname: row.nickname },
          body: row.body,
          createdAt: new Date(row.created_at).toISOString(),
          isPostAuthor: row.is_post_author,
          authorLiked: row.author_liked,
          isMine: row.author_id === viewer,
        })),
      ),
    });
  });

  routes.post("/v1/posts/:postId/comments", auth, switchOn, async (c) => {
    const postId = c.req.param("postId");
    const body = readCommentBody(await readJsonObject(c));
    if (body === null) return badRequest(c, "invalid_body");
    if (!UUID.test(postId)) return notFound(c);
    const [row] = await db.query<{ error_code: string | null; comment_id: string | null }>(
      "SELECT * FROM nuno_add_comment($1, $2, $3, $4)",
      [c.get("userId"), postId, body, now()],
    );
    if (!row) throw new Error("nuno_add_comment 가 행을 주지 않았다");
    if (row.error_code) {
      const status = REJECTIONS[row.error_code];
      if (!status) throw new Error(`nuno_add_comment 가 모르는 값을 주었다: ${row.error_code}`);
      return c.json({ error: row.error_code }, status);
    }
    return c.json({ commentId: row.comment_id }, 201);
  });

  routes.delete("/v1/comments/:commentId", auth, async (c) => {
    const commentId = c.req.param("commentId");
    if (!UUID.test(commentId)) return notFound(c);
    const [row] = await db.query<{ done: boolean }>("SELECT nuno_delete_comment($1, $2) AS done", [
      c.get("userId"),
      commentId,
    ]);
    return row?.done ? c.body(null, 204) : notFound(c);
  });

  routes.post("/v1/comments/:commentId/hide", auth, switchOn, async (c) => {
    const commentId = c.req.param("commentId");
    if (!UUID.test(commentId)) return notFound(c);
    const [row] = await db.query<{ done: boolean }>("SELECT nuno_hide_comment($1, $2, $3) AS done", [
      c.get("userId"),
      commentId,
      now(),
    ]);
    return row?.done ? c.body(null, 204) : notFound(c);
  });

  // 룩북 크게 보기 「게시물 보기」. 그 결과로 올린 내 게시물 가운데 가장 최근 것이고, 없으면 null 이다.
  routes.get("/v1/me/posts/by-result/:resultId", auth, switchOn, async (c) => {
    const resultId = c.req.param("resultId");
    if (!UUID.test(resultId)) return notFound(c);
    const [row] = await db.query<{ post_id: string | null }>("SELECT nuno_my_result_post($1, $2) AS post_id", [
      c.get("userId"),
      resultId,
    ]);
    return c.json({ postId: row?.post_id ?? null });
  });

  /** 한 사람의 게시물 한 쪽. count 는 보는 사람에게 열린 전체 수다 */
  const userPosts = async (c: Context<AuthEnv>, owner: string) => {
    const viewer = c.get("userId");
    const cursor = decodeCursor(c.req.query("cursor"));
    if (cursor === "invalid") return badRequest(c, "invalid_cursor");
    // 남의 프로필이 닫혀 있으면 프로필과 같은 404 다.
    if (owner !== viewer) {
      const [open] = await db.query("SELECT 1 FROM nuno_social_profile($1, $2)", [owner, viewer]);
      if (!open) return notFound(c);
    }
    const rows = await db.query<{
      post_id: string;
      title: string;
      r2_key: string;
      created_at: Date;
      comment_count: number;
      sponsored: boolean;
      cursor_at: string;
      total: number;
    }>("SELECT * FROM nuno_user_posts($1, $2, $3::timestamptz, $4, $5)", [
      owner,
      viewer,
      cursor?.at ?? null,
      cursor?.id ?? null,
      USER_POSTS_LIMIT,
    ]);
    const count = rows[0]?.total ?? 0;
    const last = rows.at(-1);
    const urlOf = signer();
    return c.json({
      count,
      posts: await withPostStates(
        db,
        viewer,
        await Promise.all(
          rows.map(async (row) => ({
            postId: row.post_id,
            imageUrl: await urlOf(row.r2_key),
            title: row.title,
            createdAt: new Date(row.created_at).toISOString(),
            commentCount: row.comment_count,
            sponsored: row.sponsored,
          })),
        ),
      ),
      nextCursor: rows.length === USER_POSTS_LIMIT && last ? encodeCursor(last.cursor_at, last.post_id) : null,
    });
  };

  routes.get("/v1/users/:userId/posts", auth, switchOn, async (c) => {
    const owner = c.req.param("userId");
    return UUID.test(owner) ? userPosts(c, owner) : notFound(c);
  });

  // 마이 「내 게시물」. 「나만 보기」 로 올린 것도 준다.
  routes.get("/v1/me/posts", auth, switchOn, (c) => userPosts(c, c.get("userId")));

  return routes;
}
