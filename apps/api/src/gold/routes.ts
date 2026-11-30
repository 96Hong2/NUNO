import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { goldSummary } from "./ledger.ts";

export interface GoldDeps {
  db: SqlClient;
  now: () => Date;
}

/** 기본 옷장 칸 수. 상한 계산은 DB 함수 `nuno_closet_slot_limit` 가 하고, 이 값은 그 함수의 상수와 같다. */
const CLOSET_SLOT_BASE = 100;

const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;

/** 옷장 칸 추가 거절 코드와 HTTP 상태. */
const CLOSET_SLOT_REJECTIONS: Record<string, 402 | 403 | 409> = {
  account_inactive: 403,
  insufficient_gold: 402,
  request_mismatch: 409,
};

const slotsView = (limit: number) => ({
  limit,
  added: limit - CLOSET_SLOT_BASE,
});

/** 시험용 골드 상한. 개발 서버에서 큰 값을 실수로 넣지 않게 막는다. */
const TEST_GOLD_MAX = 10_000;

export function goldRoutes({ db, now }: GoldDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  routes.get("/v1/gold", requireUser(db, now), async (c) =>
    c.json(await goldSummary(db, c.get("userId"), now())),
  );

  routes.get("/v1/closet-slots", requireUser(db, now), async (c) => {
    const [row] = await db.query<{ slot_limit: number }>(
      "SELECT nuno_closet_slot_limit($1) AS slot_limit",
      [c.get("userId")],
    );
    return c.json(slotsView(row?.slot_limit ?? CLOSET_SLOT_BASE));
  });

  // 「옷장 칸 추가」 의 「4골드 사용」. 같은 요청 ID 로 다시 보내면 골드를 다시 쓰지 않고 지금 상한을 준다.
  routes.post("/v1/closet-slots", requireUser(db, now), async (c) => {
    const requestId = (await readJsonObject(c))?.requestId;
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) {
      return badRequest(c, "invalid_body");
    }
    const [row] = await db.query<{ slot_limit: number | null; error_code: string | null }>(
      "SELECT slot_limit, error_code FROM nuno_buy_closet_slots($1, $2, $3)",
      [c.get("userId"), requestId, now()],
    );
    if (!row || row.error_code || row.slot_limit === null) {
      const code = row?.error_code ?? "account_inactive";
      return c.json({ error: code }, CLOSET_SLOT_REJECTIONS[code] ?? 403);
    }
    return c.json(slotsView(row.slot_limit));
  });
  return routes;
}

/** 개발 전용 시험용 골드. 사용자마다 한 번만 들어간다. NUNO_DEV_ROUTES=1 일 때만 `/v1/dev` 아래에 단다. */
export function devGoldRoutes({ db, now }: GoldDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  routes.post("/gold", requireUser(db, now), async (c) => {
    const amount = (await readJsonObject(c))?.amount;
    if (
      !Number.isInteger(amount) ||
      (amount as number) <= 0 ||
      (amount as number) > TEST_GOLD_MAX
    ) {
      return badRequest(c, "invalid_body");
    }
    const [row] = await db.query<{ granted: boolean }>(
      "SELECT nuno_grant_test_gold($1, $2, $3) AS granted",
      [c.get("userId"), amount, now()],
    );
    return c.json({ granted: row?.granted ?? false });
  });
  return routes;
}
