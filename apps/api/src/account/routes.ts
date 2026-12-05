import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject, text } from "../http/request-body.ts";
import type { OperatorAlert } from "../safety/ports.ts";
import type { AppleAuth } from "./apple.ts";
import { CONSENT_KIND, consentProvider, consentState, currentProviderConfig } from "./consent.ts";
import { deletionPreview, requestAccountDeletion } from "./deletion.ts";
import type { GoogleAuth } from "./google.ts";
import type { KakaoAuth } from "./kakao.ts";
import { nicknameAvailable, normalizeNickname, readNickname, saveNickname } from "./nickname.ts";
import { requireUser, type AuthEnv } from "./require-user.ts";
import { ACCOUNT_DELETED, signIn } from "./session.ts";
import type { SocialCheck } from "./social.ts";

export interface AccountDeps {
  db: SqlClient;
  now: () => Date;
  /** 없으면 Apple 설정 환경 변수가 빠진 것이다. */
  apple: AppleAuth | null;
  /** 없으면 카카오 키가 없고 개발 주소도 꺼진 것이다. */
  kakao: KakaoAuth | null;
  /** 없으면 Google 키가 없고 개발 주소도 꺼진 것이다. */
  google: GoogleAuth | null;
  alerts: OperatorAlert;
}

/** 카카오, Google 토큰 길이 상한. Google ID 토큰은 1~2KB 이다. */
const SOCIAL_TOKEN_MAX = 4096;

const PLATFORMS = new Set(["ios", "android"]);
/** 계정 공개 범위. 판 30 의 `users.profile_visibility` CHECK 와 같다. */
const PROFILE_VISIBILITIES = new Set(["public", "only_me"]);

/** 로그인, 로그아웃, 내 정보, 동의, 푸시 기기, 계정 삭제 신청 주소. */
export function accountRoutes({
  db,
  now,
  apple,
  kakao,
  google,
  alerts,
}: AccountDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  /**
   * 카카오, Google 로그인의 공통 흐름. 토큰은 서버가 공급자에게 확인하고, 앱이 보낸 사용자 ID 는 받지 않는다.
   * 공급자에 닿지 못하면 502, 틀린 토큰이면 401 이다. 삭제 기한과 삭제 취소는 Apple 과 같은 `signIn` 이 정한다.
   */
  async function socialSignIn(
    c: Context,
    name: "kakao" | "google",
    token: string | null,
    verify: (token: string) => Promise<SocialCheck>,
    invalidError: string,
  ) {
    if (!token) return badRequest(c, "invalid_body");
    const checked = await verify(token).catch((error: unknown) => {
      console.error(`${name} 토큰 확인 실패`, error);
      return null;
    });
    if (!checked) return c.json({ error: `${name}_unavailable` }, 502);
    if (!checked.ok) return c.json({ error: invalidError }, 401);
    const signedIn = await signIn(db, checked.identity.provider, checked.identity.subject, now());
    if (signedIn === ACCOUNT_DELETED) return c.json({ error: ACCOUNT_DELETED }, 409);
    return c.json(signedIn);
  }

  routes.post("/v1/auth/kakao", async (c) => {
    if (!kakao) return c.json({ error: "kakao_not_configured" }, 503);
    const token = text((await readJsonObject(c))?.accessToken, SOCIAL_TOKEN_MAX);
    return socialSignIn(
      c,
      "kakao",
      token,
      (accessToken) => kakao.verifyAccessToken(accessToken, now()),
      "invalid_access_token",
    );
  });

  routes.post("/v1/auth/google", async (c) => {
    if (!google) return c.json({ error: "google_not_configured" }, 503);
    const token = text((await readJsonObject(c))?.idToken, SOCIAL_TOKEN_MAX);
    return socialSignIn(
      c,
      "google",
      token,
      (idToken) => google.verifyIdToken(idToken, now()),
      "invalid_identity_token",
    );
  });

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
    return c.json({
      user: { id: userId, nickname: await readNickname(db, userId) },
      consent: await consentState(db, userId),
    });
  });

  // 닉네임 화면의 「중복 확인」.
  routes.get("/v1/nicknames/availability", auth, async (c) => {
    const nickname = normalizeNickname(c.req.query("name"));
    if (!nickname) return badRequest(c, "invalid_nickname");
    return c.json({
      nickname,
      available: await nicknameAvailable(db, c.get("userId"), nickname),
    });
  });

  // 닉네임 화면의 「다음」 과 마이 「프로필 편집」 의 이름 저장.
  routes.put("/v1/me/nickname", auth, async (c) => {
    const nickname = normalizeNickname((await readJsonObject(c))?.nickname);
    if (!nickname) return badRequest(c, "invalid_nickname");
    if (!(await saveNickname(db, c.get("userId"), nickname))) {
      return c.json({ error: "nickname_taken" }, 409);
    }
    return c.json({ nickname });
  });

  // 설정 「공개 범위」. 빈 값은 아직 정하지 않은 상태이고 남에게는 「나만 보기」 로 본다.
  routes.get("/v1/me/visibility", auth, async (c) => {
    const [row] = await db.query<{ visibility: string | null }>(
      "SELECT nuno_user_visibility($1) AS visibility",
      [c.get("userId")],
    );
    return c.json({ visibility: row?.visibility ?? null });
  });

  routes.put("/v1/me/visibility", auth, async (c) => {
    const visibility = (await readJsonObject(c))?.visibility;
    if (typeof visibility !== "string" || !PROFILE_VISIBILITIES.has(visibility)) {
      return badRequest(c, "invalid_visibility");
    }
    const [row] = await db.query<{ error: string | null }>(
      "SELECT nuno_set_user_visibility($1, $2) AS error",
      [c.get("userId"), visibility],
    );
    if (row?.error === "switch_off") return c.json({ error: "switch_off" }, 503);
    return c.json({ visibility });
  });

  // 앱이 기기 생년월일로 정한 첫 값. 빈 값일 때만 저장하고, 지금 저장된 값을 준다.
  routes.post("/v1/me/visibility/initial", auth, async (c) => {
    const visibility = (await readJsonObject(c))?.visibility;
    if (typeof visibility !== "string" || !PROFILE_VISIBILITIES.has(visibility)) {
      return badRequest(c, "invalid_visibility");
    }
    const [row] = await db.query<{ visibility: string | null }>(
      "SELECT nuno_init_user_visibility($1, $2) AS visibility",
      [c.get("userId"), visibility],
    );
    return c.json({ visibility: row?.visibility ?? null });
  });

  routes.get("/v1/consents/generation-transfer", auth, async (c) =>
    c.json(await consentProvider(db, c.get("userId"))),
  );

  routes.post("/v1/consents", auth, async (c) => {
    const body = await readJsonObject(c);
    if (body?.kind !== CONSENT_KIND) return badRequest(c, "unknown_consent_kind");
    if (!Number.isInteger(body.textVersion)) return badRequest(c, "invalid_body");
    // 받는 곳을 화면에 적지 못했으면 동의를 받지 않는다.
    const config = await currentProviderConfig(db, c.get("userId"));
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

/**
 * 가짜 간편 가입이 쓰는 dev 신원 접두어. 개발 전용 로그인은 이 꼴의 subject 를 받지 않아,
 * `dev-kakao:`, `dev-google:` 토큰으로 만든 사용자와 겹치지 않는다.
 */
const SOCIAL_DEV_SUBJECT = /^(?:kakao|google):/;

/** 개발 전용 로그인. NUNO_DEV_ROUTES=1 일 때만 `/v1/dev` 아래에 단다. */
export function devAccountRoutes({ db, now }: Pick<AccountDeps, "db" | "now">): Hono {
  const routes = new Hono();
  routes.post("/login", async (c) => {
    const subject = text((await readJsonObject(c))?.subject, 200);
    if (!subject || SOCIAL_DEV_SUBJECT.test(subject)) return badRequest(c, "invalid_body");
    const signedIn = await signIn(db, "dev", subject, now());
    if (signedIn === ACCOUNT_DELETED) return c.json({ error: ACCOUNT_DELETED }, 409);
    return c.json(signedIn);
  });
  return routes;
}
