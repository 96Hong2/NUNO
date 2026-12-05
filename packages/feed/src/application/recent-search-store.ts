import type { Migration, SqlExecutor } from "@nuno/device-db";
import { pushRecentSearch, RECENT_SEARCH_MAX } from "../domain";

/**
 * 탐색 검색 「최근 검색」 표. 찾은 말은 이 휴대폰에만 두고 서버에 보내지 않는다.
 * 같은 말은 한 줄이고, 다시 찾으면 시각만 바뀌어 맨 앞으로 온다.
 */
export const createExploreRecentSearchTable: Omit<Migration, "version"> = {
  name: "create-explore-recent-searches",
  async up(tx) {
    await tx.exec(`CREATE TABLE explore_recent_searches (
      query TEXT PRIMARY KEY,
      searched_at TEXT NOT NULL
    )`);
  },
};

/** 최근 검색. 최근에 찾은 말이 앞이다 */
export async function listRecentSearches(db: SqlExecutor): Promise<string[]> {
  const rows = await db.all<{ query: string }>(
    "SELECT query FROM explore_recent_searches ORDER BY searched_at DESC, query LIMIT ?",
    [RECENT_SEARCH_MAX],
  );
  return rows.map((row) => row.query);
}

/** 찾은 말을 맨 앞에 붙이고 5개를 넘는 줄은 지운다. 갱신한 목록을 돌려준다 */
export async function recordRecentSearch(db: SqlExecutor, query: string, now: string): Promise<string[]> {
  const next = pushRecentSearch(await listRecentSearches(db), query);
  const word = next[0];
  if (word === undefined || word !== query.trim().replace(/\s+/g, " ")) return next;
  await db.run(
    "INSERT INTO explore_recent_searches (query, searched_at) VALUES (?, ?) ON CONFLICT (query) DO UPDATE SET searched_at = excluded.searched_at",
    [word, now],
  );
  await db.run(
    "DELETE FROM explore_recent_searches WHERE query NOT IN (SELECT query FROM explore_recent_searches ORDER BY searched_at DESC, query LIMIT ?)",
    [RECENT_SEARCH_MAX],
  );
  return next;
}
