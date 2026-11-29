import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject, text } from "../http/request-body.ts";
import type { PurchaseSource } from "./ports.ts";
import { GOLD_PRODUCTS } from "./products.ts";
import { reconcilePurchases } from "./reconcile.ts";

export interface PurchaseDeps {
  db: SqlClient;
  now: () => Date;
  /** 구매 목록을 읽을 곳. 없으면 대조 주소가 503 이다. 가짜 출처로 떨어지지 않는다. */
  source: PurchaseSource | null;
}

/** 스토어 거래 ID 글자 수 상한. 판의 CHECK 와 같다. */
const TRANSACTION_ID_MAX = 128;
/** 「시험 결제」 의 확인 지연 상한. */
const FAKE_DELAY_MAX_MS = 60_000;

/**
 * 구매 대조. 결제 직후, 앱을 켤 때, 「구매 내역 복원」 을 누를 때 부른다.
 * 충전 스위치(charge_gold)와 상관없이 늘 연다. 이미 결제한 골드를 받는 길은 막지 않는다.
 */
export function purchaseRoutes({ db, now, source }: PurchaseDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  routes.post("/v1/purchases/reconcile", requireUser(db, now), async (c) => {
    if (!source) return c.json({ error: "purchases_not_configured" }, 503);
    const body = (await readJsonObject(c)) ?? {};
    let transactionId: string | undefined;
    if (body.transactionId !== undefined) {
      const value = text(body.transactionId, TRANSACTION_ID_MAX);
      if (value === null) return badRequest(c, "invalid_body");
      transactionId = value;
    }
    try {
      return c.json(await reconcilePurchases(db, source, c.get("userId"), now(), transactionId));
    } catch (caught) {
      console.error("구매 대조 실패", caught instanceof Error ? caught.message : caught);
      return c.json({ error: "purchases_unavailable" }, 502);
    }
  });
  return routes;
}

/** 개발 전용 「시험 결제」. 가짜 구매 기록 한 건을 쓴다. NUNO_DEV_ROUTES=1 일 때만 `/v1/dev` 아래에 단다. */
export function devPurchaseRoutes({ db, now }: Omit<PurchaseDeps, "source">): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  routes.post("/fake-purchases", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const productId = text(body?.productId, 64);
    const delay = body?.confirmDelayMs ?? 0;
    // 환불로 표시한 가짜 구매는 가짜 웹훅이 생길 때까지 받지 않는다. 지금은 원장에 반영할 길이 없다.
    const refunded = body?.refunded ?? false;
    if (
      productId === null ||
      !Object.hasOwn(GOLD_PRODUCTS, productId) ||
      !Number.isInteger(delay) ||
      (delay as number) < 0 ||
      (delay as number) > FAKE_DELAY_MAX_MS ||
      refunded !== false
    ) {
      return badRequest(c, "invalid_body");
    }
    const [row] = await db.query<{ tx: string }>(
      "SELECT nuno_dev_add_fake_purchase($1, $2, $3, $4, $5) AS tx",
      [c.get("userId"), productId, delay, refunded, now()],
    );
    return c.json({ transactionId: row?.tx }, 201);
  });
  return routes;
}
