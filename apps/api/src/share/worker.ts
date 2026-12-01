import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";

export interface ShareWorkerDeps {
  db: SqlClient;
  store: ResultStore;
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
