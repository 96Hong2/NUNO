import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import {
  deadPage,
  isPreviewBot,
  lookTitle,
  reportDonePage,
  reportFormPage,
  sharePage,
  WEB_REPORT_REASONS,
  type WornItem,
} from "./page.ts";

export interface PublicShareDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
  /** 받는 화면 주소의 앞부분. 링크 주소는 `<앞부분>/l/<토큰>` 이다. */
  publicUrl: string;
  /** 웹 받는 화면의 「NUNO 에서 나도 입어 보기」 가 가는 주소 */
  appIntroUrl: string;
}

/** 공유 링크 토큰 꼴. 판 17 의 `share_links.token` CHECK 와 같다. 꼴이 틀리면 DB 를 부르지 않고 404 다. */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

/** 본 곳의 주소 글자 수 상한. 판 12 의 `reports.seen_url` CHECK 와 같다. */
const SEEN_URL_MAX = 2000;
const WEB_REASONS = new Set(WEB_REPORT_REASONS.map((option) => option.reason));

/** 받는 화면의 모든 응답(닫힌 링크 404 포함)에 붙인다. 공유를 중지하면 다음 요청부터 닫혀야 해 담아 두지 않는다. */
const NO_STORE = { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" };
const PAGE_HEADERS = {
  ...NO_STORE,
  "Content-Security-Policy":
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
};

interface ViewRow {
  worn_items: unknown;
  created_at: Date;
  copy_r2_key: string;
}

/** DB 함수가 이름과 분류 문자열만 골라 준 입은 옷 */
function wornItems(raw: unknown): WornItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { name, category } = item as { name?: unknown; category?: unknown };
    if (typeof name !== "string") return [];
    return [{ name, category: typeof category === "string" ? category : null }];
  });
}

/**
 * 로그인 없이 여는 받는 화면(`/l/:token`), 「AI 생성」 사본 그림, 웹 신고 양식과 앱 안 받는 화면 JSON.
 * 열 때마다 `nuno_view_share_link` 가 닫힘(중지, 신고, 정지, 삭제 신청, 옛 링크의 만료)을 본다.
 * 응답에는 룩, 결과의 ID 와 누끼 키를 싣지 않는다. 주인 ID 는 앱 안 받는 화면에서 주인 프로필이 열려 있을 때만 싣는다.
 * 조회 수는 사람이 연 HTML 에서만 오른다.
 */
export function publicShareRoutes(deps: PublicShareDeps): Hono<AuthEnv> {
  const { db, now, store, publicUrl, appIntroUrl } = deps;
  const routes = new Hono<AuthEnv>();
  const pageUrl = (token: string) => `${publicUrl}/l/${token}`;

  async function view(token: string, viewerId: string | null, count: boolean) {
    if (!SHARE_TOKEN.test(token)) return null;
    const [row] = await db.query<ViewRow>("SELECT * FROM nuno_view_share_link($1, $2, $3, $4)", [
      token,
      viewerId,
      count,
      now(),
    ]);
    return row ?? null;
  }

  const dead = (c: Context) => c.html(deadPage(appIntroUrl), 404, PAGE_HEADERS);

  routes.get("/l/:token", async (c) => {
    const token = c.req.param("token");
    // HEAD 와 미리보기 봇은 조회 수에 넣지 않는다.
    const count = c.req.method === "GET" && !isPreviewBot(c.req.header("User-Agent"));
    const row = await view(token, null, count);
    if (!row) return dead(c);
    const items = wornItems(row.worn_items);
    const html = sharePage({
      title: lookTitle(items),
      items,
      pageUrl: pageUrl(token),
      imageUrl: `${pageUrl(token)}/image.jpg`,
      reportUrl: `${pageUrl(token)}/report`,
      introUrl: appIntroUrl,
    });
    return c.html(html, 200, PAGE_HEADERS);
  });

  routes.get("/l/:token/image.jpg", async (c) => {
    const row = await view(c.req.param("token"), null, false);
    const bytes = row ? await store.read(row.copy_r2_key) : null;
    if (!bytes) return c.json({ error: "not_found" }, 404, NO_STORE);
    return c.body(Buffer.from(bytes), 200, {
      ...NO_STORE,
      "Content-Type": "image/jpeg",
      // 앱 웹(교차 출처 격리)의 받는 화면도 이 그림을 띄운다.
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
  });

  routes.get("/l/:token/report", async (c) => {
    const token = c.req.param("token");
    if (!(await view(token, null, false))) return dead(c);
    return c.html(
      reportFormPage({ actionUrl: `${pageUrl(token)}/report`, backUrl: pageUrl(token) }),
      200,
      PAGE_HEADERS,
    );
  });

  routes.post("/l/:token/report", async (c) => {
    const token = c.req.param("token");
    if (!SHARE_TOKEN.test(token)) return dead(c);
    const form: Record<string, unknown> = await c.req.parseBody().catch(() => ({}));
    const reason = form.reason;
    if (typeof reason !== "string" || !WEB_REASONS.has(reason)) {
      return c.html(
        reportFormPage({
          actionUrl: `${pageUrl(token)}/report`,
          backUrl: pageUrl(token),
          error: "신고 사유를 골라 주세요",
        }),
        400,
        PAGE_HEADERS,
      );
    }
    // 본 곳의 주소는 「앱 밖에서 봤어요」 일 때만 적는다. 다른 사유에 적은 값은 버린다.
    const rawSeen = typeof form.seenUrl === "string" ? form.seenUrl.trim() : "";
    const seenUrl =
      reason === "seen_outside" && rawSeen.length > 0 ? rawSeen.slice(0, SEEN_URL_MAX) : null;

    // 로그인이 없으므로 신고자는 비고 출처는 web 이다. 사유와 관계없이 숨기지 않고 사람이 확인한다.
    const [row] = await db.query<{ outcome: string }>(
      "SELECT outcome FROM nuno_report_share_link(NULL, $1, $2, $3, $4)",
      [token, reason, seenUrl, now()],
    );
    if (row?.outcome === "not_found") return dead(c);
    if (row?.outcome !== "created" && row?.outcome !== "duplicate") {
      throw new Error(`nuno_report_share_link 가 모르는 값을 주었다: ${row?.outcome}`);
    }
    return c.html(reportDonePage(pageUrl(token)), 200, PAGE_HEADERS);
  });

  // 앱 안 받는 화면. 로그인한 사람이 주인을 차단했으면 닫힌 링크와 같은 404 다.
  routes.get("/v1/share-links/:token/view", requireUser(db, now), async (c) => {
    const token = c.req.param("token");
    const row = await view(token, c.get("userId"), false);
    if (!row) return c.json({ error: "not_found" }, 404, NO_STORE);
    const items = wornItems(row.worn_items);
    // 만든 사람은 주인 프로필이 보는 사람에게 열려 있을 때만 넣는다(나만 보기, 차단, 스위치 꺼짐, 내 링크면 없다).
    const [owner] = await db.query<{ user_id: string; nickname: string | null }>(
      "SELECT user_id, nickname FROM nuno_share_link_owner($1, $2, $3)",
      [token, c.get("userId"), now()],
    );
    return c.json(
      {
        title: lookTitle(items),
        imageUrl: `${pageUrl(token)}/image.jpg`,
        wornItems: items,
        ...(owner ? { owner: { userId: owner.user_id, nickname: owner.nickname } } : {}),
      },
      200,
      NO_STORE,
    );
  });

  return routes;
}
