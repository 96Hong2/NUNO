import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import { feedOn } from "./feed-routes.ts";

export interface LikeDeps {
  db: SqlClient;
  now: () => Date;
}

const REJECTIONS: Record<string, 403 | 404 | 503> = {
  account_inactive: 403,
  not_found: 404,
  switch_off: 503,
};

/**
 * 게시물과 댓글 좋아요. 피드 스위치를 따르고, 남이 볼 수 없는 대상은 없는 대상과 같은 404 다.
 * 끄기는 대상이 닫혔어도 내 줄을 지우고 204 다.
 */
export function likeRoutes({ db, now }: LikeDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  const like = (fn: "nuno_like_post" | "nuno_like_comment") => async (c: Context<AuthEnv>) => {
    const id = c.req.param("id") ?? "";
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    if (!UUID.test(id)) return c.json({ error: "not_found" }, 404);
    const [row] = await db.query<{ outcome: string }>(`SELECT ${fn}($1, $2, $3) AS outcome`, [
      c.get("userId"),
      id,
      now(),
    ]);
    const outcome = row?.outcome ?? "";
    if (outcome === "liked") return c.json({ status: "liked" }, 201);
    if (outcome === "already") return c.json({ status: "already" }, 200);
    const status = REJECTIONS[outcome];
    if (!status) throw new Error(`${fn} 가 모르는 값을 주었다: ${outcome}`);
    return c.json({ error: outcome }, status);
  };
  const unlike = (fn: "nuno_unlike_post" | "nuno_unlike_comment") => async (c: Context<AuthEnv>) => {
    const id = c.req.param("id") ?? "";
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    if (UUID.test(id)) await db.query(`SELECT ${fn}($1, $2)`, [c.get("userId"), id]);
    return c.body(null, 204);
  };

  routes.put("/v1/posts/:id/like", auth, like("nuno_like_post"));
  routes.delete("/v1/posts/:id/like", auth, unlike("nuno_unlike_post"));
  routes.put("/v1/comments/:id/like", auth, like("nuno_like_comment"));
  routes.delete("/v1/comments/:id/like", auth, unlike("nuno_unlike_comment"));
  return routes;
}
