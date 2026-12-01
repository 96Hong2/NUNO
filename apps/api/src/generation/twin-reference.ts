import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "./ports.ts";
import { sha256Hex, type UploadFormat } from "./upload-check.ts";

/** 꾸민 트윈 정면 사진 한 장의 크기 상한. 폭 900 JPEG(품질 90)가 넉넉히 들어간다. */
export const TWIN_REFERENCE_MAX_BYTES = 2 * 1024 * 1024;

/** 한 사용자가 한국 날짜 하루에 새로 받는 트윈 사진 판 수. 같은 꾸민 값을 다시 올리는 것은 세지 않는다. */
export const TWIN_REFERENCES_PER_DAY = 20;

/** 프리셋 기본 사진의 판 번호. 사용자 판은 2 부터다. */
export const PRESET_TWIN_VERSION = 1;

/** 판 0022 의 `preset_key` CHECK 와 같은 여섯. 앱의 `PRESET_TWIN_KEYS` 와 같은 순서다. */
export const TWIN_PRESETS = ["yuna", "harin", "serin", "moa", "lulu", "noel"] as const;
export type TwinPreset = (typeof TWIN_PRESETS)[number];

export const isTwinPreset = (value: string): value is TwinPreset =>
  (TWIN_PRESETS as readonly string[]).includes(value);

/** 꾸민 값의 해시(앱이 만든 sha256 16진수 64자리). */
export const PARAMS_HASH = /^[0-9a-f]{64}$/;

/** 프리셋 기본 사진 키. 운영자가 `seed-preset-twins` 명령으로 넣는다. */
export const presetTwinKey = (preset: TwinPreset) => `preset/${preset}/${PRESET_TWIN_VERSION}.jpg`;

/** 사용자가 꾸민 정면 사진 키. `u/` 아래라 계정 삭제의 접두어 삭제가 함께 지운다. */
export const twinReferenceKey = (
  userId: string,
  preset: TwinPreset,
  sha256: string,
  format: UploadFormat,
) => `u/${userId}/twin/${preset}/${sha256}.${format.extension}`;

/** 판 0022 `nuno_manifest_twin_version` 이 판 번호로 읽는 최댓값(아홉 자리). */
const MAX_TWIN_VERSION = 999_999_999;

export interface ManifestTwin {
  preset: TwinPreset;
  version: number;
}

/**
 * 입력 목록의 `twin {preset, version}` 을 읽는다. 접수와 worker 가 같은 규칙을 쓴다.
 * `twin` 칸이 아예 없으면 "absent", 프리셋이 모르는 키이거나 번호가 양의 정수가 아니면 null 이다.
 * 번호 칸이 없으면 기본 판 1 이다. 판 번호를 보내기 전의 앱과 `nuno_manifest_twin_version` 이 같은 규칙이다.
 */
export function manifestTwin(manifest: unknown): ManifestTwin | "absent" | null {
  if (typeof manifest !== "object" || manifest === null || !("twin" in manifest)) return "absent";
  const twin = manifest.twin;
  if (typeof twin !== "object" || twin === null || Array.isArray(twin)) return null;
  const { preset, version = PRESET_TWIN_VERSION } = twin as { preset?: unknown; version?: unknown };
  if (typeof preset !== "string" || !isTwinPreset(preset)) return null;
  if (typeof version !== "number" || !Number.isInteger(version)) return null;
  if (version < PRESET_TWIN_VERSION || version > MAX_TWIN_VERSION) return null;
  return { preset, version };
}

interface TwinReferenceRow {
  front_image_key: string;
  sha256: string | null;
}

/** 그 사용자가 쓸 수 있는 판의 행. 판 1 은 프리셋 기본 행, 2 이상은 그 사용자의 행만 준다. 없으면 undefined. */
export async function twinReferenceRow(
  db: SqlClient,
  userId: string,
  twin: ManifestTwin,
): Promise<TwinReferenceRow | undefined> {
  const [row] = await db.query<TwinReferenceRow>(
    "SELECT front_image_key, sha256 FROM nuno_twin_reference($1, $2, $3)",
    [userId, twin.preset, twin.version],
  );
  return row;
}

/**
 * worker 가 공급사에 넘길 트윈 사진을 읽는다. 키는 DB 함수가 준 것만 쓴다.
 * 행이 없거나 파일이 없으면 null 이다. 사용자 판은 해시가 올릴 때와 다르면 null 이다.
 * 프리셋 기본 행은 해시를 적지 않아(운영자가 파일을 넣는다) 파일이 있는지만 본다.
 */
export async function readTwinReference(
  db: SqlClient,
  store: ResultStore,
  userId: string,
  twin: ManifestTwin,
): Promise<Uint8Array | null> {
  const row = await twinReferenceRow(db, userId, twin);
  if (!row) return null;
  const bytes = await store.read(row.front_image_key);
  if (!bytes) return null;
  if (row.sha256 !== null && sha256Hex(bytes) !== row.sha256) return null;
  return bytes;
}
