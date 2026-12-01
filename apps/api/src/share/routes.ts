import { Hono, type Context } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import { UUID } from "../generation/routes.ts";
import { badRequest, readJsonObject, text } from "../http/request-body.ts";
import type { AiLabeler } from "./ports.ts";

export interface ShareDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
  labeler: AiLabeler;
  /** 링크 토큰. composition 이 24바이트 난수의 base64url 로 만든다. */
  newToken: () => string;
  /** 링크 ID(uuid). 사본 키에도 쓴다. */
  newId: () => string;
  /** 받는 화면 주소의 앞부분. 링크 주소는 `<앞부분>/l/<토큰>` 이다. */
  publicUrl: string;
  /** 웹 받는 화면의 「NUNO 에서 나도 입어 보기」 가 가는 주소. 없으면 앱 주소 방식 `nuno://` 다. */
  appIntroUrl?: string;
}

/** 앱이 보내는 요청 ID 글자 수 상한. 판 17 의 `share_links.client_request_id` CHECK 와 같다. */
const CLIENT_REQUEST_ID_MAX = 128;
/** 같은 요청 ID 의 앞선 호출이 사본을 쓰는 동안 기다리는 시간 */
const PENDING_WAIT_MS = 3000;
const PENDING_POLL_MS = 100;

const REJECTIONS: Record<string, 400 | 403 | 404 | 503> = {
  account_inactive: 403,
  switch_off: 503,
  not_found: 404,
  report_blocked: 403,
  invalid_expiry: 400,
};

interface CreatedRow {
  link_id: string | null;
  token: string | null;
  created_at: Date | null;
  expires_at: Date | null;
  copy_r2_key: string | null;
  result_key: string | null;
  reused: boolean;
  error_code: string | null;
}

interface ListRow {
  link_id: string;
  token: string;
  look_id: string;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  open_count: number;
  result_key: string | null;
}

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 「공유 링크 만들기」, 「내 공유 링크」, 「공유 중지」. 사용자 ID 는 세션에서만 얻는다.
 * 만들기는 저장한 룩 ID 만 받는다. 본문의 다른 칸(그림 바이트, 그림 주소, 다른 결과 ID)은 읽지 않고,
 * 사본은 서버에 저장된 그 룩의 원본에 「AI 생성」 을 얹어 만든다.
 */
export function shareRoutes(deps: ShareDeps): Hono<AuthEnv> {
  const { db, now, store, labeler, newToken, newId, publicUrl } = deps;
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const linkUrl = (token: string) => `${publicUrl}/l/${token}`;

  /** 사본을 못 쓴 링크를 지운다. 지우지 못해도(그 사이 닫힘) 원래 오류를 그대로 낸다. */
  const discard = (userId: string, linkId: string) =>
    db
      .query("SELECT nuno_discard_share_link($1, $2)", [userId, linkId])
      .catch((error: unknown) => console.error("공유 링크 되돌리기 실패", error));

  /** 같은 요청 ID 의 앞선 호출이 사본을 다 쓸 때까지 기다린다. 다 쓰면 true. */
  async function copyReady(key: string): Promise<boolean> {
    for (let waited = 0; ; waited += PENDING_POLL_MS) {
      if (await store.read(key)) return true;
      if (waited >= PENDING_WAIT_MS) return false;
      await sleep(PENDING_POLL_MS);
    }
  }

  routes.post("/v1/share-links", auth, async (c) => {
    const body = await readJsonObject(c);
    const lookId = body?.lookId;
    const days = body?.expiresInDays;
    const clientRequestId = text(body?.clientRequestId, CLIENT_REQUEST_ID_MAX);
    if (typeof days !== "number" || !Number.isInteger(days) || clientRequestId === null) {
      return badRequest(c, "invalid_body");
    }
    // 꼴이 틀린 룩 ID 는 없는 룩과 같은 404 다.
    if (typeof lookId !== "string" || !UUID.test(lookId)) return notFound(c);

    const userId = c.get("userId");
    const linkId = newId();
    const [row] = await db.query<CreatedRow>(
      "SELECT * FROM nuno_create_share_link($1, $2, $3, $4, $5, $6, $7, $8)",
      [
        userId,
        lookId,
        linkId,
        newToken(),
        clientRequestId,
        days,
        `u/${userId}/share/${linkId}.jpg`,
        now(),
      ],
    );
    if (!row) throw new Error("nuno_create_share_link 가 행을 주지 않았다");
    if (row.error_code) {
      return c.json({ error: row.error_code }, REJECTIONS[row.error_code] ?? 409);
    }
    if (!row.link_id || !row.token || !row.created_at || !row.expires_at || !row.copy_r2_key) {
      throw new Error("nuno_create_share_link 가 링크 칸을 비워 주었다");
    }

    if (row.reused) {
      // 연타의 둘째 호출. 앞선 호출이 사본을 다 쓴 뒤에만 토큰을 준다.
      if (!(await copyReady(row.copy_r2_key))) return c.json({ error: "pending" }, 409);
    } else {
      if (!row.result_key) throw new Error("새 링크인데 원본 키가 없다");
      try {
        const original = await store.read(row.result_key);
        if (!original) {
          await discard(userId, row.link_id);
          return notFound(c);
        }
        const labeled = await labeler.label(original);
        if (!labeled.ok) {
          await discard(userId, row.link_id);
          return c.json({ error: labeled.error }, 422);
        }
        await store.put(row.copy_r2_key, labeled.bytes, labeled.contentType);
      } catch (error) {
        await discard(userId, row.link_id);
        throw error;
      }
    }

    return c.json(
      {
        linkId: row.link_id,
        url: linkUrl(row.token),
        createdAt: row.created_at.toISOString(),
        expiresAt: row.expires_at.toISOString(),
        ...(row.reused ? { reused: true } : {}),
      },
      row.reused ? 200 : 201,
    );
  });

  routes.get("/v1/share-links", auth, async (c) => {
    const rows = await db.query<ListRow>("SELECT * FROM nuno_list_share_links($1)", [
      c.get("userId"),
    ]);
    const at = now();
    return c.json({
      links: await Promise.all(
        rows.map(async (row) => ({
          linkId: row.link_id,
          url: linkUrl(row.token),
          lookId: row.look_id,
          createdAt: row.created_at.toISOString(),
          expiresAt: row.expires_at.toISOString(),
          revokedAt: row.revoked_at?.toISOString() ?? null,
          openCount: row.open_count,
          imageUrl: row.result_key ? (await store.signedUrl(row.result_key, at)).url : null,
        })),
      ),
    });
  });

  routes.post("/v1/share-links/:linkId/revoke", auth, async (c) => {
    const linkId = c.req.param("linkId");
    if (!UUID.test(linkId)) return notFound(c);
    const [row] = await db.query<{ outcome: string }>(
      "SELECT nuno_revoke_share_link($1, $2, $3) AS outcome",
      [c.get("userId"), linkId, now()],
    );
    if (row?.outcome === "not_found") return notFound(c);
    if (row?.outcome !== "revoked" && row?.outcome !== "already_closed") {
      throw new Error(`nuno_revoke_share_link 가 모르는 값을 주었다: ${row?.outcome}`);
    }
    return c.json({
      linkId,
      revoked: true,
      ...(row.outcome === "already_closed" ? { already: true } : {}),
    });
  });

  return routes;
}
