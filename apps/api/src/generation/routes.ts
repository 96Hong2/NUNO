import { Hono, type Context } from "hono";
import { currentProviderConfig } from "../account/consent.ts";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { keepResult } from "../lookbook/keep-result.ts";
import type { ResultStore } from "./ports.ts";
import { catalogEntry } from "./provider-catalog.ts";
import { manifestWornItems } from "./manifest-worn-items.ts";
import { requestHash } from "./request-hash.ts";
import { manifestTwin, twinReferenceRow } from "./twin-reference.ts";
import { hasSignableTime } from "./signed-url.ts";
import { manifestUploadIds } from "./upload-check.ts";
import { QUEUE_WAIT_SECONDS } from "./worker.ts";
import { isPastRetention } from "./result-retention.ts";

export interface GenerationDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 접수 거절 코드와 HTTP 상태. */
const REJECTIONS: Record<string, 402 | 403 | 409 | 429 | 503> = {
  consent_required: 403,
  consent_text_outdated: 409,
  provider_unavailable: 503,
  payment_changed: 409,
  account_inactive: 403,
  insufficient_gold: 402,
  switch_off: 503,
  trial_daily_limit: 429,
  request_mismatch: 409,
};

const REQUEST_ID = /^[A-Za-z0-9_-]{8,100}$/;
/** 화면이 보여 준 결제. 없으면 접수 함수가 무료 잔액으로 고른다. */
const PAY_WITH = new Set(["trial", "gold"]);
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 입력 목록 JSON 글자 수 상한. 트윈 판과 옷 몇 벌이면 이보다 훨씬 작다. */
const MANIFEST_MAX_CHARS = 16_384;
const WORN_ITEMS_MAX_CHARS = 16_384;

interface JobRow {
  id: string;
  status: string;
  payment_kind: "trial" | "gold";
  failure_code: string | null;
  result_id: string | null;
  r2_key: string | null;
  storage_state: string | null;
  delete_due_at: Date | null;
  hold_status: string | null;
  hold_amount: number | null;
  hidden_at: Date | null;
  provider: string | null;
  model: string | null;
  input_manifest: unknown;
  saved_look_id: string | null;
}

const JOB_VIEW = `
  SELECT j.id, j.status, j.payment_kind, j.failure_code, r.id AS result_id, r.r2_key,
         r.storage_state, r.delete_due_at, h.status AS hold_status, h.amount AS hold_amount,
         r.hidden_at, pc.provider, pc.model, j.input_manifest, l.id AS saved_look_id
  FROM generation_jobs j
  LEFT JOIN provider_configs pc ON pc.id = j.provider_config_id
  LEFT JOIN generation_results r ON r.job_id = j.id
  LEFT JOIN looks l ON l.user_id = j.user_id AND l.lookbook_id IS NULL AND l.result_id = r.id
  LEFT JOIN gold_holds h ON h.ref_kind = 'generation_job' AND h.ref_id = j.id
  WHERE j.user_id = $1`;

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

async function hasJob(db: SqlClient, userId: string, requestId: string): Promise<boolean> {
  const rows = await db.query(
    "SELECT 1 FROM generation_jobs WHERE user_id = $1 AND idempotency_key = $2",
    [userId, requestId],
  );
  return rows.length > 0;
}

/** 「이대로 입히기」 접수, 작업 조회, 결과 버리기와 저장. 사용자 ID 는 세션에서만 얻는다. */
export function generationRoutes({ db, now, store }: GenerationDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);

  async function view(row: JobRow | undefined) {
    // 신고나 계정 삭제 신청으로 숨긴 결과의 작업은 없는 작업과 같다.
    if (!row || row.hidden_at !== null) return null;
    const at = now();
    // 저장하지 않은 결과는 보관 기한이 지나면 정리 전이라도 주소를 주지 않는다. 1초도 안 남았으면 지난 것으로 본다.
    const viewable =
      row.storage_state === "kept" ||
      (row.storage_state === "gen30" &&
        !isPastRetention(row.delete_due_at, at) &&
        hasSignableTime(at, row.delete_due_at ?? undefined));
    const showResult = row.status === "succeeded" && row.r2_key !== null && viewable;
    // gen30 주소는 보관 기한을 넘겨 살지 않는다. 정리가 파일을 지우기 전에도 기한 뒤에는 403 이다.
    const notAfter = row.storage_state === "gen30" ? (row.delete_due_at ?? undefined) : undefined;
    const twin = manifestTwin(row.input_manifest);
    return {
      jobId: row.id,
      status: row.status,
      paymentKind: row.payment_kind,
      failureCode: row.failure_code,
      // 접수 때 고른 공급사 설정 줄의 공급사 이름. 시험 빌드의 완성 룩 화면이 작게 보인다
      provider: row.provider,
      providerLabel: row.provider
        ? (catalogEntry(row.provider, row.model ?? "")?.label ?? row.provider)
        : null,
      // 「신고하기」 가 대상으로 보내는 결과 ID. 결과가 없거나 주소를 주지 않는 결과면 null 이다.
      resultId: showResult ? row.result_id : null,
      result: showResult && row.r2_key ? await store.signedUrl(row.r2_key, at, notAfter) : null,
      // 「모든 룩」 에 저장한 룩 ID. 앱은 이것으로 저장한 결과를 다시 열어도 저장한 상태로 보인다.
      savedLookId: showResult ? row.saved_look_id : null,
      twinPreset: typeof twin === "object" && twin !== null ? twin.preset : null,
      wornItems: manifestWornItems(row.input_manifest),
      refund:
        row.hold_status === "released"
          ? { kind: row.payment_kind, amount: row.hold_amount ?? 0 }
          : null,
    };
  }

  routes.post("/v1/generation-jobs", auth, async (c) => {
    const body = await readJsonObject(c);
    const requestId = body?.requestId;
    const manifest = body?.manifest;
    const consentVersion = body?.consentVersion;
    const payWith = body?.payWith ?? null;
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) {
      return badRequest(c, "invalid_body");
    }
    if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
      return badRequest(c, "invalid_body");
    }
    const manifestJson = JSON.stringify(manifest);
    if (manifestJson.length > MANIFEST_MAX_CHARS) return badRequest(c, "invalid_body");
    if (!Number.isInteger(consentVersion)) return badRequest(c, "invalid_body");
    if (payWith !== null && (typeof payWith !== "string" || !PAY_WITH.has(payWith))) {
      return badRequest(c, "invalid_body");
    }
    // 그 사용자가 올려 확정한 파일만 입력으로 받는다. 꼴이 틀린 ID, 남의 ID, 없는 ID 는 같은 답이다.
    // 같은 요청 ID 로 이미 접수한 작업이 있으면 접수 함수가 그 작업을 돌려주므로 다시 보지 않는다.
    // worker 는 선점 시각으로 다시 본다. 접수는 대기 상한만큼 뒤의 시각으로 봐, 받은 작업이 기한에 걸리지 않게 한다.
    const uploadIds = manifestUploadIds(manifest);
    if (!uploadIds) return c.json({ error: "invalid_upload" }, 422);
    // 트윈 판 번호는 그 사용자가 쓸 수 있는 판이어야 한다(1 은 프리셋 기본, 2 이상은 자기 판).
    // 남의 번호, 없는 번호, 다른 프리셋의 번호는 같은 답이고 골드를 묶기 전에 끝난다.
    // `twin` 칸이 없는 목록은 여기서 막지 않는다. worker 가 공급사를 부르지 않고 input_invalid 로 끝낸다.
    const twin = manifestTwin(manifest);
    if (twin === null) return c.json({ error: "invalid_twin" }, 422);
    const checkTwin = twin !== "absent";
    if ((uploadIds.length > 0 || checkTwin) && !(await hasJob(db, c.get("userId"), requestId))) {
      if (uploadIds.length > 0) {
        const owned = await db.query<{ id: string }>(
          "SELECT id FROM nuno_job_uploads($1, $2, $3)",
          [c.get("userId"), uploadIds, new Date(now().getTime() + QUEUE_WAIT_SECONDS * 1000)],
        );
        if (owned.length !== uploadIds.length) return c.json({ error: "invalid_upload" }, 422);
      }
      if (checkTwin && !(await twinReferenceRow(db, c.get("userId"), twin))) {
        return c.json({ error: "invalid_twin" }, 422);
      }
    }
    // 앱 번들 문구가 지금 공급사 설정 줄의 판과 다르면 동의 주소와 같은 409 를 준다.
    // 그사이 판이 바뀌면 접수 함수가 같은 코드로 한 번 더 막는다.
    const config = await currentProviderConfig(db, c.get("userId"));
    if (!config) return c.json({ error: "provider_unavailable" }, 503);
    if (consentVersion !== config.consentTextVersion) {
      return c.json({ error: "consent_text_outdated" }, 409);
    }

    const [row] = await db.query<{
      job_id: string | null;
      status: string | null;
      payment_kind: string | null;
      error_code: string | null;
    }>("SELECT * FROM nuno_submit_job($1, $2, $3, $4, $5, $6, $7)", [
      c.get("userId"),
      requestId,
      requestHash(manifest),
      manifestJson,
      config.consentTextVersion,
      now(),
      payWith,
    ]);
    if (!row) throw new Error("nuno_submit_job 이 행을 주지 않았다");
    if (row.error_code) {
      return c.json({ error: row.error_code }, REJECTIONS[row.error_code] ?? 400);
    }
    return c.json({ jobId: row.job_id, status: row.status, paymentKind: row.payment_kind }, 202);
  });

  routes.get("/v1/generation-jobs/by-request/:requestId", auth, async (c) => {
    const requestId = c.req.param("requestId");
    if (!REQUEST_ID.test(requestId)) return notFound(c);
    const [row] = await db.query<JobRow>(`${JOB_VIEW} AND j.idempotency_key = $2`, [
      c.get("userId"),
      requestId,
    ]);
    const job = await view(row);
    return job ? c.json(job) : notFound(c);
  });

  routes.get("/v1/generation-jobs/:id", auth, async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return notFound(c);
    const [row] = await db.query<JobRow>(`${JOB_VIEW} AND j.id = $2`, [c.get("userId"), id]);
    const job = await view(row);
    return job ? c.json(job) : notFound(c);
  });

  routes.post("/v1/generation-jobs/:id/keep", auth, async (c) => {
    const id = c.req.param("id");
    if (!UUID.test(id)) return notFound(c);
    const wornItems = (await readJsonObject(c))?.wornItems;
    if (!Array.isArray(wornItems) || JSON.stringify(wornItems).length > WORN_ITEMS_MAX_CHARS) {
      return badRequest(c, "invalid_body");
    }
    const lookId = await keepResult(db, store, c.get("userId"), id, wornItems, now());
    return lookId ? c.json({ lookId }) : notFound(c);
  });

  return routes;
}

const PROVIDER_MODES = new Set(["succeed", "refuse", "hang"]);
const DELAY_MAX_MS = 600_000;

/** 개발 전용 가짜 공급사 모드. 그 사용자의 다음 작업부터 worker 가 따른다. */
export function devGenerationRoutes({
  db,
  now,
}: Pick<GenerationDeps, "db" | "now">): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  routes.post("/provider", requireUser(db, now), async (c) => {
    const body = await readJsonObject(c);
    const mode = body?.mode;
    const delayMs = body?.delayMs ?? 0;
    const failCheckOnce = body?.failCheckOnce ?? false;
    if (typeof mode !== "string" || !PROVIDER_MODES.has(mode)) return badRequest(c, "invalid_body");
    if (
      !Number.isInteger(delayMs) ||
      (delayMs as number) < 0 ||
      (delayMs as number) > DELAY_MAX_MS
    ) {
      return badRequest(c, "invalid_body");
    }
    if (typeof failCheckOnce !== "boolean") return badRequest(c, "invalid_body");
    await db.query("SELECT nuno_dev_set_provider_mode($1, $2, $3, $4)", [
      c.get("userId"),
      mode,
      delayMs,
      failCheckOnce,
    ]);
    return c.body(null, 204);
  });
  return routes;
}
