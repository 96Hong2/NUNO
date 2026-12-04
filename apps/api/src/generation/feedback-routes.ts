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

/** 「기타」 글 길이 상한. 판 0026 의 `result_feedback.note` CHECK 와 같다. */
const FEEDBACK_NOTE_MAX = 200;

/**
 * 「기타」 글을 앞뒤 공백을 걷어 준다. 없거나 비었으면 null, 꼴이 틀렸거나 상한을 넘으면 undefined 다.
 * 사유가 other 가 아닌데 글이 있으면 틀린 본문이다.
 */
function noteOf(reason: string, value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const note = value.trim();
  if (note.length === 0) return null;
  if (reason !== "other" || [...note].length > FEEDBACK_NOTE_MAX) return undefined;
  return note;
}

/**
 * 완성 룩 결과 화면의 「결과가 이상해요」 시트 「보내기」. 결과와 사용자당 한 줄이고 다시 보내면 사유와 글이 바뀐다.
 * 「기타」 는 사용자가 적은 글(`note`)을 함께 받는다.
 * 신고와 달리 결과를 숨기지 않고 운영자에게 알리지 않는다.
 */
export function resultFeedbackRoutes({ db, now }: ResultFeedbackDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.post("/v1/results/:resultId/feedback", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const reason = body?.reason;
    if (typeof reason !== "string" || !REASONS.has(reason)) return badRequest(c, "invalid_body");
    const note = noteOf(reason, body?.note);
    if (note === undefined) return badRequest(c, "invalid_body");
    // 꼴이 틀린 ID 는 없는 결과와 같은 404 다.
    const resultId = c.req.param("resultId");
    if (!UUID.test(resultId)) return c.json({ error: "not_found" }, 404);

    const [row] = await db.query<{ outcome: string }>(
      "SELECT nuno_submit_result_feedback($1, $2, $3, $4, $5) AS outcome",
      [c.get("userId"), resultId, reason, note, now()],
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
