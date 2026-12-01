import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createShareNoticeTable,
  hasSeenShareNotice,
  markShareNoticeSeen,
} from "./share-notice-store";

let db: NodeSqliteDatabase;
beforeEach(() => {
  db = openNodeSqliteDatabase();
});
afterEach(() => db.close());

describe("공유 전 안내를 본 시각 표", () => {
  it("빈 기기는 본 적이 없고, 두 번 적어도 한 줄이며 처음 본 시각이 남는다", async () => {
    await runMigrations(db, [{ version: 1, ...createShareNoticeTable }], {
      versionTable: "schema_migrations",
    });
    expect(await hasSeenShareNotice(db)).toBe(false);

    await markShareNoticeSeen(db, "2031-03-01T00:00:00.000Z");
    await markShareNoticeSeen(db, "2031-03-02T00:00:00.000Z");
    expect(await hasSeenShareNotice(db)).toBe(true);
    expect(await db.all("SELECT id, seen_at FROM share_notice")).toEqual([
      { id: 1, seen_at: "2031-03-01T00:00:00.000Z" },
    ]);
  });
});
