import type { Migration, SqlDatabase } from "../domain";
import { runMigrations, type MigrationOptions, type MigrationReport } from "./run-migrations";

/**
 * 기기 DB 를 새로 설치한 상태로 되돌린다. 모든 표와 판 번호 표를 한 트랜잭션에서 지우고, 판을 처음부터 다시 적용한다.
 * 행만 비우지 않는 까닭: 옮기기 단계가 넣는 첫 행(프로필 한 줄 등)이 있어 빈 표로는 앱이 열리지 않는다.
 * 지우는 동안 외래 키 검사는 트랜잭션 끝으로 미룬다. 끝에는 표가 모두 없어 걸릴 행이 없다.
 * 지운 내용이 DB 파일의 빈 쪽에 남지 않게, 지울 때는 secure_delete 로 0 을 덮어쓰고 끝에 VACUUM 으로 파일을 다시 쓴다.
 * WAL 모드면 체크포인트로 WAL 파일도 비운다. WAL 이 아니면 그 PRAGMA 는 아무 일도 하지 않는다.
 */
export async function resetDeviceDb(
  db: SqlDatabase,
  migrations: readonly Migration[],
  options: MigrationOptions,
): Promise<MigrationReport> {
  const before = await db.get<{ secure_delete: number }>("PRAGMA secure_delete");
  await db.exec("PRAGMA secure_delete = ON");
  try {
    await db.transaction(async (tx) => {
      await tx.exec("PRAGMA defer_foreign_keys = ON");
      const objects = await tx.all<{ type: "table" | "view"; name: string }>(
        `SELECT type, name FROM sqlite_master
         WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
         ORDER BY CASE type WHEN 'view' THEN 0 ELSE 1 END, rowid DESC`,
      );
      for (const { type, name } of objects) {
        const quoted = `"${name.replaceAll('"', '""')}"`;
        await tx.exec(`DROP ${type === "view" ? "VIEW" : "TABLE"} IF EXISTS ${quoted}`);
      }
    });
    const report = await runMigrations(db, migrations, options);
    await db.exec("VACUUM");
    await db.get("PRAGMA wal_checkpoint(TRUNCATE)");
    return report;
  } finally {
    await db.exec(`PRAGMA secure_delete = ${before?.secure_delete ? "ON" : "OFF"}`);
  }
}

/**
 * 이 설치를 가리키는 표지. DB 파일 머리의 user_version 칸에 둔다(판 사슬은 이 칸을 쓰지 않는다).
 * 비어 있으면(0) 받은 후보 값을 적는다. 앱을 지우고 다시 설치하면 DB 파일이 새로 생겨 값이 바뀐다.
 * 후보는 1 이상 2^31 - 1 이하의 정수여야 한다.
 */
export async function ensureInstallMarker(db: SqlDatabase, candidate: number): Promise<number> {
  if (!Number.isInteger(candidate) || candidate < 1 || candidate > 0x7fffffff) {
    throw new RangeError(`설치 표지 후보가 범위 밖이다: ${candidate}`);
  }
  const current =
    (await db.get<{ user_version: number }>("PRAGMA user_version"))?.user_version ?? 0;
  if (current !== 0) return current;
  await db.exec(`PRAGMA user_version = ${candidate}`);
  return candidate;
}
