import type { Migration, SqlDatabase } from "../domain";
import { runMigrations, type MigrationOptions, type MigrationReport } from "./run-migrations";

/**
 * 기기 DB 를 새로 설치한 상태로 되돌린다. 모든 표와 판 번호 표를 한 트랜잭션에서 지우고, 판을 처음부터 다시 적용한다.
 * 행만 비우지 않는 까닭: 옮기기 단계가 넣는 첫 행(프로필 한 줄 등)이 있어 빈 표로는 앱이 열리지 않는다.
 * 지우는 동안 외래 키 검사는 트랜잭션 끝으로 미룬다. 끝에는 표가 모두 없어 걸릴 행이 없다.
 */
export async function resetDeviceDb(
  db: SqlDatabase,
  migrations: readonly Migration[],
  options: MigrationOptions,
): Promise<MigrationReport> {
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
  return runMigrations(db, migrations, options);
}
