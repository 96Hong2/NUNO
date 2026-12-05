import { fixedClock } from "@nuno/clock/testing";
import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addGarmentAccessorySpot,
  createGarmentTables,
  insertGarment,
  readGarment,
  type NewGarment,
} from "./garment-store";

// 기대값: 판 16 전에 넣은 옷은 착용 위치가 비고, 그 뒤 고른 위치는 그대로 다시 읽힌다.
// 액세서리가 아닌 옷은 고른 값이 넘어와도 늘 비어 있다.
let db: NodeSqliteDatabase;
const NOW = fixedClock(new Date("2026-12-05T01:00:00.000Z")).now().toISOString();
const versionTable = "schema_migrations";
const before = [{ version: 1, ...createGarmentTables }];
const after = [...before, { version: 2, ...addGarmentAccessorySpot }];

beforeEach(() => {
  db = openNodeSqliteDatabase();
});
afterEach(() => db.close());

const garment = (
  id: string,
  category: NewGarment["category"],
  accessorySpot: NewGarment["accessorySpot"],
): NewGarment => ({
  id,
  closet: "mine",
  category,
  color: "black",
  name: id,
  brand: null,
  seasons: [],
  priceKrw: null,
  linkUrl: null,
  sizeLabel: null,
  measurements: {},
  placement: null,
  accessorySpot,
  cutoutSource: "fixture",
  maskEdited: false,
  originalPath: `garments/${id}/original.jpg`,
  cutoutPath: `garments/${id}/cutout.png`,
  thumbPath: `garments/${id}/thumb.png`,
  method: "album",
  hadPerson: false,
});

/** 판 16 전 앱이 넣던 꼴의 옷 행(착용 위치 칸 없음) */
async function insertOld(id: string, category: string): Promise<void> {
  await db.run(
    `INSERT INTO garments (id, closet, category, color, name, cutout_source, original_path, cutout_path, thumb_path, created_at, updated_at)
     VALUES (?, 'mine', ?, 'black', ?, 'fixture', 'o', 'c', 't', ?, ?)`,
    [id, category, id, NOW, NOW],
  );
}

describe("액세서리 착용 위치 칸", () => {
  it("판 16 전에 넣은 액세서리와 상의는 옮긴 뒤 착용 위치가 비어 있다", async () => {
    await runMigrations(db, before, { versionTable });
    await insertOld("old-acc", "acc");
    await insertOld("old-top", "top");
    await runMigrations(db, after, { versionTable });
    expect((await readGarment(db, "old-acc"))?.accessorySpot).toBeNull();
    expect((await readGarment(db, "old-top"))?.accessorySpot).toBeNull();
  });

  it("「목」 으로 넣은 액세서리는 다시 읽어도 목이고, 상의에는 착용 위치가 남지 않는다", async () => {
    await runMigrations(db, after, { versionTable });
    await insertGarment(db, garment("scarf", "acc", "neck"), NOW);
    await insertGarment(db, garment("knit", "top", "neck"), NOW);
    expect((await readGarment(db, "scarf"))?.accessorySpot).toBe("neck");
    expect((await readGarment(db, "knit"))?.accessorySpot).toBeNull();
  });
});
