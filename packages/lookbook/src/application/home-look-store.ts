import type { Migration, SqlExecutor } from "@nuno/device-db";
import type { SavedHomeLook } from "../domain";

/**
 * 홈 화면 룩 표를 만드는 옮기기 단계. 한 줄만 둔다(id = 1).
 * 홈 무대가 이 기기의 대표 트윈을 그리고 오린 그림도 기기 파일이라 서버 계정 값으로 두지 않는다.
 */
export const createHomeLookTable: Omit<Migration, "version"> = {
  name: "create-home-look",
  async up(tx) {
    await tx.exec(`CREATE TABLE home_look (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      look_key TEXT NOT NULL,
      rep_twin TEXT NOT NULL,
      cutout_path TEXT,
      set_at TEXT NOT NULL
    )`);
  },
};

interface HomeLookRow {
  look_key: string;
  rep_twin: string;
  cutout_path: string | null;
}

export async function readHomeLook(db: SqlExecutor): Promise<SavedHomeLook | null> {
  const [row] = await db.all<HomeLookRow>(
    "SELECT look_key, rep_twin, cutout_path FROM home_look WHERE id = 1",
  );
  return row ? { lookKey: row.look_key, repTwin: row.rep_twin, cutoutPath: row.cutout_path } : null;
}

/** 홈 화면 룩을 고른다. 앞에 고른 룩과 그 오린 그림 경로를 덮는다 */
export async function saveHomeLook(
  db: SqlExecutor,
  choice: { lookKey: string; repTwin: string },
  setAt: string,
): Promise<void> {
  await db.run(
    `INSERT INTO home_look (id, look_key, rep_twin, cutout_path, set_at) VALUES (1, ?, ?, NULL, ?)
     ON CONFLICT (id) DO UPDATE SET look_key = excluded.look_key, rep_twin = excluded.rep_twin,
       cutout_path = NULL, set_at = excluded.set_at`,
    [choice.lookKey, choice.repTwin, setAt],
  );
}

export async function clearHomeLook(db: SqlExecutor): Promise<void> {
  await db.run("DELETE FROM home_look", []);
}

/**
 * 오린 그림 경로를 적는다. 그사이 다른 룩으로 바꿨으면 적지 않고 false 다.
 * 부르는 쪽은 false 면 방금 쓴 그림을 지운다.
 */
export async function setHomeLookCutout(
  db: SqlExecutor,
  lookKey: string,
  cutoutPath: string,
): Promise<boolean> {
  const result = await db.run("UPDATE home_look SET cutout_path = ? WHERE id = 1 AND look_key = ?", [
    cutoutPath,
    lookKey,
  ]);
  return result.changes > 0;
}
