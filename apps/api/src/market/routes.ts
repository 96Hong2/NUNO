import { Hono } from "hono";
import { hashSessionToken, sessionUser } from "../account/session.ts";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";

export interface MarketDeps {
  db: SqlClient;
  now: () => Date;
}

const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;
const ITEM_ID = /^[a-z]{1,20}:[a-z0-9-]{1,40}$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{16,128})$/;
/** 한 번에 담을 수 있는 상품 수의 겉 상한. 실제 판정은 DB 함수가 판매 중인 상품 수로 한다. */
const MAX_ITEMS_PER_PURCHASE = 100;

/** 트윈 마켓 구매 거절 코드와 HTTP 상태. 스위치 꺼짐은 다른 주소와 같은 503 이다. */
const PURCHASE_REJECTIONS: Record<string, 400 | 402 | 403 | 409 | 503> = {
  account_inactive: 403,
  insufficient_gold: 402,
  already_owned: 409,
  price_changed: 409,
  request_mismatch: 409,
  invalid_items: 400,
  switch_off: 503,
};

interface ItemRow {
  id: string;
  kind: string;
  code: string;
  price_gold: number;
  owned: boolean;
}

export function marketRoutes({ db, now }: MarketDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  // 판매 중인 상품. 로그인 없이도 부르고, 살아 있는 세션 토큰이 오면 보유 여부를 함께 준다.
  // 스위치가 꺼져 있으면 구매 주소와 같은 503 switch_off 다. 딥링크로 연 마켓도 값을 보이지 않는다.
  routes.get("/v1/market/items", async (c) => {
    const [switchRow] = await db.query<{ enabled: boolean }>(
      "SELECT enabled FROM feature_switches WHERE key = 'twin_market'",
    );
    if (switchRow?.enabled !== true) return c.json({ error: "switch_off" }, 503);
    const match = BEARER.exec(c.req.header("Authorization") ?? "");
    const userId = match?.[1] ? await sessionUser(db, hashSessionToken(match[1]), now()) : null;
    const rows = await db.query<ItemRow>(
      "SELECT id, kind, code, price_gold, owned FROM nuno_market_items($1)",
      [userId],
    );
    return c.json({
      signedIn: userId !== null,
      items: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        code: row.code,
        priceGold: row.price_gold,
        owned: row.owned,
      })),
    });
  });

  // 장바구니 「M골드 사용」. 같은 요청 ID 로 다시 보내면 골드를 다시 쓰지 않고 지금 보유를 준다.
  routes.post("/v1/market/purchases", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const requestId = body?.requestId;
    const itemIds = body?.itemIds;
    const expectedTotal = body?.expectedTotal;
    if (
      typeof requestId !== "string" ||
      !REQUEST_ID.test(requestId) ||
      !Array.isArray(itemIds) ||
      itemIds.length === 0 ||
      itemIds.length > MAX_ITEMS_PER_PURCHASE ||
      !itemIds.every((id) => typeof id === "string" && ITEM_ID.test(id)) ||
      !Number.isInteger(expectedTotal) ||
      (expectedTotal as number) <= 0
    ) {
      return badRequest(c, "invalid_body");
    }
    const [row] = await db.query<{
      owned: string[] | null;
      spent: number | null;
      error_code: string | null;
    }>("SELECT owned, spent, error_code FROM nuno_buy_market_items($1, $2, $3, $4, $5)", [
      c.get("userId"),
      requestId,
      itemIds,
      expectedTotal,
      now(),
    ]);
    if (!row || row.error_code || row.owned === null) {
      const code = row?.error_code ?? "account_inactive";
      return c.json({ error: code }, PURCHASE_REJECTIONS[code] ?? 403);
    }
    return c.json({ owned: row.owned, spent: row.spent ?? 0 });
  });
  return routes;
}
