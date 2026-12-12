import type { Migration, SqlExecutor } from "@nuno/device-db";
import {
  clampTwinParams,
  DEFAULT_TWIN_PARAMS,
  type PresetTwinKey,
  type TwinParams,
} from "../domain";

/**
 * 막대 값 표를 만드는 옮기기 단계. 저장할 때마다 그 프리셋의 새 판을 한 줄 더하고 덮어쓰지 않는다.
 * 1차 출시는 사용자 트윈이 하나라 프리셋 키를 트윈 키로 쓴다.
 * 옮기기 단계의 판 번호(Migration.version)는 apps/mobile/src/composition/migrations.ts 의 순서가 붙인다.
 */
export const createTwinParamsTable: Omit<Migration, "version"> = {
  name: "create-twin-params",
  up: (tx) =>
    tx.exec(`CREATE TABLE twin_params (
      preset_key TEXT NOT NULL,
      version INTEGER NOT NULL,
      params TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (preset_key, version)
    )`),
};

/** 막대 범위가 -5~5 에서 -100~100 으로 바뀐 두 항목 */
const RESCALED_KEYS = ["faceWidth", "eyeSize"] as const;
const RESCALE = 20;

/**
 * 「얼굴 폭」, 「눈 크기」 막대가 -5~5 에서 -100~100 으로 바뀌어, 저장한 판마다 두 값에 20 을 곱한다.
 * 저장했던 막대 위치가 같은 자리로 읽힌다. 다른 키와 처음 값(0)은 건드리지 않는다.
 */
export const rescaleTwinFaceParams: Omit<Migration, "version"> = {
  name: "rescale-twin-face-params",
  up: async (tx) => {
    const rows = await tx.all<{ preset_key: string; version: number; params: string }>(
      "SELECT preset_key, version, params FROM twin_params",
    );
    for (const row of rows) {
      const parsed = parseJson(row.params);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const next: Record<string, unknown> = { ...parsed };
      let changed = false;
      for (const key of RESCALED_KEYS) {
        const value = next[key];
        if (typeof value === "number" && Number.isFinite(value) && value !== 0) {
          next[key] = value * RESCALE;
          changed = true;
        }
      }
      if (!changed) continue;
      await tx.run("UPDATE twin_params SET params = ? WHERE preset_key = ? AND version = ?", [
        JSON.stringify(next),
        row.preset_key,
        row.version,
      ]);
    }
  },
};

/**
 * 「어깨 폭」 막대가 -5~5 에서 -100~100 으로 바뀌어, 저장한 판마다 그 값에 20 을 곱한다.
 * 한 칸 3% 이던 어깨 이동이 한 칸 0.15% 가 되어 같은 어깨 자리로 그린다. 다른 키와 처음 값(0)은 건드리지 않는다.
 * 판 21(`rescaleTwinFaceParams`)은 머지된 단계라 손대지 않고 따로 둔다.
 */
export const rescaleTwinShoulderParams: Omit<Migration, "version"> = {
  name: "rescale-twin-shoulder-params",
  up: async (tx) => {
    const rows = await tx.all<{ preset_key: string; version: number; params: string }>(
      "SELECT preset_key, version, params FROM twin_params",
    );
    for (const row of rows) {
      const parsed = parseJson(row.params);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
      const next: Record<string, unknown> = { ...parsed };
      const value = next.shoulderWidth;
      if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
      next.shoulderWidth = value * RESCALE;
      await tx.run("UPDATE twin_params SET params = ? WHERE preset_key = ? AND version = ?", [
        JSON.stringify(next),
        row.preset_key,
        row.version,
      ]);
    }
  },
};

export interface SavedTwinParams {
  version: number;
  params: TwinParams;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 그 프리셋의 마지막 판. 저장한 적이 없으면 null. 읽은 값은 막대 범위 안으로 자른다. */
export async function readTwinParams(
  db: SqlExecutor,
  key: PresetTwinKey,
): Promise<SavedTwinParams | null> {
  const row = await db.get<{ version: number; params: string }>(
    "SELECT version, params FROM twin_params WHERE preset_key = ? ORDER BY version DESC LIMIT 1",
    [key],
  );
  if (!row) return null;
  return { version: row.version, params: clampTwinParams(parseJson(row.params)) };
}

/** 화면에 그릴 막대 값. 저장한 판이 없으면 프리셋 처음 값이다. */
export async function currentTwinParams(db: SqlExecutor, key: PresetTwinKey): Promise<TwinParams> {
  return (await readTwinParams(db, key))?.params ?? { ...DEFAULT_TWIN_PARAMS };
}

/**
 * 막대 값을 그 프리셋의 새 판으로 적고 판 번호를 돌려준다. 값은 범위 안으로 잘라 적는다.
 * 판 번호는 한 문장 안에서 정해 두 번 눌러도 같은 판이 둘 생기지 않는다.
 */
export async function saveTwinParams(
  db: SqlExecutor,
  key: PresetTwinKey,
  params: TwinParams,
  now: string,
): Promise<number> {
  const clamped = clampTwinParams(params);
  await db.run(
    `INSERT INTO twin_params (preset_key, version, params, created_at)
     SELECT ?, COALESCE(MAX(version), 0) + 1, ?, ? FROM twin_params WHERE preset_key = ?`,
    [key, JSON.stringify(clamped), now, key],
  );
  const saved = await readTwinParams(db, key);
  if (!saved) throw new Error(`막대 값을 적지 못했다: ${key}`);
  return saved.version;
}
