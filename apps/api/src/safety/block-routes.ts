import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";

export interface BlockDeps {
  db: SqlClient;
  now: () => Date;
}

interface BlockRow {
  blocked_id: string;
  nickname: string | null;
  created_at: Date;
}

/** 「설정」 의 「차단 목록」 과 「차단 풀기」. 차단을 만드는 주소는 공유 받는 화면과 함께 T9 에서 단다. */
export function blockRoutes({ db, now }: BlockDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.get("/v1/blocks", requireUser(db, now), async (c) => {
    const rows = await db.query<BlockRow>(
      "SELECT blocked_id, nickname, created_at FROM nuno_list_blocks($1)",
      [c.get("userId")],
    );
    return c.json({
      blocks: rows.map((row) => ({
        userId: row.blocked_id,
        name: row.nickname,
        blockedAt: row.created_at.toISOString(),
      })),
    });
  });

  // 없는 차단을 풀어도 같은 응답이다. 남의 차단이 있는지 알려 주지 않는다.
  routes.post("/v1/blocks/:userId/remove", requireUser(db, now), async (c) => {
    const blocked = c.req.param("userId");
    if (UUID.test(blocked)) {
      await db.query("SELECT nuno_unblock($1, $2)", [c.get("userId"), blocked]);
    }
    return c.body(null, 204);
  });

  return routes;
}
