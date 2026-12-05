import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import { SHARE_TOKEN } from "../share/public-routes.ts";

export interface BlockDeps {
  db: SqlClient;
  now: () => Date;
}

interface BlockRow {
  blocked_id: string;
  nickname: string | null;
}

/** 「설정」 의 「차단 목록」 과 「차단 풀기」, 앱 안 받는 화면과 남의 프로필의 「이 사용자 차단」. */
export function blockRoutes({ db, now }: BlockDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.get("/v1/blocks", requireUser(db, now), async (c) => {
    const rows = await db.query<BlockRow>("SELECT blocked_id, nickname FROM nuno_list_blocks($1)", [
      c.get("userId"),
    ]);
    return c.json({
      blocks: rows.map((row) => ({
        userId: row.blocked_id,
        name: row.nickname,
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

  // 공유 링크 주인을 차단한다. 응답에 상대 ID 를 넣지 않는다. 자기 링크면 400 self.
  routes.post("/v1/share-links/:token/block", requireUser(db, now), async (c) => {
    const token = c.req.param("token");
    if (!SHARE_TOKEN.test(token)) return c.json({ error: "not_found" }, 404);
    const [row] = await db.query<{ outcome: string }>("SELECT nuno_block($1, $2, $3) AS outcome", [
      c.get("userId"),
      token,
      now(),
    ]);
    const outcome = row?.outcome;
    if (outcome === "blocked") return c.json({ blocked: true });
    if (outcome === "self") return c.json({ error: "self" }, 400);
    if (outcome === "not_found") return c.json({ error: "not_found" }, 404);
    if (outcome === "account_inactive") return c.json({ error: "account_inactive" }, 403);
    throw new Error(`nuno_block 가 모르는 값을 주었다: ${outcome}`);
  });

  // 남의 프로필 「이 사용자 차단」. 열리지 않은 프로필도 차단한다. 없는 사용자는 404, 스위치가 꺼지면 503.
  routes.post("/v1/users/:userId/block", requireUser(db, now), async (c) => {
    const target = c.req.param("userId");
    if (!UUID.test(target)) return c.json({ error: "not_found" }, 404);
    const [row] = await db.query<{ outcome: string }>(
      "SELECT nuno_block_user($1, $2, $3) AS outcome",
      [c.get("userId"), target, now()],
    );
    const outcome = row?.outcome;
    if (outcome === "blocked") return c.json({ blocked: true });
    if (outcome === "self") return c.json({ error: "self" }, 400);
    if (outcome === "not_found") return c.json({ error: "not_found" }, 404);
    if (outcome === "account_inactive") return c.json({ error: "account_inactive" }, 403);
    if (outcome === "switch_off") return c.json({ error: "switch_off" }, 503);
    throw new Error(`nuno_block_user 가 모르는 값을 주었다: ${outcome}`);
  });

  return routes;
}
