import { afterEach, describe, expect, it } from "vitest";
import type { Migration } from "../domain";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "../testing";
import { ensureInstallMarker, resetDeviceDb } from "./reset-device-db";
import { runMigrations } from "./run-migrations";

// 시험 안에서만 쓰는 가짜 판. 1 은 첫 행을 넣는 표, 2 는 3 의 표를 가리키는 자식 표, 3 은 부모 표다.
// 자식이 부모보다 먼저 생겨, 나중에 만든 표부터 지우면 부모를 먼저 지우게 된다.
const createSettings: Migration = {
  version: 1,
  name: "create-settings",
  async up(tx) {
    await tx.exec("CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK (id = 1), theme TEXT)");
    await tx.run("INSERT INTO settings (id) VALUES (1)");
  },
};
const createItems: Migration = {
  version: 2,
  name: "create-items",
  up: (tx) =>
    tx.exec(
      "CREATE TABLE items (id TEXT PRIMARY KEY, shelf_id TEXT NOT NULL REFERENCES shelves (id))",
    ),
};
const createShelves: Migration = {
  version: 3,
  name: "create-shelves",
  async up(tx) {
    await tx.exec("CREATE TABLE shelves (id TEXT PRIMARY KEY)");
    await tx.exec(
      "CREATE VIEW shelf_counts AS SELECT shelf_id, COUNT(*) AS n FROM items GROUP BY 1",
    );
  },
};
const MIGRATIONS = [createSettings, createItems, createShelves];
const options = { versionTable: "probe_versions" };

let db: NodeSqliteDatabase;
afterEach(() => db.close());

async function filledDb(): Promise<NodeSqliteDatabase> {
  const opened = openNodeSqliteDatabase();
  await opened.exec("PRAGMA foreign_keys = ON");
  await runMigrations(opened, MIGRATIONS, options);
  await opened.run("UPDATE settings SET theme = 'dark' WHERE id = 1");
  await opened.run("INSERT INTO shelves (id) VALUES ('s1')");
  await opened.run("INSERT INTO items (id, shelf_id) VALUES ('i1', 's1'), ('i2', 's1')");
  // 판 사슬 밖에서 만든 표(개발용 표 등)도 지워져야 한다.
  await opened.exec("CREATE TABLE dev_probe (k TEXT PRIMARY KEY)");
  await opened.run("INSERT INTO dev_probe (k) VALUES ('a')");
  return opened;
}

const names = async (type: "table" | "view") =>
  (
    await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' ORDER BY name",
      [type],
    )
  ).map((row) => row.name);

describe("resetDeviceDb", () => {
  it("모든 표의 행을 없애고 판을 처음부터 다시 적용해 첫 행만 남긴다", async () => {
    db = await filledDb();

    const report = await resetDeviceDb(db, MIGRATIONS, options);

    expect(report).toEqual({ from: 0, to: 3, applied: [1, 2, 3] });
    expect(await db.all("SELECT id, theme FROM settings")).toEqual([{ id: 1, theme: null }]);
    expect(await db.all("SELECT id FROM shelves")).toEqual([]);
    expect(await db.all("SELECT id FROM items")).toEqual([]);
    expect(await db.all("SELECT version FROM probe_versions ORDER BY version")).toEqual([
      { version: 1 },
      { version: 2 },
      { version: 3 },
    ]);
  });

  it("판 사슬 밖의 표도 지우고, 판 사슬의 표와 보기만 다시 만든다", async () => {
    db = await filledDb();

    await resetDeviceDb(db, MIGRATIONS, options);

    expect(await names("table")).toEqual(["items", "probe_versions", "settings", "shelves"]);
    expect(await names("view")).toEqual(["shelf_counts"]);
  });

  it("외래 키 검사가 켜져 있고 자식 행이 부모를 가리켜도 지운다", async () => {
    db = await filledDb();
    // 미루지 않으면 부모 표를 먼저 지울 때 걸리는 상태인지 먼저 확인한다.
    await expect(db.run("DELETE FROM shelves")).rejects.toThrow(/FOREIGN KEY/);

    await resetDeviceDb(db, MIGRATIONS, options);

    expect(await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM items")).toEqual({ n: 0 });
  });

  it("다시 연 뒤에는 새 행을 넣고 읽을 수 있다", async () => {
    db = await filledDb();
    await resetDeviceDb(db, MIGRATIONS, options);

    await db.run("INSERT INTO shelves (id) VALUES ('s2')");
    await db.run("INSERT INTO items (id, shelf_id) VALUES ('i3', 's2')");

    expect(await db.all("SELECT shelf_id, n FROM shelf_counts")).toEqual([
      { shelf_id: "s2", n: 1 },
    ]);
  });
});

describe("resetDeviceDb 가 지운 내용", () => {
  it("비운 뒤 DB 파일에 빈 쪽이 남지 않고 secure_delete 는 원래 값으로 돌아간다", async () => {
    db = await filledDb();
    // 지우기 전에 빈 쪽이 생길 만큼 행을 넣고 지운다.
    for (let index = 0; index < 200; index += 1) {
      await db.run("INSERT INTO dev_probe (k) VALUES (?)", [`k${index}-${"x".repeat(200)}`]);
    }
    await db.run("DELETE FROM dev_probe WHERE k <> 'a'");
    const freeBefore = await db.get<{ freelist_count: number }>("PRAGMA freelist_count");
    expect(freeBefore?.freelist_count).toBeGreaterThan(0);

    await resetDeviceDb(db, MIGRATIONS, options);

    expect(await db.get("PRAGMA freelist_count")).toEqual({ freelist_count: 0 });
    expect(await db.get("PRAGMA secure_delete")).toEqual({ secure_delete: 0 });
  });
});

describe("ensureInstallMarker", () => {
  it("비어 있으면 후보를 적고, 다음부터는 처음 적은 값을 준다", async () => {
    db = openNodeSqliteDatabase();
    expect(await ensureInstallMarker(db, 4242)).toBe(4242);
    expect(await ensureInstallMarker(db, 7)).toBe(4242);
  });

  it("기기 DB 를 초기화해도 같은 설치의 표지는 그대로다", async () => {
    db = await filledDb();
    await ensureInstallMarker(db, 99);
    await resetDeviceDb(db, MIGRATIONS, options);
    expect(await ensureInstallMarker(db, 5)).toBe(99);
  });

  it("범위 밖 후보는 받지 않는다", async () => {
    db = openNodeSqliteDatabase();
    for (const candidate of [0, -1, 1.5, 0x80000000]) {
      await expect(ensureInstallMarker(db, candidate)).rejects.toThrow(RangeError);
    }
  });
});
