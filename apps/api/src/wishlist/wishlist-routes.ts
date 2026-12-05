import { Hono, type Context, type Next } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";

export interface WishlistDeps {
  db: SqlClient;
  now: () => Date;
}

/** 「찜 N」 한 번에 받는 옷 수 */
export const WISH_BATCH_MAX = 20;

const KINDS = new Set(["sample", "market"]);
/** 기본 제공 옷 키(w01 꼴)와 마켓 상품 ID(hair:side-braid 꼴) */
const SAMPLE_KEY = /^w[0-9]{2,3}$/;
const MARKET_KEY = /^(hair|makeup):[a-z0-9-]{1,40}$/;

const validKey = (kind: string, key: string) =>
  kind === "sample" ? SAMPLE_KEY.test(key) : kind === "market" && MARKET_KEY.test(key);

const REJECTIONS: Record<string, 400 | 403 | 404 | 503> = {
  account_inactive: 403,
  invalid_item: 400,
  not_found: 404,
  switch_off: 503,
};

/** 찜 스위치가 켜졌는지. 마켓 상품 찜은 함수가 twin_market 도 본다 */
async function wishlistOn(db: SqlClient): Promise<boolean> {
  const [row] = await db.query<{ enabled: boolean }>(
    "SELECT enabled FROM feature_switches WHERE key = 'wishlist'",
  );
  return row?.enabled === true;
}

/**
 * 찜(기본 제공 옷, 트윈 마켓 상품). 옷장 「담은 옷」 과 다른 목록이다. 쓰기와 읽기는 판 36 의 함수로만 한다.
 * 찜한 사람 수는 내지만 누가 찜했는지는 어느 주소도 내지 않는다.
 */
export function wishlistRoutes({ db, now }: WishlistDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const switchOn = async (c: Context<AuthEnv>, next: Next) => {
    if (!(await wishlistOn(db))) return c.json({ error: "switch_off" }, 503);
    await next();
  };
  const rejected = (c: Context, code: string) => {
    const status = REJECTIONS[code];
    if (!status) throw new Error(`찜 함수가 모르는 값을 주었다: ${code}`);
    return c.json({ error: code }, status);
  };

  routes.get("/v1/me/wishlist", auth, switchOn, async (c) => {
    const rows = await db.query<{ item_kind: string; item_key: string; created_at: Date }>(
      "SELECT * FROM nuno_wishlist($1)",
      [c.get("userId")],
    );
    return c.json({
      items: rows.map((row) => ({
        kind: row.item_kind,
        key: row.item_key,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  });

  routes.post("/v1/me/wishlist/batch", auth, switchOn, async (c) => {
    const body = await readJsonObject(c);
    const keys = body?.keys;
    if (
      body?.kind !== "sample" ||
      !Array.isArray(keys) ||
      keys.length === 0 ||
      keys.length > WISH_BATCH_MAX ||
      !keys.every((key) => typeof key === "string" && SAMPLE_KEY.test(key))
    ) {
      return badRequest(c, "invalid_item");
    }
    const [row] = await db.query<{ error_code: string | null; added: number | null; already: number | null }>(
      "SELECT * FROM nuno_wish_batch($1, $2::text[], $3)",
      [c.get("userId"), keys, now()],
    );
    if (!row) throw new Error("nuno_wish_batch 가 행을 주지 않았다");
    if (row.error_code) return rejected(c, row.error_code);
    return c.json({ added: row.added ?? 0, already: row.already ?? 0 });
  });

  routes.put("/v1/me/wishlist/:kind/:key", auth, switchOn, async (c) => {
    const { kind, key } = c.req.param();
    if (!KINDS.has(kind) || !validKey(kind, key)) return badRequest(c, "invalid_item");
    const [row] = await db.query<{ outcome: string }>("SELECT nuno_wish_add($1, $2, $3, $4) AS outcome", [
      c.get("userId"),
      kind,
      key,
      now(),
    ]);
    if (row?.outcome === "wished") return c.json({ status: "wished" }, 201);
    if (row?.outcome === "already") return c.json({ status: "already" }, 200);
    return rejected(c, row?.outcome ?? "");
  });

  routes.delete("/v1/me/wishlist/:kind/:key", auth, switchOn, async (c) => {
    const { kind, key } = c.req.param();
    if (!KINDS.has(kind) || !validKey(kind, key)) return badRequest(c, "invalid_item");
    await db.query("SELECT nuno_wish_remove($1, $2, $3)", [c.get("userId"), kind, key]);
    return c.body(null, 204);
  });

  routes.get("/v1/wishlist/:kind/:key", auth, switchOn, async (c) => {
    const { kind, key } = c.req.param();
    if (!KINDS.has(kind) || !validKey(kind, key)) return badRequest(c, "invalid_item");
    if (kind === "market") {
      const [market] = await db.query<{ enabled: boolean }>(
        "SELECT enabled FROM feature_switches WHERE key = 'twin_market'",
      );
      if (market?.enabled !== true) return c.json({ error: "switch_off" }, 503);
    }
    const [row] = await db.query<{ wish_count: number; wished: boolean }>(
      "SELECT * FROM nuno_wish_state($1, $2, $3)",
      [c.get("userId"), kind, key],
    );
    return c.json({ count: row?.wish_count ?? 0, wished: row?.wished ?? false });
  });

  return routes;
}
