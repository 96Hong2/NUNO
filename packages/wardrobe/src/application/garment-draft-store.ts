import type { Migration, SqlExecutor } from "@nuno/device-db";
import {
  readDraftContent,
  type DraftContent,
  type DraftForm,
  type DraftPhoto,
  type GarmentDraftStep,
  type GarmentEdits,
  type GarmentMethod,
} from "../domain";

/**
 * 손보던 옷 표를 만드는 옮기기 단계. 판 번호는 앱 composition 의 판 순서가 붙인다.
 * 경로는 앱 문서 폴더 기준 상대 경로다. 앱을 업데이트하면 폴더 주소가 바뀌어 절대 주소를 두지 않는다.
 */
export const createGarmentDraftTable: Omit<Migration, "version"> = {
  name: "create-garment-drafts",
  async up(tx) {
    await tx.exec(`CREATE TABLE garment_drafts (
      id TEXT PRIMARY KEY,
      method TEXT NOT NULL,
      step TEXT NOT NULL,
      original_path TEXT NOT NULL,
      cutout_path TEXT NOT NULL,
      photo TEXT NOT NULL,
      edits TEXT NOT NULL,
      form TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
  },
};

/** 손보던 옷 한 벌. id 는 담을 때 옷 ID 가 된다 */
export interface GarmentDraftRow extends DraftContent {
  id: string;
  method: GarmentMethod;
  originalPath: string;
  cutoutPath: string;
  createdAt: string;
  updatedAt: string;
}

const METHODS: readonly GarmentMethod[] = ["camera", "album", "sample"];

interface DraftTableRow {
  id: string;
  method: string;
  step: string;
  original_path: string;
  cutout_path: string;
  photo: string;
  edits: string;
  form: string | null;
  created_at: string;
  updated_at: string;
}

/** 초안 행을 넣거나 고친다. 처음 넣을 때만 created_at 을 적는다 */
export async function saveGarmentDraft(
  db: SqlExecutor,
  draft: {
    id: string;
    method: GarmentMethod;
    step: GarmentDraftStep;
    originalPath: string;
    cutoutPath: string;
    photo: DraftPhoto;
    edits: GarmentEdits;
    form: DraftForm | null;
  },
  now: string,
): Promise<void> {
  const photo: DraftPhoto = {
    cutoutSource: draft.photo.cutoutSource,
    face: draft.photo.face,
    hadPerson: draft.photo.hadPerson,
    width: draft.photo.width,
    height: draft.photo.height,
    originalChosen: draft.photo.originalChosen,
  };
  await db.run(
    `INSERT INTO garment_drafts (id, method, step, original_path, cutout_path, photo, edits, form, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET step = excluded.step, original_path = excluded.original_path,
       cutout_path = excluded.cutout_path, photo = excluded.photo, edits = excluded.edits,
       form = excluded.form, updated_at = excluded.updated_at`,
    [
      draft.id,
      draft.method,
      draft.step,
      draft.originalPath,
      draft.cutoutPath,
      JSON.stringify(photo),
      JSON.stringify(draft.edits),
      draft.form ? JSON.stringify(draft.form) : null,
      now,
      now,
    ],
  );
}

/** 읽을 수 있는 초안. 마지막에 고친 초안이 앞이다. 사진 값이나 넣은 길을 읽지 못한 행은 빼고 낸다 */
export async function listGarmentDrafts(db: SqlExecutor): Promise<GarmentDraftRow[]> {
  const rows = await db.all<DraftTableRow>(
    "SELECT * FROM garment_drafts ORDER BY updated_at DESC, rowid DESC",
  );
  return rows.flatMap((row): GarmentDraftRow[] => {
    const method = METHODS.find((item) => item === row.method);
    const content = readDraftContent(row);
    if (!method || !content) return [];
    return [
      {
        ...content,
        id: row.id,
        method,
        originalPath: row.original_path,
        cutoutPath: row.cutout_path,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    ];
  });
}

/** 읽을 수 없는 행까지 모든 초안 ID */
export async function listGarmentDraftIds(db: SqlExecutor): Promise<string[]> {
  const rows = await db.all<{ id: string }>("SELECT id FROM garment_drafts");
  return rows.map((row) => row.id);
}

export async function deleteGarmentDraft(db: SqlExecutor, id: string): Promise<void> {
  await db.run("DELETE FROM garment_drafts WHERE id = ?", [id]);
}
