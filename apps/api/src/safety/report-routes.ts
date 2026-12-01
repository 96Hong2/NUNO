import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { SHARE_TOKEN } from "../share/public-routes.ts";
import type { OperatorAlert } from "./ports.ts";

export interface ReportDeps {
  db: SqlClient;
  now: () => Date;
  alerts: OperatorAlert;
}

/** 신고 사유 코드. 판 0012 의 `reports.reason` CHECK 와 같다. */
const REASONS = new Set([
  "child_safety",
  "impersonation",
  "identity_theft",
  "personal_info",
  "seen_outside",
  "sexual",
  "rights_infringement",
  "other",
]);
/** 본 곳의 주소 글자 수 상한. 판 0012 의 `reports.seen_url` CHECK 와 같다. */
const SEEN_URL_MAX = 2000;

const REJECTIONS: Record<string, 403 | 404 | 409> = {
  account_inactive: 403,
  not_found: 404,
  already_reported: 409,
};

/**
 * 「신고하기」 시트의 「신고 보내기」. 대상은 완성 룩 결과 하나다(결과 ID 나 공유 링크 토큰으로 가리킨다).
 * 같은 사람이 같은 결과를 다시 신고하면 요청 내용과 상관없이 409 already_reported 다.
 * 바로 숨기는 사유면 DB 함수가 결과를 숨기고, 여기서 운영자에게 바로 알린다.
 */
export function reportRoutes({ db, now, alerts }: ReportDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  /** 사유와 본 곳의 주소를 검사한다. 틀리면 null. */
  function reportBody(body: Record<string, unknown> | null) {
    const reason = body?.reason;
    const seenUrl = body?.seenUrl ?? null;
    if (typeof reason !== "string" || !REASONS.has(reason)) return null;
    if (
      seenUrl !== null &&
      (typeof seenUrl !== "string" ||
        reason !== "seen_outside" ||
        seenUrl.length === 0 ||
        seenUrl.length > SEEN_URL_MAX)
    ) {
      return null;
    }
    return { reason, seenUrl };
  }

  /** DB 함수의 결과를 응답으로 바꾼다. 바로 숨겼으면 운영자에게 알린다. */
  async function respond(
    c: Context<AuthEnv>,
    row: { report_id: string | null; outcome: string } | undefined,
    fn: string,
  ) {
    if (!row) throw new Error(`${fn} 가 행을 주지 않았다`);
    const rejected = REJECTIONS[row.outcome];
    if (rejected) return c.json({ error: row.outcome }, rejected);
    if (row.outcome !== "created" && row.outcome !== "hidden") {
      throw new Error(`${fn} 가 모르는 값을 주었다: ${row.outcome}`);
    }

    if (row.outcome === "hidden" && row.report_id) {
      // 알림이 실패해도 신고와 숨김은 이미 적었다. 24시간 밀림 알림이 한 번 더 잡는다.
      await alerts
        .send({
          kind: "report_hidden",
          ref: row.report_id,
          message: "바로 숨기는 사유의 신고가 들어와 완성 룩을 숨겼어요",
        })
        .catch((error: unknown) => console.error("운영자 알림 실패(신고 숨김)", error));
    }
    return c.json({ reported: true }, 201);
  }

  routes.post("/v1/reports", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const targetId = body?.targetId;
    const report = reportBody(body);
    if (body?.targetKind !== "generation_result" || !report) return badRequest(c, "invalid_body");
    // 꼴이 틀린 ID 는 없는 결과와 같은 404 다.
    if (typeof targetId !== "string" || !UUID.test(targetId)) {
      return c.json({ error: "not_found" }, 404);
    }

    const [row] = await db.query<{ report_id: string | null; outcome: string }>(
      "SELECT * FROM nuno_submit_report($1, $2, $3, $4, $5)",
      [c.get("userId"), targetId, report.reason, report.seenUrl, now()],
    );
    return respond(c, row, "nuno_submit_report");
  });

  // 앱 안 받는 화면의 「이 콘텐츠 신고하기」. 토큰이 가리키는 결과를 같은 결과 신고로 넣는다.
  // 그래서 같은 룩을 다른 링크로 다시 신고해도 409 already_reported 다. 닫힌 링크는 404 다.
  routes.post("/v1/share-links/:token/report", requireUser(db, now), async (c) => {
    const report = reportBody(await readJsonObject(c));
    if (!report) return badRequest(c, "invalid_body");
    const token = c.req.param("token");
    if (!SHARE_TOKEN.test(token)) return c.json({ error: "not_found" }, 404);

    const [row] = await db.query<{ report_id: string | null; outcome: string }>(
      "SELECT * FROM nuno_report_share_link($1, $2, $3, $4, $5)",
      [c.get("userId"), token, report.reason, report.seenUrl, now()],
    );
    return respond(c, row, "nuno_report_share_link");
  });

  return routes;
}
