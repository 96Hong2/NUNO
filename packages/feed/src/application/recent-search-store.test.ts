import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createExploreRecentSearchTable, listRecentSearches, recordRecentSearch } from "./recent-search-store";

let db: NodeSqliteDatabase;
beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createExploreRecentSearchTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

const at = (minute: number) => `2047-03-01T00:${String(minute).padStart(2, "0")}:00.000Z`;

describe("최근 검색 표", () => {
  it("최근에 찾은 말이 앞이고, 같은 말은 한 줄이며, 5개를 넘는 줄은 지운다", async () => {
    for (const [index, word] of ["a", "b", "c", "d", "e"].entries()) await recordRecentSearch(db, word, at(index));
    expect(await listRecentSearches(db)).toEqual(["e", "d", "c", "b", "a"]);
    expect(await recordRecentSearch(db, "b", at(10))).toEqual(["b", "e", "d", "c", "a"]);
    expect(await listRecentSearches(db)).toEqual(["b", "e", "d", "c", "a"]);
    await recordRecentSearch(db, "f", at(11));
    expect(await listRecentSearches(db)).toEqual(["f", "b", "e", "d", "c"]);
    const rows = await db.all<{ n: number }>("SELECT count(*) AS n FROM explore_recent_searches");
    expect(rows[0]?.n).toBe(5);
    await recordRecentSearch(db, "   ", at(12));
    expect(await listRecentSearches(db)).toEqual(["f", "b", "e", "d", "c"]);
  });
});
