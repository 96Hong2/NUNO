import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";

export interface ShareWorkerDeps {
  db: SqlClient;
  store: ResultStore;
}

export interface ShareCopySweepDeps extends ShareWorkerDeps {
  now: () => Date;
}

/** 한 바퀴에 지우는 사본 상한. 남은 사본은 다음 바퀴가 이어서 지운다. */
export const SHARE_COPIES_PER_SWEEP = 100;

/**
 * 행이 지워진 공유 링크의 사본 파일을 지운다(판 18 `share_copy_trash`).
 * 룩이나 결과를 지워 링크 행이 CASCADE 로 사라져도 사본이 저장소에 남지 않게 한다.
 * 파일을 먼저 지우고 줄을 지운다. 파일 지우기가 실패하면 줄이 남아 다음 바퀴가 다시 한다.
 */
export async function sweepShareCopyTrash({ db, store }: ShareWorkerDeps): Promise<number> {
  const rows = await db.query<{ copy_r2_key: string }>(
    "SELECT copy_r2_key FROM nuno_share_copy_trash_next($1)",
    [SHARE_COPIES_PER_SWEEP],
  );
  for (const { copy_r2_key: key } of rows) {
    await store.remove(key);
    await db.query("SELECT nuno_share_copy_trash_done($1)", [key]);
  }
  return rows.length;
}

/**
 * 닫힌 공유 링크의 사본 파일을 지운다(판 19). 공유 중지, 신고, 삭제 신청, 만료일 지남, 주인 계정 정지가 대상이다.
 * 파일을 먼저 지우고 `copy_deleted_at` 을 적는다. 파일 지우기가 실패하면 시각이 비어 다음 바퀴가 다시 한다.
 * 만든 지 10분이 안 된 링크는 판 19 함수가 고르지 않는다. 만들기 주소가 사본을 다 쓴 뒤에 지워야 해서다.
 * 계정 삭제 확정은 `u/<사용자 ID>/` 접두어 지우기로 사본도 함께 지우므로 따로 다루지 않는다.
 */
export async function sweepShareCopies({ db, store, now }: ShareCopySweepDeps): Promise<number> {
  const at = now();
  const rows = await db.query<{ link_id: string; copy_r2_key: string }>(
    "SELECT link_id, copy_r2_key FROM nuno_share_copies_due($1, $2)",
    [at, SHARE_COPIES_PER_SWEEP],
  );
  for (const { link_id: linkId, copy_r2_key: key } of rows) {
    await store.remove(key);
    await db.query("SELECT nuno_share_copy_deleted($1, $2)", [linkId, at]);
  }
  return rows.length;
}
