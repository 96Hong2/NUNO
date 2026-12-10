import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { createFakeImageCheck } from "../adapters/fake-image-check.ts";
import { createFakePurchaseSource } from "../adapters/fake-purchase-source.ts";
import { createFakeProvider } from "../adapters/fake-provider.ts";
import { createLogPushSender } from "../adapters/log-push.ts";
import { createLogOperatorAlert } from "../adapters/operator-alert.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { createRevenueCatSource } from "../adapters/revenuecat.ts";
import { confirmDueDeletions } from "../account/worker.ts";
import {
  devProviderMode,
  expireQueuedJobs,
  expireResults,
  runNextJob,
  settleBudgets,
  sweepJobs,
  type ClaimedJob,
  type ProviderChoice,
  type WorkerDeps,
} from "../generation/worker.ts";
import { catalogEntry } from "../generation/provider-catalog.ts";
import { reconcileRecentPurchasers } from "../purchase/worker.ts";
import { escalateOverdueReports } from "../safety/worker.ts";
import { sweepShareCopies, sweepShareCopyTrash } from "../share/worker.ts";
import { appleFromEnv } from "./apple.ts";
import { hasReleaseProvider, openRealProvider, providerAvailability } from "./providers.ts";
import { isRelease, releaseConfigErrors, stopOnReleaseConfigErrors } from "./release-config.ts";
import { openResultStoreOrExit } from "./result-store.ts";

// 작업 worker 시작점. API 서버와 따로 돌고, 같은 DATABASE_URL(nuno_api)과 결과 폴더와 서명 키를 쓴다.
// 공급사 호출 중에 내려가도 묶인 골드는 다음 예약 작업이 선점 기한을 보고 푼다.
const env = process.env;
// 생성 공급사는 작업을 받은 공급사 설정 줄의 (공급사, 모델)로 고른다. 출시 설정에서 쓸 수 있는 실제 공급사 키가
// 하나도 없으면 가짜만 꽂은 것으로 본다. 출력 검사는 아직 가짜다. 실제 어댑터를 꽂을 때 이 값을 함께 바꾼다.
// 출시 설정이면 가짜 어댑터와 개발 전용 값으로는 시작하지 않는다.
stopOnReleaseConfigErrors(
  releaseConfigErrors(env, {
    role: "worker",
    provider: hasReleaseProvider(env) ? "real" : "fake",
    imageCheck: "fake",
  }),
  "worker",
);
const url = env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL 이 없다. nuno_api 접속 주소를 환경 변수로 넣는다");
const port = Number(env.PORT ?? 8787);

const CLAIM_INTERVAL_MS = 1000;
const SWEEP_INTERVAL_MS = 60_000;
/** 한 worker 가 함께 돌리는 작업 수. 가짜 공급사 줄의 max_concurrency 와 같게 둔다. */
const MAX_ACTIVE_JOBS = 4;

const IMAGE_TYPES: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

// 가짜 공급사 결과: NUNO_FAKE_RESULT_IMAGE 가 있으면 그 그림 한 장, 없으면 요청을 되돌린다
// (앱이 올린 무대 그림, 없으면 요청한 트윈 사진). 개발 서버에서 결과가 입힌 트윈과 옷으로 보이게 한다.
const fakeImagePath = env.NUNO_FAKE_RESULT_IMAGE;
const fakeImage = fakeImagePath
  ? {
      image: new Uint8Array(await readFile(fakeImagePath)),
      mimeType: IMAGE_TYPES[extname(fakeImagePath).toLowerCase()] ?? "image/jpeg",
    }
  : { mirrorRequest: true };

const db = openPostgres(url);
const devRoutes = env.NUNO_DEV_ROUTES === "1";
const release = isRelease(env);

// 공급사 설정 줄이 가짜(fake)면 가짜 공급사, 실제 공급사면 그 줄의 모델로 연 어댑터다. 출시 설정은 가짜 줄을 부르지 않는다.
// 키가 없거나, 출시 설정에서 막았거나, 목록에 없는 모델이면 공급사 없이 돌려주고 작업은 시도 줄 없이 공급사 오류로 끝난다.
// 모델은 작업을 받은 공급사 설정 줄의 값을 시도 줄에 적는다.
async function chooseProvider(job: ClaimedJob): Promise<ProviderChoice> {
  const name = job.providerConfig?.provider ?? "fake";
  if (name !== "fake" || release) {
    const model = job.providerConfig?.model ?? name;
    const provider = openRealProvider(env, name, model);
    if (!provider) {
      // 시도 줄이 남지 않으므로 까닭을 로그에만 남긴다. 키 값은 적지 않는다
      const entry = catalogEntry(name, model);
      const why = entry ? providerAvailability(env, entry) : "목록에 없는 모델";
      console.error(`작업 ${job.jobId}: 공급사 ${name}, 모델 ${model} 을 열 수 없다(${why}). 시도 없이 provider_error 로 끝낸다`);
    }
    return { provider, model, failCheckOnce: false };
  }
  const mode = devRoutes
    ? await devProviderMode(db, job.userId)
    : { mode: "succeed" as const, delayMs: 0, failCheckOnce: false };
  return {
    provider: createFakeProvider(mode.mode, 0.04, { delayMs: mode.delayMs, ...fakeImage }),
    model: job.providerConfig?.model ?? "fake",
    failCheckOnce: mode.failCheckOnce,
    wantsStagePreview: !fakeImagePath,
  };
}

const deps: WorkerDeps = {
  db,
  store: openResultStoreOrExit(env, port, "worker").store,
  check: createFakeImageCheck(),
  push: createLogPushSender(),
  now: () => new Date(),
  chooseProvider,
};

let active = 0;
const claimTimer = setInterval(() => {
  if (active >= MAX_ACTIVE_JOBS) return;
  active += 1;
  // 대기 상한을 넘긴 접수 작업은 선점 함수가 공급사를 부르지 않고 끝낸다.
  runNextJob(deps)
    .then((done) => {
      if (done) console.log(`작업 ${done.jobId}: ${done.outcome}`);
    })
    .catch((error: unknown) => console.error("작업 선점 실패", error))
    .finally(() => {
      active -= 1;
    });
}, CLAIM_INTERVAL_MS);

// 하루 대조가 읽을 구매 목록. API 와 같은 규칙이다(개발은 가짜 구매 기록, 운영은 RevenueCat).
const revenueCatKey = env.REVENUECAT_SECRET_KEY;
const purchaseDeps = {
  db,
  now: () => new Date(),
  source: devRoutes
    ? createFakePurchaseSource(db)
    : revenueCatKey
      ? createRevenueCatSource(revenueCatKey)
      : null,
};

// 운영자 알림. 발송 수단이 정해지기 전까지 서버 로그에 남긴다.
const operatorAlerts = createLogOperatorAlert();

// 계정 삭제 확정. Apple 설정은 API 와 같은 환경 변수다. 없으면 Apple 자격이 있는 계정의 철회를 실패로 적는다.
const deletionDeps = {
  db,
  now: () => new Date(),
  store: deps.store,
  purchases: purchaseDeps.source,
  apple: appleFromEnv(env),
  alerts: operatorAlerts,
};

// 예약 작업 단계. 선점 기한이 지난 작업을 먼저 끝내야 그 작업의 남은 예약을 같은 바퀴에서 정산한다.
// 단계마다 따로 막아, 한 단계가 실패해도 같은 바퀴의 다음 단계는 돈다.
const SWEEP_STEPS: { name: string; run: () => Promise<number>; done: (n: number) => string }[] = [
  {
    name: "선점 기한",
    run: () => sweepJobs(deps),
    done: (n) => `선점 기한이 지난 작업 ${n}건을 실패와 풀기로 정리했다`,
  },
  {
    name: "예산 정산",
    run: () => settleBudgets(deps),
    done: (n) => `끝난 작업의 예산 예약 ${n}건을 정산했다`,
  },
  {
    name: "대기 상한",
    run: () => expireQueuedJobs(deps),
    done: (n) => `대기 상한을 넘긴 접수 작업 ${n}건을 끝냈다`,
  },
  {
    name: "결과 보관 기한",
    run: () => expireResults(deps),
    done: (n) => `보관 기한이 지난 결과 ${n}건을 지웠다`,
  },
  {
    name: "하루 구매 대조",
    run: () => reconcileRecentPurchasers(purchaseDeps),
    done: (n) => `결제 창을 연 사용자 ${n}명의 구매를 다시 대조했다`,
  },
  {
    name: "신고 밀림",
    run: () => escalateOverdueReports({ db, now: () => new Date(), alerts: operatorAlerts }),
    done: (n) => `24시간 넘게 처리하지 않은 신고 ${n}건을 운영자에게 알렸다`,
  },
  {
    name: "공유 사본 지우기",
    run: () => sweepShareCopyTrash(deps),
    done: (n) => `행이 지워진 공유 링크의 사본 ${n}개를 지웠다`,
  },
  {
    name: "닫힌 공유 링크 사본 지우기",
    run: () => sweepShareCopies(deps),
    done: (n) => `닫힌 공유 링크의 사본 ${n}개를 지웠다`,
  },
  {
    name: "계정 삭제 확정",
    run: () => confirmDueDeletions(deletionDeps),
    done: (n) => `기한이 지난 계정 ${n}개의 삭제를 확정했다`,
  },
];

// 앞 바퀴가 끝나기 전에는 새 바퀴를 시작하지 않는다.
let sweeping = false;
const sweep = async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    for (const step of SWEEP_STEPS) {
      try {
        const n = await step.run();
        if (n > 0) console.log(`예약 작업: ${step.done(n)}`);
      } catch (error) {
        console.error(`예약 작업 실패(${step.name})`, error);
      }
    }
  } finally {
    sweeping = false;
  }
};
void sweep();
const sweepTimer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);

function stop() {
  clearInterval(claimTimer);
  clearInterval(sweepTimer);
  void db.close().finally(() => process.exit(0));
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
console.log(
  `worker: ${CLAIM_INTERVAL_MS}ms 마다 선점(대기 상한 확인 포함), ${SWEEP_INTERVAL_MS}ms 마다 예약 작업`,
);
if (devRoutes) console.log("개발 전용 가짜 공급사 모드를 사용자별로 읽는다(NUNO_DEV_ROUTES=1)");
