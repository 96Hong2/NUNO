import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearHomeLook,
  createHomeLookTable,
  readHomeLook,
  saveHomeLook,
  setHomeLookCutout,
} from "./home-look-store";

let db: NodeSqliteDatabase;
beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createHomeLookTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

const AT = "2026-12-05T01:00:00.000Z";

describe("홈 화면 룩 표", () => {
  it("고르기 전에는 없고, 고르면 그 룩과 대표 트윈이 남는다", async () => {
    expect(await readHomeLook(db)).toBeNull();
    await saveHomeLook(db, { lookKey: "r:R1", repTwin: "harin" }, AT);
    expect(await readHomeLook(db)).toEqual({ lookKey: "r:R1", repTwin: "harin", cutoutPath: null });
  });

  it("다시 고르면 한 줄을 덮고 오린 그림 경로를 비운다", async () => {
    await saveHomeLook(db, { lookKey: "r:R1", repTwin: "harin" }, AT);
    expect(await setHomeLookCutout(db, "r:R1", "home-look/R1/cutout.png")).toBe(true);
    expect((await readHomeLook(db))?.cutoutPath).toBe("home-look/R1/cutout.png");
    await saveHomeLook(db, { lookKey: "device:L1", repTwin: "serin" }, AT);
    expect(await readHomeLook(db)).toEqual({
      lookKey: "device:L1",
      repTwin: "serin",
      cutoutPath: null,
    });
    expect(await db.all("SELECT id FROM home_look")).toHaveLength(1);
  });

  it("그사이 다른 룩으로 바꿨으면 오린 그림 경로를 적지 않는다", async () => {
    await saveHomeLook(db, { lookKey: "r:R2", repTwin: "harin" }, AT);
    expect(await setHomeLookCutout(db, "r:R1", "home-look/R1/cutout.png")).toBe(false);
    expect((await readHomeLook(db))?.cutoutPath).toBeNull();
  });

  it("지우면 없다", async () => {
    await saveHomeLook(db, { lookKey: "r:R1", repTwin: "harin" }, AT);
    await clearHomeLook(db);
    expect(await readHomeLook(db)).toBeNull();
  });
});
