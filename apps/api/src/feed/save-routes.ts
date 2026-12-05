import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import type { ResultStore } from "../generation/ports.ts";
import { badRequest } from "../http/request-body.ts";
import { withPostStates } from "./likes.ts";
import { decodeCursor, encodeCursor, feedOn, postCardOf, urlSigner, type CardRow } from "./post-card.ts";

export interface SaveDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 「저장」 화면 한 쪽 게시물 수. `limit` 으로 더 적게만 받을 수 있다(마이 「게시물 저장 N개」 는 1) */
export const SAVED_POSTS_PAGE = 30;

const REJECTIONS: Record<string, 403 | 404 | 503> = {
  account_inactive: 403,
  not_found: 404,
  switch_off: 503,
};

/** 쪽 크기. 없으면 SAVED_POSTS_PAGE, 1~SAVED_POSTS_PAGE 정수가 아니면 null */
function readLimit(raw: string | undefined): number | null {
  if (raw === undefined) return SAVED_POSTS_PAGE;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const limit = Number(raw);
  return limit >= 1 && limit <= SAVED_POSTS_PAGE ? limit : null;
}

/**
 * 게시물 저장과 「저장」 화면의 두 목록(저장한 게시물, 좋아요한 게시물). 모두 피드 스위치를 따른다.
 * 남이 볼 수 없는 게시물은 없는 게시물과 같은 404 이고, 목록에서는 빠진다. 해제는 닫힌 게시물이어도 내 줄을 지운다.
 */
export function saveRoutes({ db, now, store }: SaveDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  routes.put("/v1/posts/:id/save", auth, async (c) => {
    const id = c.req.param("id");
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const [row] = await db.query<{ outcome: string }>("SELECT nuno_save_post($1, $2, $3) AS outcome", [
      c.get("userId"),
      id,
      now(),
    ]);
    const outcome = row?.outcome ?? "";
    if (outcome === "saved") return c.json({ status: "saved" }, 201);
    if (outcome === "already") return c.json({ status: "already" }, 200);
    const status = REJECTIONS[outcome];
    if (!status) throw new Error(`nuno_save_post 가 모르는 값을 주었다: ${outcome}`);
    return c.json({ error: outcome }, status);
  });

  routes.delete("/v1/posts/:id/save", auth, async (c) => {
    const id = c.req.param("id");
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    if (UUID.test(id)) await db.query("SELECT nuno_unsave_post($1, $2)", [c.get("userId"), id]);
    return c.body(null, 204);
  });

  const list = (fn: "nuno_saved_posts" | "nuno_liked_posts") => async (c: Context<AuthEnv>) => {
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    const cursor = decodeCursor(c.req.query("cursor"));
    if (cursor === "invalid") return badRequest(c, "invalid_cursor");
    const limit = readLimit(c.req.query("limit"));
    if (limit === null) return badRequest(c, "invalid_limit");
    const viewer = c.get("userId");
    const rows = await db.query<CardRow & { cursor_at: string; total: number }>(
      `SELECT * FROM ${fn}($1, $2::timestamptz, $3, $4)`,
      [viewer, cursor?.at ?? null, cursor?.id ?? null, limit],
    );
    const urlOf = urlSigner(store, now);
    const last = rows.at(-1);
    // 마지막 쪽 너머를 부르면 줄이 없어 수를 모른다. 그때는 수 없이 빈 목록을 준다(앱은 첫 쪽 수를 쓴다).
    return c.json({
      total: rows[0]?.total ?? (cursor ? null : 0),
      posts: await withPostStates(db, viewer, await Promise.all(rows.map((row) => postCardOf(row, viewer, urlOf)))),
      nextCursor: rows.length === limit && last ? encodeCursor(last.cursor_at, last.post_id) : null,
    });
  };

  routes.get("/v1/me/saved-posts", auth, list("nuno_saved_posts"));
  routes.get("/v1/me/liked-posts", auth, list("nuno_liked_posts"));
  return routes;
}
