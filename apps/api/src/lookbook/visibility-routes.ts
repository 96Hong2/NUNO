import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";

export interface VisibilityDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/**
 * 대표 룩 수 상한. 등급 기능 전이라 가입 등급(자수정)의 값으로 고정한다.
 * 앱 `FEATURED_LOOKS_MAX`(`@nuno/lookbook`)와 같다. 등급이 생기면 사용자별 상한으로 바꾼다.
 */
export const FEATURED_LOOKS_MAX = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VISIBILITIES = new Set(["public", "partial", "private"]);

const ERRORS: Record<string, 400 | 404 | 409 | 503> = {
  switch_off: 503,
  not_found: 404,
  invalid_visibility: 400,
  no_looks_picked: 400,
  invalid_look: 400,
  not_partial: 409,
  not_in_lookbook: 409,
  too_many_featured: 400,
  duplicate_look: 400,
  look_not_public: 409,
};

const refuse = (c: Context, code: string) => c.json({ error: code }, ERRORS[code] ?? 400);

const uuidList = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((id) => typeof id === "string" && UUID.test(id))
    ? (value as string[])
    : null;

/** 룩북 공개 범위, 「이 룩 비공개」 칩, 「공개하기」, 대표 룩. 쓰기는 판 29 의 함수로만 한다. */
export function visibilityRoutes({ db, now, store }: VisibilityDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  routes.put("/v1/lookbooks/:lookbookId/visibility", auth, async (c) => {
    const id = c.req.param("lookbookId");
    if (!UUID.test(id)) return refuse(c, "not_found");
    const body = await readJsonObject(c);
    const visibility = body?.visibility;
    if (typeof visibility !== "string" || !VISIBILITIES.has(visibility)) {
      return refuse(c, "invalid_visibility");
    }
    const lookIds = body?.lookIds === undefined ? [] : uuidList(body.lookIds);
    if (lookIds === null) return refuse(c, "invalid_look");
    const [row] = await db.query<{
      error_code: string | null;
      public_count: number;
      unfeatured: number;
    }>("SELECT * FROM nuno_set_lookbook_visibility($1, $2, $3, $4::uuid[])", [
      c.get("userId"),
      id,
      visibility,
      lookIds,
    ]);
    if (!row || row.error_code) return refuse(c, row?.error_code ?? "not_found");
    return c.json({ visibility, publicCount: row.public_count, unfeatured: row.unfeatured });
  });

  routes.put("/v1/looks/:lookId/public", auth, async (c) => {
    const id = c.req.param("lookId");
    if (!UUID.test(id)) return refuse(c, "not_found");
    const on = (await readJsonObject(c))?.on;
    if (typeof on !== "boolean") return badRequest(c, "invalid_body");
    const [row] = await db.query<{ error_code: string | null; unfeatured: number }>(
      "SELECT * FROM nuno_set_look_public($1, $2, $3)",
      [c.get("userId"), id, on],
    );
    if (!row || row.error_code) return refuse(c, row?.error_code ?? "not_found");
    return c.json({ on, unfeatured: row.unfeatured });
  });

  routes.post("/v1/looks/:lookId/publish", auth, async (c) => {
    const id = c.req.param("lookId");
    if (!UUID.test(id)) return refuse(c, "not_found");
    const [row] = await db.query<{
      error_code: string | null;
      lookbook_id: string | null;
      lookbook_title: string | null;
    }>("SELECT * FROM nuno_publish_look($1, $2)", [c.get("userId"), id]);
    if (!row || row.error_code) return refuse(c, row?.error_code ?? "not_found");
    return c.json({ lookbookId: row.lookbook_id, lookbookTitle: row.lookbook_title });
  });

  routes.get("/v1/featured-looks", auth, async (c) => {
    const userId = c.get("userId");
    // 결과마다 한 줄. 무대에서 「입은 옷」 을 열 줄은 공개 줄을 먼저, 그다음 이른 줄이다.
    const rows = await db.query<{
      result_id: string;
      position: number;
      look_id: string;
      lookbook_id: string | null;
      r2_key: string;
      worn_items: unknown[];
    }>(
      `SELECT f.result_id, f.slot AS position, l.id AS look_id, l.lookbook_id, r.r2_key, l.worn_items
       FROM nuno_featured_looks($1) f
       JOIN generation_results r ON r.user_id = $1 AND r.id = f.result_id
       JOIN LATERAL (
         SELECT o.id, o.lookbook_id, o.worn_items FROM looks o
         WHERE o.user_id = $1 AND o.result_id = f.result_id
         ORDER BY nuno_look_row_public(o.id) DESC, o.saved_at, o.id
         LIMIT 1
       ) l ON true
       ORDER BY f.slot`,
      [userId],
    );
    return c.json({
      max: FEATURED_LOOKS_MAX,
      looks: await Promise.all(
        rows.map(async (row) => ({
          resultId: row.result_id,
          lookId: row.look_id,
          lookbookId: row.lookbook_id,
          position: row.position,
          imageUrl: (await store.signedUrl(row.r2_key, now())).url,
          wornItems: row.worn_items,
        })),
      ),
    });
  });

  routes.put("/v1/featured-looks", auth, async (c) => {
    const resultIds = uuidList((await readJsonObject(c))?.resultIds);
    if (resultIds === null) return refuse(c, "look_not_public");
    const [row] = await db.query<{ error: string | null }>(
      "SELECT nuno_set_featured_looks($1, $2::uuid[], $3) AS error",
      [c.get("userId"), resultIds, FEATURED_LOOKS_MAX],
    );
    if (row?.error) return refuse(c, row.error);
    return c.json({ max: FEATURED_LOOKS_MAX, resultIds });
  });

  return routes;
}
