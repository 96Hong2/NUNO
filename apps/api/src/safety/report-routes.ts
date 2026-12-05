import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import { feedOn } from "../feed/feed-routes.ts";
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

type ReportTarget = "generation_result" | "post" | "comment";

/** 신고 대상 종류마다 부르는 DB 함수. 게시물과 댓글은 판 34 다 */
const REPORT_FUNCTIONS: Record<ReportTarget, string> = {
  generation_result: "nuno_submit_report",
  post: "nuno_report_post",
  comment: "nuno_report_comment",
};

/** 바로 숨겼을 때 운영자 알림 문구 */
const HIDDEN_ALERTS: Record<ReportTarget, string> = {
  generation_result: "바로 숨기는 사유의 신고가 들어와 완성 룩을 숨겼어요",
  post: "바로 숨기는 사유의 신고가 들어와 게시물과 그 완성 룩을 숨겼어요",
  comment: "바로 숨기는 사유의 신고가 들어와 댓글을 숨겼어요",
};

const isTarget = (value: unknown): value is ReportTarget =>
  value === "generation_result" || value === "post" || value === "comment";

const REJECTIONS: Record<string, 403 | 404 | 409> = {
  account_inactive: 403,
  not_found: 404,
  already_reported: 409,
};

/**
 * 「신고하기」 시트의 「신고 보내기」. 대상은 완성 룩 결과(결과 ID 나 공유 링크 토큰), 게시물, 댓글 하나다.
 * 같은 사람이 같은 대상을 다시 신고하면 요청 내용과 상관없이 409 already_reported 다.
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
    target: ReportTarget = "generation_result",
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
          message: HIDDEN_ALERTS[target],
        })
        .catch((error: unknown) => console.error("운영자 알림 실패(신고 숨김)", error));
    }
    return c.json({ reported: true }, 201);
  }

  routes.post("/v1/reports", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const targetId = body?.targetId;
    const report = reportBody(body);
    const target = body?.targetKind;
    if (!isTarget(target) || !report) return badRequest(c, "invalid_body");
    // 게시물과 댓글 신고는 피드 스위치가 꺼지면 피드 주소와 같은 503 이다.
    if (target !== "generation_result" && !(await feedOn(db))) {
      return c.json({ error: "switch_off" }, 503);
    }
    // 꼴이 틀린 ID 는 없는 대상과 같은 404 다.
    if (typeof targetId !== "string" || !UUID.test(targetId)) {
      return c.json({ error: "not_found" }, 404);
    }

    const fn = REPORT_FUNCTIONS[target];
    const [row] = await db.query<{ report_id: string | null; outcome: string }>(
      `SELECT * FROM ${fn}($1, $2, $3, $4, $5)`,
      [c.get("userId"), targetId, report.reason, report.seenUrl, now()],
    );
    return respond(c, row, fn, target);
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
