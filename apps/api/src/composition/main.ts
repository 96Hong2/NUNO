import { serve } from "@hono/node-server";
import { randomBytes, randomUUID } from "node:crypto";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakePurchaseSource } from "../adapters/fake-purchase-source.ts";
import { createJpegAiLabeler } from "../adapters/jpeg-ai-label.ts";
import { createLogOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createRevenueCatSource } from "../adapters/revenuecat.ts";
import { createApp } from "../app.ts";
import { appleFromEnv } from "./apple.ts";
import { availabilityMap } from "./providers.ts";
import { releaseConfigErrors, stopOnReleaseConfigErrors } from "./release-config.ts";
import { openResultStoreOrExit } from "./result-store.ts";
import { socialAuthFromEnv } from "./social-auth.ts";

// API 서버 시작점. DATABASE_URL 은 nuno_api 접속 주소다(비밀번호 포함, 저장소에 두지 않는다).
const env = process.env;
const devRoutes = env.NUNO_DEV_ROUTES === "1";
// 카카오, Google 검증기. 키가 없고 개발 주소도 꺼져 있으면 그 로그인 주소는 503 이다.
const social = socialAuthFromEnv(env, devRoutes);
// 출시 설정이면 개발 전용 주소를 켤 값, 출시용이 아닌 공개 주소, 가짜 이미지 검사를 막는다.
// 트윈 사진 올리기의 이미지 검사는 지금 가짜다. 실제 어댑터를 꽂을 때 이 값을 함께 바꾼다.
// 카카오, Google 은 키가 빠졌거나 가짜 검증기면 막는다.
stopOnReleaseConfigErrors(
  releaseConfigErrors(env, { role: "api", imageCheck: "fake", ...social.kinds }),
  "API",
);
const url = env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL 이 없다. nuno_api 접속 주소를 환경 변수로 넣는다");
const port = Number(env.PORT ?? 8787);

// Apple 설정이 하나라도 빠지면 Apple 로그인 주소는 503 을 낸다.
const apple = appleFromEnv(env);

const webOrigins = (env.NUNO_WEB_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

// 결과 사진 저장소. NUNO_STORAGE=r2 면 R2 비공개 버킷의 서명 주소를, 아니면 이 서버의 `/v1/files` 서명 주소를 준다.
const { store, fileSecret } = openResultStoreOrExit(env, port, "API");

const db = openPostgres(url);
// 구매 목록: 개발 서버는 가짜 구매 기록, 운영은 RevenueCat. 둘 다 없으면 구매 대조가 503 이다.
const revenueCatKey = env.REVENUECAT_SECRET_KEY;
const purchases = devRoutes
  ? createFakePurchaseSource(db)
  : revenueCatKey
    ? createRevenueCatSource(revenueCatKey)
    : null;

const webhookAuthorization = env.REVENUECAT_WEBHOOK_AUTH;
const webhook = webhookAuthorization
  ? { authorization: webhookAuthorization, hmacSecret: env.REVENUECAT_WEBHOOK_HMAC_SECRET }
  : null;

const app = createApp(db, {
  devRoutes,
  webOrigins,
  apple,
  kakao: social.kakao,
  google: social.google,
  results: store,
  imageCheck: createFakeImageCheck(),
  files: fileSecret ? { secret: fileSecret, read: (key) => store.read(key) } : null,
  purchases,
  webhook,
  alerts: createLogOperatorAlert(),
  // 공유 링크 주소의 앞부분은 서명 주소와 같다. 받는 화면이 이 API 서버에 있다.
  share: {
    labeler: createJpegAiLabeler(),
    newToken: () => randomBytes(24).toString("base64url"),
    newId: randomUUID,
    publicUrl: env.NUNO_PUBLIC_API_URL ?? `http://localhost:${port}`,
    // 스토어 주소가 생기기 전에는 앱 주소 방식(nuno://)으로 앱을 연다.
    appIntroUrl: env.NUNO_APP_INTRO_URL || "nuno://",
  },
  providerAvailability: availabilityMap(env),
});
serve({ fetch: app.fetch, port });
console.log(`API 서버: http://localhost:${port}`);
if (devRoutes)
  console.log("개발 전용 주소 /v1/dev 를 켰다(NUNO_DEV_ROUTES=1). 운영에서는 켜지 않는다");
if (!apple) console.log("Apple 설정 환경 변수가 없어 /v1/auth/apple 은 503 을 낸다");
if (!social.kakao) console.log("KAKAO_APP_ID 가 없어 /v1/auth/kakao 는 503 을 낸다");
if (!social.google) console.log("GOOGLE_CLIENT_IDS 가 없어 /v1/auth/google 은 503 을 낸다");
if (!purchases) console.log("구매 목록 설정(REVENUECAT_SECRET_KEY)이 없어 구매 대조는 503 을 낸다");
if (!webhook) console.log("웹훅 인증 값(REVENUECAT_WEBHOOK_AUTH)이 없어 웹훅은 503 을 낸다");
