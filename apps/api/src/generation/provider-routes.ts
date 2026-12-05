import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { catalogEntry } from "./provider-catalog.ts";
import { UUID } from "./routes.ts";

/** 이 서버에서 공급사를 쓸 수 있는지: 쓸 수 있음, API 키 미등록, 출시 설정에서 막음. */
export type ProviderAvailability = "ready" | "key_missing" | "release_blocked";

export interface ProviderRouteDeps {
  db: SqlClient;
  now: () => Date;
  /** 공급사 이름별 판정. 실제 공급사 목록에 없는 이름(가짜 공급사)은 늘 쓸 수 있고, 판정이 빠진 실제 공급사는 키 없음이다 */
  availability: Readonly<Record<string, ProviderAvailability>>;
}

interface ConfigRow {
  id: string;
  provider: string;
  model: string;
  price_usd: string;
  test_selectable: boolean;
  is_default: boolean;
}

/**
 * 개발 전용: 설정 「생성 공급사」 시트. 시험용 공급사 설정 줄 목록과, 그 사용자가 고른 줄.
 * 고른 값은 그 사용자의 다음 「이대로 입히기」 접수부터 쓴다. 기본 줄(전체의 지금 줄)을 고르면 고른 것을 지운다.
 */
export function devProviderRoutes({ db, now, availability }: ProviderRouteDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const availabilityOf = (provider: string): ProviderAvailability =>
    availability[provider] ?? (catalogEntry(provider) ? "key_missing" : "ready");

  routes.get("/providers", auth, async (c) => {
    const userId = c.get("userId");
    const rows = await db.query<ConfigRow>(
      `SELECT c.id, c.provider, c.model, c.price_usd::text AS price_usd, c.test_selectable,
              c.id = (SELECT g.id FROM nuno_current_provider_config() g) AS is_default
       FROM provider_configs c
       WHERE c.test_selectable OR c.id = (SELECT g.id FROM nuno_current_provider_config() g)
       ORDER BY c.test_selectable, c.provider, c.id`,
    );
    const [mine] = await db.query<{ id: string }>(
      "SELECT id FROM nuno_user_provider_config($1)",
      [userId],
    );
    return c.json({
      providers: rows.map((row) => {
        const entry = catalogEntry(row.provider);
        return {
          configId: row.id,
          provider: row.provider,
          label: entry?.label ?? row.provider,
          model: row.model,
          priceUsd: Number(row.price_usd),
          availability: availabilityOf(row.provider),
          releaseAllowed: entry?.releaseAllowed ?? false,
          isDefault: row.is_default,
          selected: row.id === mine?.id,
        };
      }),
    });
  });

  routes.put("/provider-choice", auth, async (c) => {
    const configId = (await readJsonObject(c))?.configId;
    if (configId !== null && (typeof configId !== "string" || !UUID.test(configId))) {
      return badRequest(c, "invalid_body");
    }
    let target: string | null = null;
    if (configId !== null) {
      const [row] = await db.query<ConfigRow>(
        `SELECT c.id, c.provider, c.test_selectable,
                c.id = (SELECT g.id FROM nuno_current_provider_config() g) AS is_default
         FROM provider_configs c WHERE c.id = $1`,
        [configId],
      );
      if (!row || (!row.test_selectable && !row.is_default)) {
        return c.json({ error: "provider_not_selectable" }, 422);
      }
      if (availabilityOf(row.provider) !== "ready") {
        return c.json({ error: availabilityOf(row.provider) }, 422);
      }
      target = row.is_default ? null : row.id;
    }
    await db.query("SELECT nuno_dev_set_provider_choice($1, $2)", [c.get("userId"), target]);
    return c.body(null, 204);
  });

  return routes;
}
