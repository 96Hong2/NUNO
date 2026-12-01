import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { EVENTS_PER_DAY, parseEvents } from "./events.ts";

export interface UsageDeps {
  db: SqlClient;
  now: () => Date;
}

/**
 * `POST /v1/events`: 앱이 기기에 쌓은 사용 이벤트를 올린다. 세션이 있어야 하므로 가입 전 이벤트는 오지 않는다.
 * 같은 이벤트 ID 를 다시 받으면 넣지 않고 성공으로 답한다. 앱은 그 묶음을 올린 것으로 적는다.
 */
export function usageRoutes({ db, now }: UsageDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.post("/v1/events", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const at = now();
    const events = body ? parseEvents(body, at) : null;
    if (!events) return badRequest(c, "invalid_body");
    const [row] = await db.query<{ accepted: number; error_code: string | null }>(
      "SELECT accepted, error_code FROM nuno_record_events($1, $2::jsonb, $3, $4)",
      [c.get("userId"), JSON.stringify(events), at, EVENTS_PER_DAY],
    );
    if (row?.error_code === "event_limit") return c.json({ error: "event_limit" }, 429);
    if (row?.error_code === "account_inactive") return c.json({ error: "account_inactive" }, 403);
    return c.json({ accepted: row?.accepted ?? 0 });
  });

  return routes;
}
