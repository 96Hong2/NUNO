import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { UUID } from "./routes.ts";

export interface ResultFeedbackDeps {
  db: SqlClient;
  now: () => Date;
}

/** 의견 사유 코드. 판 0023 의 `result_feedback.reason` CHECK 와 같다. */
const REASONS = new Set(["wrong_garment", "body_face", "other"]);

/**
 * 완성 룩 결과 화면의 「결과가 이상해요」 시트 「보내기」. 결과와 사용자당 한 줄이고 다시 보내면 사유만 바뀐다.
 * 신고와 달리 결과를 숨기지 않고 운영자에게 알리지 않는다.
 */
export function resultFeedbackRoutes({ db, now }: ResultFeedbackDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.post("/v1/results/:resultId/feedback", requireUser(db, now), async (c) => {
    const reason = (await readJsonObject(c))?.reason;
    if (typeof reason !== "string" || !REASONS.has(reason)) return badRequest(c, "invalid_body");
    // 꼴이 틀린 ID 는 없는 결과와 같은 404 다.
    const resultId = c.req.param("resultId");
    if (!UUID.test(resultId)) return c.json({ error: "not_found" }, 404);

    const [row] = await db.query<{ outcome: string }>(
      "SELECT nuno_submit_result_feedback($1, $2, $3, $4) AS outcome",
      [c.get("userId"), resultId, reason, now()],
    );
    switch (row?.outcome) {
      case "saved":
        return c.json({ sent: true });
      case "not_found":
        return c.json({ error: "not_found" }, 404);
      case "account_inactive":
        return c.json({ error: "account_inactive" }, 403);
      default:
        throw new Error(`nuno_submit_result_feedback 가 모르는 값을 주었다: ${row?.outcome}`);
    }
  });

  return routes;
}
