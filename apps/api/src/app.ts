import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { AppleAuth } from "./account/apple.ts";
import type { GoogleAuth } from "./account/google.ts";
import type { KakaoAuth } from "./account/kakao.ts";
import { accountRoutes, devAccountRoutes } from "./account/routes.ts";
import { schemaVersion } from "./db/migrate.ts";
import type { SqlClient } from "./db/sql-client.ts";
import { fileRoutes, type FileRoutesDeps } from "./generation/file-routes.ts";
import { resultFeedbackRoutes } from "./generation/feedback-routes.ts";
import type { ImageCheck, ResultStore } from "./generation/ports.ts";
import { notificationRoutes } from "./generation/notification-routes.ts";
import { devProviderRoutes, type ProviderAvailability } from "./generation/provider-routes.ts";
import { devGenerationRoutes, generationRoutes } from "./generation/routes.ts";
import {
  TWIN_REFERENCE_CONTENT_PATH,
  twinReferenceRoutes,
} from "./generation/twin-reference-routes.ts";
import { UPLOAD_CONTENT_PATH, uploadRoutes } from "./generation/upload-routes.ts";
import { devGoldRoutes, goldRoutes } from "./gold/routes.ts";
import { lookbookRoutes } from "./lookbook/routes.ts";
import { marketRoutes } from "./market/routes.ts";
import { visibilityRoutes } from "./lookbook/visibility-routes.ts";
import { blockRoutes } from "./safety/block-routes.ts";
import type { OperatorAlert } from "./safety/ports.ts";
import { reportRoutes } from "./safety/report-routes.ts";
import { publicShareRoutes } from "./share/public-routes.ts";
import { shareRoutes, type ShareDeps } from "./share/routes.ts";
import { socialNotificationRoutes } from "./social/notification-routes.ts";
import { socialRoutes } from "./social/profile-routes.ts";
import { challengeRoutes } from "./feed/challenge-routes.ts";
import { feedRoutes } from "./feed/feed-routes.ts";
import { exploreRoutes } from "./explore/explore-routes.ts";
import { likeRoutes } from "./feed/like-routes.ts";
import { saveRoutes } from "./feed/save-routes.ts";
import { wishlistRoutes } from "./wishlist/wishlist-routes.ts";
import type { PurchaseSource } from "./purchase/ports.ts";
import type { WebhookSecrets } from "./purchase/webhook-auth.ts";
import { devPurchaseRoutes, purchaseRoutes } from "./purchase/routes.ts";
import { usageRoutes } from "./usage/routes.ts";

interface FeatureSwitchRow {
  key: string;
  enabled: boolean;
}

/** 요청 본문 상한. 로그인 없이 부르는 주소도 큰 본문을 메모리에 올리지 않게 라우트 앞에서 막는다. */
export const MAX_BODY_BYTES = 64 * 1024;

export interface AppOptions {
  /** 개발 전용 주소(`/v1/dev`)를 단다. 기본은 꺼짐이라 운영에서는 그 주소가 404 다. */
  devRoutes?: boolean;
  /** CORS 로 받을 웹 출처. 비어 있으면 CORS 머리글을 내지 않는다. */
  webOrigins?: readonly string[];
  /** 업무 시각. 기본은 시스템 시계, 시험은 고정 시각을 넘긴다. */
  now?: () => Date;
  /** Apple 설정이 없으면 null 이고 `/v1/auth/apple` 이 503 을 낸다. */
  apple?: AppleAuth | null;
  /** 카카오 검증기가 없으면 null 이고 `/v1/auth/kakao` 가 503 을 낸다. */
  kakao?: KakaoAuth | null;
  /** Google 검증기가 없으면 null 이고 `/v1/auth/google` 이 503 을 낸다. */
  google?: GoogleAuth | null;
  /** 결과 사진 저장. 없으면 작업 주소(`/v1/generation-jobs`)와 룩북 주소를 달지 않는다. */
  results?: ResultStore | null;
  /** 올린 트윈 사진의 이미지 검사. 없거나 결과 저장이 없으면 트윈 사진 주소(`/v1/twin-references`)를 달지 않는다. */
  imageCheck?: ImageCheck | null;
  /** 로컬 디스크 결과 저장의 서명 주소(`/v1/files`). R2 를 쓰면 비운다. */
  files?: Omit<FileRoutesDeps, "now"> | null;
  /** 스토어 구매 목록. 없으면 구매 대조 주소가 503 purchases_not_configured 다. */
  purchases?: PurchaseSource | null;
  /** RevenueCat 웹훅 인증 값. 없으면 웹훅 주소가 503 webhook_not_configured 다. */
  webhook?: WebhookSecrets | null;
  /** 운영자 알림. 없으면 보낼 곳이 없다는 경고만 로그에 남긴다. */
  alerts?: OperatorAlert | null;
  /** 공유 링크 사본 만들기와 토큰. 없거나 결과 저장이 없으면 공유 링크 주소를 달지 않는다. */
  share?: Omit<ShareDeps, "db" | "now" | "store"> | null;
  /** 개발 전용 「생성 공급사」 목록의 공급사별 판정(키 있음). 없으면 실제 공급사를 모두 키 없음으로 본다 */
  providerAvailability?: Readonly<Record<string, ProviderAvailability>>;
}

const NO_ALERTS: OperatorAlert = {
  send(alert) {
    console.warn(`운영자 알림을 보낼 곳이 없다: ${alert.kind} ${alert.ref}`);
    return Promise.resolve();
  },
};

/**
 * API 라우트. 앱은 이 주소들만 부르고 DB 에 직접 닿지 않는다.
 * 기능 스위치는 읽기만 연다. 바꾸는 주소는 두지 않고, 운영자가 nuno_ops 로 바꾼다.
 */
export function createApp(db: SqlClient, options: AppOptions = {}): Hono {
  const {
    devRoutes = false,
    webOrigins = [],
    now = () => new Date(),
    apple = null,
    kakao = null,
    google = null,
    results = null,
    imageCheck = null,
    files = null,
    purchases = null,
    webhook = null,
    alerts = null,
    share = null,
    providerAvailability = {},
  } = options;
  const app = new Hono();

  if (webOrigins.length > 0) {
    app.use(
      "*",
      cors({
        origin: [...webOrigins],
        allowHeaders: ["Authorization", "Content-Type"],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        credentials: false,
      }),
    );
  }

  const appBodyLimit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json({ error: "body_too_large" }, 413),
  });
  // 옷 사진과 트윈 사진을 받는 PUT 두 주소만 이 상한에서 빠진다. 두 주소는 라우트가 자기 상한을 단다.
  const limitBody: MiddlewareHandler = (c, next) =>
    c.req.method === "PUT" &&
    (UPLOAD_CONTENT_PATH.test(c.req.path) || TWIN_REFERENCE_CONTENT_PATH.test(c.req.path))
      ? next()
      : appBodyLimit(c, next);
  app.use("*", limitBody);

  app.get("/v1/health", async (c) => c.json({ ok: true, schemaVersion: await schemaVersion(db) }));

  app.get("/v1/feature-switches", async (c) => {
    // 로그인 없이도 부르므로 이름과 켜짐만 낸다. 끈 까닭과 바꾼 사람은 운영 기록이다.
    const rows = await db.query<FeatureSwitchRow>(
      "SELECT key, enabled FROM feature_switches ORDER BY key",
    );
    return c.json({ switches: rows });
  });

  app.route("/", accountRoutes({ db, now, apple, kakao, google, alerts: alerts ?? NO_ALERTS }));
  app.route("/", goldRoutes({ db, now }));
  app.route("/", marketRoutes({ db, now }));
  app.route("/", wishlistRoutes({ db, now }));
  app.route("/", likeRoutes({ db, now }));
  app.route("/", notificationRoutes({ db, now }));
  app.route("/", socialNotificationRoutes({ db, now }));
  app.route("/", blockRoutes({ db, now }));
  app.route("/", reportRoutes({ db, now, alerts: alerts ?? NO_ALERTS }));
  app.route("/", resultFeedbackRoutes({ db, now }));
  app.route("/", purchaseRoutes({ db, now, source: purchases, webhook }));
  app.route("/", usageRoutes({ db, now }));
  if (results) {
    app.route("/", generationRoutes({ db, now, store: results }));
    app.route("/", uploadRoutes({ db, now, store: results }));
    if (imageCheck) {
      app.route("/", twinReferenceRoutes({ db, now, store: results, check: imageCheck }));
    }
    app.route("/", lookbookRoutes({ db, now, store: results }));
    app.route("/", visibilityRoutes({ db, now, store: results }));
    app.route("/", socialRoutes({ db, now, store: results }));
    app.route("/", feedRoutes({ db, now, store: results }));
    app.route("/", saveRoutes({ db, now, store: results }));
    app.route("/", exploreRoutes({ db, now, store: results }));
    app.route("/", challengeRoutes({ db, now, store: results }));
    if (share) {
      app.route("/", shareRoutes({ ...share, db, now, store: results }));
      // 받는 화면 HTML 은 /v1 밖 /l 에 둔다. 링크 주소가 짧고 앱 API 와 섞이지 않는다.
      app.route(
        "/",
        publicShareRoutes({
          db,
          now,
          store: results,
          publicUrl: share.publicUrl,
          appIntroUrl: share.appIntroUrl ?? "nuno://",
        }),
      );
    }
  }
  if (files) app.route("/", fileRoutes({ ...files, now }));
  if (devRoutes) {
    app.route("/v1/dev", devAccountRoutes({ db, now }));
    app.route("/v1/dev", devGoldRoutes({ db, now }));
    app.route("/v1/dev", devGenerationRoutes({ db, now }));
    app.route("/v1/dev", devProviderRoutes({ db, now, availability: providerAvailability }));
    app.route("/v1/dev", devPurchaseRoutes({ db, now }));
  }

  return app;
}
