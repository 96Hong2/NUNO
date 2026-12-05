import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SqlClient } from "./sql-client.ts";

/** 판 옮기기 SQL 파일 폴더. 파일 이름은 `<네 자리 판 번호>_<이름>.sql` 이다. */
export const MIGRATIONS_DIR = new URL("../../db/migrations", import.meta.url).pathname;

const FILE = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export interface MigrationReport {
  from: number;
  to: number;
}

/**
 * 아직 적용하지 않은 판을 차례로 적용한다. 판마다 트랜잭션 하나이고, 표는 nuno_owner 가 갖는다.
 * 관리자 계정(nuno_owner 의 구성원)으로 부른다. main 에 머지된 판 파일은 고치지 않는다.
 */
export async function migrate(db: SqlClient, dir = MIGRATIONS_DIR): Promise<MigrationReport> {
  await db.transaction(async (tx) => {
    await tx.query("SET LOCAL ROLE nuno_owner");
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      name text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    await tx.query("GRANT SELECT ON schema_migrations TO nuno_api");
  });
  const from = await schemaVersion(db);
  const files = (await readdir(dir)).filter((name) => FILE.test(name)).sort();
  const applied = await db.query<{ version: number; name: string }>(
    "SELECT version, name FROM schema_migrations",
  );
  const renamed = renamedMigration(applied, files);
  if (renamed) {
    throw new Error(
      `판 ${renamed.version} 은 DB 에 「${renamed.applied}」 로 적용돼 있는데 파일은 「${renamed.file}」 다. ` +
        "같은 번호를 쓴 다른 판이 먼저 들어갔다. 파일 번호를 다음 번호로 올린다.",
    );
  }
  let to = from;
  for (const name of files) {
    const [, number, label] = FILE.exec(name) ?? [];
    const version = Number(number);
    if (version <= from) continue;
    if (version !== to + 1) throw new Error(`판 번호가 이어지지 않는다: ${to} 다음이 ${version}`);
    const sql = await readFile(join(dir, name), "utf8");
    await db.transaction(async (tx) => {
      await tx.query("SET LOCAL ROLE nuno_owner");
      await tx.query(sql);
      await tx.query("INSERT INTO schema_migrations (version, name) VALUES ($1, $2)", [
        version,
        label,
      ]);
    });
    to = version;
  }
  return { from, to };
}

/**
 * DB 에 적용한 판과 파일 이름이 다른 첫 판. 두 브랜치가 같은 번호를 쓰면 먼저 적용된 쪽 때문에
 * 다른 쪽 판이 소리 없이 건너뛰어지므로, 그 자리에서 멈추게 하려고 찾는다.
 */
export function renamedMigration(
  applied: readonly { version: number; name: string }[],
  files: readonly string[],
): { version: number; applied: string; file: string } | null {
  const names = new Map(applied.map((row) => [row.version, row.name]));
  for (const file of files) {
    const [, number, label] = FILE.exec(file) ?? [];
    if (number === undefined || label === undefined) continue;
    const name = names.get(Number(number));
    if (name !== undefined && name !== label)
      return { version: Number(number), applied: name, file: label };
  }
  return null;
}

/** 적용한 마지막 판 번호. 판 표가 없으면 0. */
export async function schemaVersion(db: SqlClient): Promise<number> {
  const [row] = await db.query<{ version: number | null }>(
    "SELECT max(version) AS version FROM schema_migrations",
  );
  return row?.version ?? 0;
}
