import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TWIN_PARAMS, type TwinParams } from "../domain";
import {
  createTwinParamsTable,
  currentTwinParams,
  readTwinParams,
  saveTwinParams,
} from "./twin-params-store";

let db: NodeSqliteDatabase;

const NOW = "2031-03-01T00:00:00.000Z";

beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createTwinParamsTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

const curvy: TwinParams = { ...DEFAULT_TWIN_PARAMS, bodyPreset: "curvy", shoulderWidth: 3, stretchX: 104 };

describe("막대 값 표", () => {
  it("저장한 적이 없으면 판이 없고 프리셋 처음 값을 그린다", async () => {
    expect(await readTwinParams(db, "harin")).toBeNull();
    expect(await currentTwinParams(db, "harin")).toEqual(DEFAULT_TWIN_PARAMS);
  });

  it("저장할 때마다 새 판을 더하고 앞 판을 덮어쓰지 않는다", async () => {
    expect(await saveTwinParams(db, "harin", curvy, NOW)).toBe(1);
    expect(await saveTwinParams(db, "harin", { ...curvy, stretchX: 110 }, NOW)).toBe(2);
    expect(await readTwinParams(db, "harin")).toEqual({
      version: 2,
      params: { ...curvy, stretchX: 110 },
    });
    expect(await db.all("SELECT version FROM twin_params ORDER BY version")).toEqual([
      { version: 1 },
      { version: 2 },
    ]);
  });

  it("다른 프리셋에 저장해도 앞 프리셋의 값이 남는다", async () => {
    await saveTwinParams(db, "harin", curvy, NOW);
    expect(await saveTwinParams(db, "moa", { ...DEFAULT_TWIN_PARAMS, faceWidth: -2 }, NOW)).toBe(1);
    expect(await currentTwinParams(db, "harin")).toEqual(curvy);
    expect((await currentTwinParams(db, "moa")).faceWidth).toBe(-2);
  });

  it("범위 밖 값은 끝값으로 잘라 적는다", async () => {
    await saveTwinParams(db, "harin", { ...curvy, stretchX: 140, stretchY: 50 }, NOW);
    const saved = await currentTwinParams(db, "harin");
    expect(saved.stretchX).toBe(115);
    expect(saved.stretchY).toBe(90);
  });

  it("같은 프리셋의 같은 판은 두 줄이 될 수 없다", async () => {
    await saveTwinParams(db, "harin", curvy, NOW);
    await expect(
      db.run(
        "INSERT INTO twin_params (preset_key, version, params, created_at) VALUES ('harin', 1, '{}', ?)",
        [NOW],
      ),
    ).rejects.toThrow();
  });

  it("키 칸이 생기기 전에 적은 판은 키 162cm 로 읽고, 키를 바꿔 저장하면 다음 판에 적는다", async () => {
    const oldParams = { faceWidth: 1, eyeSize: 0, bodyPreset: "curvy", shoulderWidth: 3, stretchX: 104, stretchY: 100 };
    await db.run(
      "INSERT INTO twin_params (preset_key, version, params, created_at) VALUES ('harin', 1, ?, ?)",
      [JSON.stringify(oldParams), NOW],
    );
    const read = await currentTwinParams(db, "harin");
    expect(read).toEqual({ ...oldParams, heightCm: 162 });
    expect(await saveTwinParams(db, "harin", { ...read, heightCm: 175 }, NOW)).toBe(2);
    expect(await readTwinParams(db, "harin")).toEqual({
      version: 2,
      params: { ...oldParams, heightCm: 175 },
    });
  });

  it("params 칸이 깨졌으면 처음 값으로 읽는다", async () => {
    await db.run(
      "INSERT INTO twin_params (preset_key, version, params, created_at) VALUES ('serin', 1, 'not json', ?)",
      [NOW],
    );
    expect(await currentTwinParams(db, "serin")).toEqual(DEFAULT_TWIN_PARAMS);
  });
});
