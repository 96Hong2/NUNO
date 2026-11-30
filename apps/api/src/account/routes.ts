import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject, text } from "../http/request-body.ts";
import type { OperatorAlert } from "../safety/ports.ts";
import type { AppleAuth } from "./apple.ts";
import { CONSENT_KIND, consentProvider, consentState, currentProviderConfig } from "./consent.ts";
import { deletionPreview, requestAccountDeletion } from "./deletion.ts";
import { requireUser, type AuthEnv } from "./require-user.ts";
import { ACCOUNT_DELETED, signIn } from "./session.ts";

export interface AccountDeps {
  db: SqlClient;
  now: () => Date;
  /** 없으면 Apple 설정 환경 변수가 빠진 것이다. */
  apple: AppleAuth | null;
  alerts: OperatorAlert;
}

const PLATFORMS = new Set(["ios", "android"]);

/** 로그인, 로그아웃, 내 정보, 동의, 푸시 기기, 계정 삭제 신청 주소. */
export function accountRoutes({ db, now, apple, alerts }: AccountDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  routes.post("/v1/auth/apple", async (c) => {
    if (!apple) return c.json({ error: "apple_not_configured" }, 503);
    const body = await readJsonObject(c);
    const identityToken = text(body?.identityToken, 8192);
    const authorizationCode = text(body?.authorizationCode, 1024);
    const nonce = text(body?.nonce, 256);
    if (!identityToken || !authorizationCode || !nonce) return badRequest(c, "invalid_body");

    const checked = await apple.verifyIdentityToken(identityToken, nonce, now());
    if (!checked.ok) return c.json({ error: "invalid_identity_token" }, 401);
    // 인가 코드를 먼저 바꾼다. 실패하면 사용자를 만들지 않는다.
    const encrypted = await apple
      .exchangeAuthorizationCode(authorizationCode, now())
      .catch((error: unknown) => {
        console.error("Apple 인가 코드 교환 실패", error);
        return null;
      });
    if (!encrypted) return c.json({ error: "apple_exchange_failed" }, 502);

    const signedIn = await signIn(db, "apple", checked.subject, now());
    // 삭제 기한이 지났거나 확정을 시작한 계정이다. 방금 받은 토큰은 저장하지 않고 바로 철회한다.
    if (signedIn === ACCOUNT_DELETED) {
      await apple.revokeRefreshToken(encrypted, now()).catch(async (error: unknown) => {
        const ref = randomUUID();
        console.error(`삭제된 계정 로그인의 Apple 토큰 철회 실패(알림 ${ref})`, error);
        await alerts
          .send({
            kind: "apple_revoke_failed",
            ref,
            message: "삭제된 계정으로 Apple 로그인을 시도해 받은 토큰을 철회하지 못했어요",
          })
          .catch((caught: unknown) => console.error(`운영자 알림 실패(알림 ${ref})`, caught));
      });
      return c.json({ error: ACCOUNT_DELETED }, 409);
    }
    await db.query("SELECT nuno_store_apple_credential($1, $2, $3)", [
      signedIn.userId,
      encrypted,
      now(),
    ]);
    return c.json(signedIn);
  });

  routes.post("/v1/auth/sign-out", auth, async (c) => {
    await db.query("SELECT nuno_sign_out($1, $2)", [c.get("tokenHash"), now()]);
    return c.body(null, 204);
  });

  // 「계정 삭제 신청」. 세션을 모두 철회하므로 앱은 응답을 받은 뒤 로그아웃 상태가 된다.
  routes.post("/v1/account/deletion-request", auth, async (c) => {
    const requested = await requestAccountDeletion(db, c.get("userId"), now());
    if (!requested) return c.json({ error: "account_inactive" }, 403);
    return c.json(requested);
  });

  // 「계정 삭제」 화면의 「충전한 골드 N」 줄. 유상 골드 잔액이다.
  routes.get("/v1/account/deletion-preview", auth, async (c) =>
    c.json(await deletionPreview(db, c.get("userId"))),
  );

  routes.get("/v1/me", auth, async (c) => {
    const userId = c.get("userId");
    return c.json({ user: { id: userId }, consent: await consentState(db, userId) });
  });

  routes.get("/v1/consents/generation-transfer", auth, async (c) =>
    c.json(await consentProvider(db)),
  );

  // 설정 「사진 보관 안내」 와 동의 화면이 읽는 AI 업체 서버의 자료 보관 기간. 켜 둔 공급사가 없으면 null.
  routes.get("/v1/consents/generation-transfer/retention", auth, async (c) =>
    c.json({ retentionDays: (await currentProviderConfig(db))?.retentionDays ?? null }),
  );

  routes.post("/v1/consents", auth, async (c) => {
    const body = await readJsonObject(c);
    if (body?.kind !== CONSENT_KIND) return badRequest(c, "unknown_consent_kind");
    if (!Number.isInteger(body.textVersion)) return badRequest(c, "invalid_body");
    // 받는 곳을 화면에 적지 못했으면 동의를 받지 않는다.
    const config = await currentProviderConfig(db);
    if (!config) return c.json({ error: "provider_unavailable" }, 409);
    if (body.textVersion !== config.consentTextVersion) {
      return c.json({ error: "consent_text_outdated" }, 409);
    }
    const [row] = await db.query<{ id: string }>(
      "SELECT nuno_agree_consent($1, $2, $3, $4) AS id",
      [c.get("userId"), CONSENT_KIND, config.consentTextVersion, now()],
    );
    return c.json({ consentId: row?.id }, 201);
  });

  routes.post("/v1/consents/withdraw", auth, async (c) => {
    const body = await readJsonObject(c);
    if (body?.kind !== CONSENT_KIND) return badRequest(c, "unknown_consent_kind");
    const [row] = await db.query<{ count: number }>(
      "SELECT nuno_withdraw_consent($1, $2, $3) AS count",
      [c.get("userId"), CONSENT_KIND, now()],
    );
    return c.json({ withdrawn: row?.count ?? 0 });
  });

  routes.post("/v1/devices", auth, async (c) => {
    const body = await readJsonObject(c);
    const pushToken = text(body?.pushToken, 512);
    const platform = text(body?.platform, 16);
    if (!pushToken || !platform || !PLATFORMS.has(platform)) return badRequest(c, "invalid_body");
    const [row] = await db.query<{ id: string }>(
      "SELECT nuno_register_device($1, $2, $3, $4) AS id",
      [c.get("userId"), pushToken, platform, now()],
    );
    return c.json({ deviceId: row?.id }, 201);
  });

  return routes;
}

/** 개발 전용 로그인. NUNO_DEV_ROUTES=1 일 때만 `/v1/dev` 아래에 단다. */
export function devAccountRoutes({ db, now }: Pick<AccountDeps, "db" | "now">): Hono {
  const routes = new Hono();
  routes.post("/login", async (c) => {
    const subject = text((await readJsonObject(c))?.subject, 200);
    if (!subject) return badRequest(c, "invalid_body");
    const signedIn = await signIn(db, "dev", subject, now());
    if (signedIn === ACCOUNT_DELETED) return c.json({ error: ACCOUNT_DELETED }, 409);
    return c.json(signedIn);
  });
  return routes;
}
