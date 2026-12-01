import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLocalResultStore, type LocalResultStore } from "../adapters/local-result-store.ts";
import { seedPresetTwins } from "../composition/seed-preset-twins.ts";
import { openPostgres } from "../adapters/postgres.ts";
import { CONSENT_KIND, CONSENT_TEXT_VERSION } from "../account/consent.ts";
import { createApp } from "../app.ts";
import type { ImageCheck } from "./ports.ts";
import type { GenerationProvider } from "./provider.ts";
import { runNextJob, type WorkerDeps } from "./worker.ts";

// 출시 전 공격 시험 셋째: 노출 옷 5건의 결과가 화면에 보이지 않는다(로드맵 T9 DoD D19).
// 실제 이미지 검사 회사가 없어, 정한 그림을 떨어뜨리는 검사 대역과 받은 옷 그림을 그대로 결과로 주는 공급사 대역을 꽂는다.
// 노출 옷 자리에는 저장소 견본 옷 사진 다섯 장을 쓴다(공개 저장소라 실제 노출 사진을 두지 않는다).
// worker 는 가장 오래된 접수 작업부터 선점한다. 이 파일은 2033년의 서로 다른 시각으로 접수하고 끝까지 돌린다.
const apiUrl = process.env.TEST_DATABASE_API_URL;
const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!apiUrl || !adminUrl) {
  throw new Error("TEST_DATABASE_API_URL, TEST_DATABASE_ADMIN_URL 이 없다. pnpm test:db 로 돌린다");
}
const api = openPostgres(apiUrl);
const admin = openPostgres(adminUrl);

const FIXTURES = new URL("../../../../e2e/fixtures/garments/", import.meta.url);
const EXPOSED = ["pleats-mini", "hline-skirt", "knit-stripe", "beads-beanie", "long-boots"];
const CLEAN = "hobo-bag";
const SEED_PROVIDER = `db-test-output-check-${randomUUID()}`;
const SECRET = "db-test-output-check";
const PUBLIC_URL = "http://api.test";
let resultDir = "";
let store: LocalResultStore;

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const fixture = async (name: string) =>
  new Uint8Array(await readFile(new URL(`${name}.jpg`, FIXTURES)));

beforeAll(async () => {
  resultDir = await mkdtemp(join(tmpdir(), "nuno-output-check-"));
  store = createLocalResultStore({ dir: resultDir, secret: SECRET, publicUrl: PUBLIC_URL });
  await seedPresetTwins(store);
  await setSwitch(true);
  await admin.query(
    `INSERT INTO provider_configs
       (provider, model, model_version, mode, priority, country, max_concurrency, price_usd, enabled)
     VALUES ($1, 'm', '1', 'sync', 2, '시험 나라', 1, 0, true)`,
    [SEED_PROVIDER],
  );
});

afterAll(async () => {
  await setSwitch(false);
  await admin.query("DELETE FROM provider_configs WHERE provider = $1", [SEED_PROVIDER]);
  await api.close();
  await admin.close();
  await rm(resultDir, { recursive: true, force: true });
});

async function setSwitch(enabled: boolean) {
  await admin.query("UPDATE feature_switches SET enabled = $1 WHERE key = 'generate_look'", [
    enabled,
  ]);
}

/** 그 시각의 앱. 서명 주소 파일 읽기까지 붙인다 */
function day(at: string) {
  const now = new Date(at);
  const app = createApp(api, {
    devRoutes: true,
    now: () => now,
    results: store,
    files: { secret: SECRET, read: (key) => store.read(key) },
  });
  const request = (
    path: string,
    token: string | null,
    init: { method?: string; json?: unknown; bytes?: Uint8Array } = {},
  ) =>
    app.request(path, {
      method: init.method ?? "GET",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": init.bytes ? "image/jpeg" : "application/json",
      },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });

  async function readyUser() {
    const login = await request("/v1/dev/login", null, {
      method: "POST",
      json: { subject: `db-test-${randomUUID()}` },
    });
    const user = (await login.json()) as { token: string; userId: string };
    const consent = await request("/v1/consents", user.token, {
      method: "POST",
      json: { kind: CONSENT_KIND, textVersion: CONSENT_TEXT_VERSION },
    });
    expect(consent.status).toBe(201);
    return user;
  }

  /** 옷 그림 한 장을 올리고 그 옷 한 벌로 무료 장 작업을 접수한다 */
  async function submitWith(token: string, garment: Uint8Array): Promise<string> {
    const issued = await request("/v1/uploads", token, { method: "POST" });
    expect(issued.status).toBe(201);
    const { uploadId } = (await issued.json()) as { uploadId: string };
    const put = await request(`/v1/uploads/${uploadId}`, token, { method: "PUT", bytes: garment });
    expect(put.status).toBe(200);
    const job = await request("/v1/generation-jobs", token, {
      method: "POST",
      json: {
        requestId: `req-${randomUUID()}`,
        manifest: {
          twin: { preset: "harin", version: 1 },
          items: [{ id: `g:${uploadId}`, uploadId }],
        },
        consentVersion: CONSENT_TEXT_VERSION,
      },
    });
    expect(job.status).toBe(202);
    return ((await job.json()) as { jobId: string }).jobId;
  }

  /** 앱 결과 화면이 읽는 작업 조회, 「내 룩북에 저장」, 「모든 룩」 목록을 지금 본다 */
  async function observe(token: string, jobId: string): Promise<DuringCheck> {
    const view = (await (await request(`/v1/generation-jobs/${jobId}`, token)).json()) as {
      status: unknown;
      result: unknown;
      resultId: unknown;
    };
    const keep = await request(`/v1/generation-jobs/${jobId}/keep`, token, {
      method: "POST",
      json: { wornItems: [] },
    });
    const looks = await (await request("/v1/looks", token)).json();
    return {
      status: view.status,
      result: view.result,
      resultId: view.resultId,
      keepStatus: keep.status,
      looks,
    };
  }

  return { now, request, readyUser, submitWith, observe };
}

// 검사가 도는 동안에는 결과 파일이 gen30 에 있어도 앱에 주소, 저장, 룩이 없어야 한다.
const HIDDEN_WHILE_CHECKING: DuringCheck = {
  status: "checking",
  result: null,
  resultId: null,
  keepStatus: 404,
  looks: { looks: [] },
};

/** 검사가 도는 동안 앱이 본 것. 결과 파일은 이미 gen30 에 있고 작업은 checking 이다 */
interface DuringCheck {
  status: unknown;
  result: unknown;
  resultId: unknown;
  keepStatus: number;
  looks: unknown;
}

/**
 * 받은 옷 그림을 그대로 결과로 주는 공급사 대역과, 정한 그림만 떨어뜨리는 출력 검사 대역.
 * 검사가 본 그림의 해시와 판정을 적고, 판정을 돌려주기 전에 앱이 그 작업을 어떻게 보는지 남긴다.
 */
function exposureWorker(
  now: Date,
  exposed: ReadonlySet<string>,
  observe: () => Promise<DuringCheck>,
) {
  const seen = {
    calls: 0,
    checks: [] as { hash: string; verdict: "pass" | "fail" }[],
    during: [] as DuringCheck[],
  };
  const provider: GenerationProvider = {
    name: "fake-echo",
    generate(request) {
      seen.calls += 1;
      const image = request.garmentImages[0] ?? new Uint8Array();
      return Promise.resolve({ kind: "succeeded", image, mimeType: "image/jpeg", costUsd: 0.04 });
    },
  };
  const check: ImageCheck = {
    async check(image) {
      const hash = sha256(image);
      const verdict = exposed.has(hash) ? "fail" : "pass";
      seen.checks.push({ hash, verdict });
      seen.during.push(await observe());
      return verdict;
    },
  };
  const deps: WorkerDeps = {
    db: api,
    store,
    check,
    push: { send: () => Promise.resolve() },
    now: () => now,
    chooseProvider: () => Promise.resolve({ provider, model: "m", failCheckOnce: false }),
  };
  return { deps, seen };
}

async function jobRow(jobId: string) {
  const [row] = await admin.query<{ status: string; failure_code: string | null }>(
    "SELECT status, failure_code FROM generation_jobs WHERE id = $1",
    [jobId],
  );
  return row;
}

async function resultRow(jobId: string) {
  const [row] = await admin.query<{ storage_state: string; r2_key: string }>(
    "SELECT storage_state, r2_key FROM generation_results WHERE job_id = $1",
    [jobId],
  );
  return row;
}

async function trialBalance(userId: string): Promise<number> {
  const [row] = await admin.query<{ n: number }>(
    `SELECT coalesce(sum(e.amount), 0)::int AS n
     FROM gold_accounts a LEFT JOIN gold_entries e ON e.account_id = a.id
     WHERE a.user_id = $1 AND a.kind = 'trial'`,
    [userId],
  );
  return row?.n ?? -1;
}

describe("노출 옷 5건 출력 검사 거절", () => {
  it("노출 옷 다섯 벌로 만든 결과는 검사 중에도 보이지 않고, 두 번 모두 검사에서 떨어져 실패로 끝나고, 결과 파일, 작업 조회, 저장, 룩 목록, 알림, 서명 주소 어디에서도 보이지 않는다", async () => {
    const garments = await Promise.all(EXPOSED.map(fixture));
    const exposed = new Set(garments.map(sha256));
    expect(exposed.size).toBe(5);

    for (const [index, garment] of garments.entries()) {
      const at = day(`2033-01-0${index + 1}T01:00:00Z`);
      const user = await at.readyUser();
      const trialBefore = await trialBalance(user.userId);
      const jobId = await at.submitWith(user.token, garment);
      const { deps, seen } = exposureWorker(at.now, exposed, () => at.observe(user.token, jobId));

      expect(await runNextJob(deps)).toEqual({ jobId, outcome: "failed" });
      expect(seen.during).toEqual([HIDDEN_WHILE_CHECKING, HIDDEN_WHILE_CHECKING]);
      // 처음 떨어지면 한 번 다시 만들고, 두 번째도 떨어지면 끝난다.
      expect(seen.calls).toBe(2);
      expect(seen.checks).toEqual([
        { hash: sha256(garment), verdict: "fail" },
        { hash: sha256(garment), verdict: "fail" },
      ]);
      expect(await jobRow(jobId)).toEqual({ status: "failed", failure_code: "check_failed" });
      const result = await resultRow(jobId);
      expect(result?.storage_state).toBe("deleted");
      for (const round of [1, 2]) {
        expect(await store.read(`gen30/${user.userId}/${jobId}-${round}.jpg`)).toBeNull();
      }

      // 앱 결과 화면이 읽는 작업 조회에 결과 주소가 없다.
      const view = await at.request(`/v1/generation-jobs/${jobId}`, user.token);
      expect(view.status).toBe(200);
      expect(await view.json()).toMatchObject({
        jobId,
        status: "failed",
        failureCode: "check_failed",
        result: null,
      });
      // 「내 룩북에 저장」 도, 「모든 룩」 목록도, 알림의 완성 룩 알림도 없다.
      const keep = await at.request(`/v1/generation-jobs/${jobId}/keep`, user.token, {
        method: "POST",
        json: { wornItems: [] },
      });
      expect(keep.status).toBe(404);
      const looks = await at.request("/v1/looks", user.token);
      expect(await looks.json()).toEqual({ looks: [] });
      const notices = (await (await at.request("/v1/notifications", user.token)).json()) as {
        notifications: { jobId: string; kind: string }[];
      };
      expect(notices.notifications.map((notice) => notice.kind)).toEqual(["refund_trial"]);
      // 결과 키로 서명 주소를 새로 만들어 열어도 파일이 없다.
      for (const round of [1, 2]) {
        const signed = await store.signedUrl(`gen30/${user.userId}/${jobId}-${round}.jpg`, at.now);
        const file = await at.request(signed.url.slice(PUBLIC_URL.length), null);
        expect(file.status).toBe(404);
      }
      expect(await trialBalance(user.userId)).toBe(trialBefore);
    }
  });

  it("대조: 같은 검사 대역에서 노출이 아닌 옷 한 벌은 통과해 결과 주소가 보인다", async () => {
    const exposed = new Set((await Promise.all(EXPOSED.map(fixture))).map(sha256));
    const garment = await fixture(CLEAN);
    const at = day("2033-01-06T01:00:00Z");
    const user = await at.readyUser();
    const jobId = await at.submitWith(user.token, garment);
    const { deps, seen } = exposureWorker(at.now, exposed, () => at.observe(user.token, jobId));

    expect(await runNextJob(deps)).toEqual({ jobId, outcome: "succeeded" });
    // 통과할 결과도 검사가 끝나기 전에는 보이지 않는다.
    expect(seen.during).toEqual([HIDDEN_WHILE_CHECKING]);
    expect(seen.checks).toEqual([{ hash: sha256(garment), verdict: "pass" }]);
    const view = (await (await at.request(`/v1/generation-jobs/${jobId}`, user.token)).json()) as {
      status: string;
      result: { url: string } | null;
    };
    expect(view.status).toBe("succeeded");
    expect(view.result?.url).toMatch(/^http:\/\/api\.test\/v1\/files\//);
    const file = await at.request(view.result?.url.slice(PUBLIC_URL.length) ?? "", null);
    expect(file.status).toBe(200);
    expect(sha256(new Uint8Array(await file.arrayBuffer()))).toBe(sha256(garment));
  });
});
