import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import type { PurchaseSource } from "../purchase/ports.ts";
import { reconcilePurchases } from "../purchase/reconcile.ts";
import type { OperatorAlert } from "../safety/ports.ts";
import type { AppleTokenRevoker } from "./apple.ts";

export interface DeletionWorkerDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
  /** 구매 목록. 없으면 최종 대조를 건너뛴다. */
  purchases: PurchaseSource | null;
  /** Apple 설정이 없으면 null 이다. 그때 Apple 자격이 있는 계정은 철회 실패로 적는다. */
  apple: AppleTokenRevoker | null;
  alerts: OperatorAlert;
}

/** 한 바퀴에 확정을 시도하는 사용자 상한. 남은 사용자는 다음 바퀴가 이어서 한다. */
export const DELETION_CONFIRMS_PER_SWEEP = 20;

/**
 * 확정 준비(최종 대조, 파일 지우기, DB 확정)가 실패했을 때 다음 시도까지 기다리는 시간.
 * 확정 시작 함수가 고른 사용자를 다른 worker 가 다시 고르지 않는 선점 기한도 이 값이다.
 */
export const DELETION_RETRY_MS = 10 * 60 * 1000;

/** 확정 때 지우는 파일 접두어. 키 꼴은 결과 저장소(`signed-url.ts`)의 세 자리다. */
const filePrefixes = (userId: string) => [`u/${userId}/`, `gen30/${userId}/`, `job-in/${userId}/`];

type Prepared = "ready" | "postponed";

/** 실패 로그에 남기는 단계 이름. 오류 글에는 파일 경로(u/<사용자 ID>/…)가 들 수 있어 남기지 않는다. */
type Stage = "구매 대조" | "Apple 철회 기록" | "파일 지우기" | "DB 확정";

const errorCode = (caught: unknown) =>
  (caught as { code?: unknown } | null)?.code?.toString() ??
  (caught instanceof Error ? caught.name : "unknown");

/**
 * 계정 삭제 확정. 기한이 지난 삭제 대기 사용자를 한 명씩 골라 준비하고 확정한다.
 * 사용자마다 따로 막아, 한 사용자가 실패해도 다음 사용자를 본다. 실패한 사용자는 다음 시도 시각을 뒤로 민다.
 * 로그와 운영자 알림에는 사용자 ID 를 남기지 않는다. 확정한 사용자 수를 돌려준다.
 */
export async function confirmDueDeletions(deps: DeletionWorkerDeps): Promise<number> {
  const { db, now } = deps;
  let confirmed = 0;
  for (let i = 0; i < DELETION_CONFIRMS_PER_SWEEP; i += 1) {
    const at = now();
    const [row] = await db.query<{ user_id: string }>(
      "SELECT user_id FROM nuno_deletion_start_next($1, $2)",
      [at, DELETION_RETRY_MS / 1000],
    );
    if (!row) break;
    const progress: { stage: Stage } = { stage: "구매 대조" };
    try {
      if ((await prepare(deps, row.user_id, at, progress)) === "postponed") continue;
      progress.stage = "DB 확정";
      await confirm(deps, row.user_id, at);
      confirmed += 1;
    } catch (caught) {
      console.error(
        `계정 삭제 확정 실패(${progress.stage}, ${errorCode(caught)}). 다음 시도 시각을 미룬다`,
      );
      await db.query("SELECT nuno_deletion_postpone($1, $2)", [
        row.user_id,
        new Date(at.getTime() + DELETION_RETRY_MS),
      ]);
    }
  }
  return confirmed;
}

/** 구매 목록 최종 대조, Apple 토큰 철회, 파일 지우기. 철회 실패로 확정을 미뤘으면 postponed 다. */
async function prepare(
  deps: DeletionWorkerDeps,
  userId: string,
  at: Date,
  progress: { stage: Stage },
): Promise<Prepared> {
  const { db, purchases, apple, store } = deps;
  // 웹훅이 빠진 결제를 연결을 끊기 전에 그 계정 원장에 넣는다.
  if (purchases) await reconcilePurchases(db, purchases, userId, at);

  progress.stage = "Apple 철회 기록";
  const [credential] = await db.query<{ refresh_token_encrypted: string }>(
    "SELECT refresh_token_encrypted FROM nuno_deletion_credential($1, $2)",
    [userId, at],
  );
  if (credential) {
    let revoked = false;
    if (apple) {
      try {
        await apple.revokeRefreshToken(credential.refresh_token_encrypted, at);
        revoked = true;
      } catch (caught) {
        console.error(`Apple 토큰 철회 실패(${errorCode(caught)})`);
      }
    }
    const [recorded] = await db.query<{ give_up: boolean }>(
      "SELECT give_up FROM nuno_deletion_record_revoke($1, $2, $3)",
      [userId, revoked, at],
    );
    if (!revoked && !recorded?.give_up) return "postponed";
  }

  progress.stage = "파일 지우기";
  for (const prefix of filePrefixes(userId)) await store.removePrefix(prefix);
  return "ready";
}

async function confirm(deps: DeletionWorkerDeps, userId: string, at: Date): Promise<void> {
  const [row] = await deps.db.query<{
    record_id: string | null;
    apple_revoke: string | null;
    error_code: string | null;
  }>("SELECT record_id, apple_revoke, error_code FROM nuno_deletion_confirm($1, $2)", [userId, at]);
  if (!row?.record_id) throw new Error(`확정 함수가 거절했다: ${row?.error_code ?? "행 없음"}`);
  if (row.apple_revoke === "failed") {
    // 확정은 이미 커밋됐다. 알림이 실패해도 확정을 실패로 세지 않고 로그만 남긴다.
    await deps.alerts
      .send({
        kind: "apple_revoke_failed",
        ref: row.record_id,
        message: "신청 10일이 지나도 Apple 토큰을 철회하지 못해 철회 없이 계정 삭제를 확정했어요",
      })
      .catch((caught: unknown) => {
        console.error(`운영자 알림 실패(권리 처리 기록 ${row.record_id}, ${errorCode(caught)})`);
      });
  }
}
