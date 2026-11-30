import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject, text } from "../http/request-body.ts";
import type { PurchaseSource } from "./ports.ts";
import { GOLD_PRODUCTS, goldOfProduct } from "./products.ts";
import { reconcilePurchases } from "./reconcile.ts";
import { verifyWebhook, type WebhookSecrets } from "./webhook-auth.ts";
import { UUID } from "../generation/routes.ts";

export interface PurchaseDeps {
  db: SqlClient;
  now: () => Date;
  /** 구매 목록을 읽을 곳. 없으면 대조 주소가 503 이다. 가짜 출처로 떨어지지 않는다. */
  source: PurchaseSource | null;
  /** 웹훅 인증 값. 없으면 웹훅 주소가 503 이다. */
  webhook?: WebhookSecrets | null;
}

interface WebhookEvent {
  id?: unknown;
  type?: unknown;
  app_user_id?: unknown;
  original_app_user_id?: unknown;
  aliases?: unknown;
  product_id?: unknown;
  transaction_id?: unknown;
  environment?: unknown;
  store?: unknown;
  event_timestamp_ms?: unknown;
}

const PURCHASE_EVENTS = new Set(["NON_RENEWING_PURCHASE", "INITIAL_PURCHASE"]);
const REFUND_EVENTS: Record<string, "refund" | "refund_reversal"> = {
  CANCELLATION: "refund",
  REFUND_REVERSED: "refund_reversal",
};

/** 이벤트의 사용자 ID 후보 가운데 NUNO 사용자 ID(UUID) 꼴인 첫 값. 익명 ID 는 건너뛴다. */
function appUserIdOf(event: WebhookEvent): string | null {
  const aliases = Array.isArray(event.aliases) ? (event.aliases as unknown[]) : [];
  const candidates = [event.app_user_id, event.original_app_user_id, ...aliases];
  for (const value of candidates) {
    if (typeof value === "string" && UUID.test(value)) return value;
  }
  return null;
}

/** 스토어 거래 ID 글자 수 상한. 판의 CHECK 와 같다. */
const TRANSACTION_ID_MAX = 128;
/** 「시험 결제」 의 확인 지연 상한. */
const FAKE_DELAY_MAX_MS = 60_000;

/**
 * 구매 대조. 결제 직후, 앱을 켤 때, 「구매 내역 복원」 을 누를 때 부른다.
 * 충전 스위치(charge_gold)와 상관없이 늘 연다. 이미 결제한 골드를 받는 길은 막지 않는다.
 */
export function purchaseRoutes({ db, now, source, webhook = null }: PurchaseDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  // 결제 창을 열기 직전의 시도 한 건. 「골드 충전」 스위치가 꺼져 있으면 503 switch_off 다.
  routes.post("/v1/purchases/attempts", requireUser(db, now), async (c) => {
    const productId = text((await readJsonObject(c))?.productId, 64);
    if (productId === null || !Object.hasOwn(GOLD_PRODUCTS, productId)) {
      return badRequest(c, "invalid_body");
    }
    const [row] = await db.query<{ error: string | null }>(
      "SELECT nuno_open_purchase_attempt($1, $2, $3) AS error",
      [c.get("userId"), productId, now()],
    );
    if (row?.error === "switch_off") return c.json({ error: "switch_off" }, 503);
    if (row?.error === "attempt_limit") return c.json({ error: "attempt_limit" }, 429);
    if (row?.error) return c.json({ error: row.error }, 403);
    return c.body(null, 201);
  });

  // RevenueCat 웹훅. 로그인 세션이 없으므로 미리 정한 인증 값과 서명으로 막는다.
  // 구매 이벤트는 이벤트 본문의 금액을 믿지 않고 그 사용자의 구매 목록을 다시 대조한다.
  // 환불과 환불 취소는 이벤트 종류와 스토어 거래 ID 로 영수증 상태를 바꾸고, 골드 수는 서버 상품표 값을 쓴다.
  routes.post("/v1/purchases/webhook", async (c) => {
    if (!webhook) return c.json({ error: "webhook_not_configured" }, 503);
    const raw = new Uint8Array(await c.req.arrayBuffer());
    const at = now();
    if (
      !verifyWebhook(
        webhook,
        c.req.header("Authorization"),
        c.req.header("X-RevenueCat-Webhook-Signature"),
        raw,
        at,
      )
    ) {
      return c.json({ error: "unauthorized" }, 401);
    }
    let event: WebhookEvent;
    try {
      event = (JSON.parse(new TextDecoder().decode(raw)) as { event?: WebhookEvent }).event ?? {};
    } catch {
      return badRequest(c, "invalid_body");
    }
    const type = typeof event.type === "string" ? event.type : "";
    const eventId = typeof event.id === "string" ? event.id : "";
    const userId = appUserIdOf(event);
    const transactionId =
      typeof event.transaction_id === "string" || typeof event.transaction_id === "number"
        ? String(event.transaction_id)
        : null;

    if (PURCHASE_EVENTS.has(type) && userId && transactionId) {
      if (!source) return c.json({ error: "purchases_not_configured" }, 503);
      try {
        const result = await reconcilePurchases(db, source, userId, at, transactionId);
        console.log(`웹훅 ${eventId} ${type}: 골드 ${result.granted}`);
        return c.json({ handled: true });
      } catch (caught) {
        console.error(
          `웹훅 ${eventId} 대조 실패`,
          caught instanceof Error ? caught.message : caught,
        );
        return c.json({ error: "purchases_unavailable" }, 502);
      }
    }

    const refundEvent = REFUND_EVENTS[type];
    const productId = typeof event.product_id === "string" ? event.product_id : null;
    // App User ID 가 UUID 꼴이 아니면(익명 ID 포함) 환불도 받기만 하고 처리하지 않는다(설계 결정 33).
    // 삭제를 확정한 계정의 영수증도 이벤트에는 원래 UUID 가 그대로 와서 이 조건을 통과한다.
    if (refundEvent && userId && transactionId && productId) {
      const store =
        event.store === "APP_STORE"
          ? "app_store"
          : typeof event.store === "string"
            ? event.store.toLowerCase()
            : "unknown";
      const environment = event.environment === "SANDBOX" ? "sandbox" : "production";
      const eventAt =
        typeof event.event_timestamp_ms === "number" ? new Date(event.event_timestamp_ms) : at;
      const apply = () =>
        db.query<{ granted: number; result: string }>(
          "SELECT granted, result FROM nuno_iap_refund($1, $2, $3, $4, $5, $6, $7, $8, $9)",
          [
            userId,
            store,
            environment,
            transactionId,
            productId,
            goldOfProduct(productId),
            refundEvent,
            eventAt,
            at,
          ],
        );
      try {
        // 읽은 뒤 영수증 주인이 바뀌면 함수가 40001 로 멈춘다. 한 번만 다시 보낸다.
        const [row] = await apply().catch((caught: unknown) => {
          if ((caught as { code?: string }).code === "40001") return apply();
          throw caught;
        });
        console.log(`웹훅 ${eventId} ${type}: ${row?.result} ${row?.granted}`);
        return c.json({ handled: true });
      } catch (caught) {
        console.error(
          `웹훅 ${eventId} 환불 처리 실패`,
          caught instanceof Error ? caught.message : caught,
        );
        return c.json({ error: "refund_failed" }, 500);
      }
    }

    // 계정 이동(TRANSFER), 시험 이벤트, 익명 사용자, 모르는 종류는 받기만 하고 골드를 움직이지 않는다.
    console.log(`웹훅 ${eventId} ${type}: 처리하지 않음`);
    return c.json({ handled: false });
  });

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
