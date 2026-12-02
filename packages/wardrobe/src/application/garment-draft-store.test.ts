import { fixedClock } from "@nuno/clock/testing";
import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NO_EDITS } from "../domain";
import {
  createGarmentDraftTable,
  deleteGarmentDraft,
  listGarmentDraftIds,
  listGarmentDrafts,
  saveGarmentDraft,
} from "./garment-draft-store";

let db: NodeSqliteDatabase;

beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createGarmentDraftTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

const clock = fixedClock(new Date("2026-12-02T01:00:00.000Z"));
const FIRST = clock.now().toISOString();
const LATER = new Date(clock.now().getTime() + 60_000).toISOString();

const draft = {
  id: "d-1",
  method: "album" as const,
  step: "cutout" as const,
  originalPath: "garment-drafts/d-1/original.png",
  cutoutPath: "garment-drafts/d-1/cutout.png",
  photo: {
    cutoutSource: "vision" as const,
    face: null,
    hadPerson: false,
    width: 768,
    height: 1024,
    originalChosen: false,
  },
  edits: NO_EDITS,
  form: null,
};

describe("손보던 옷 표", () => {
  it("같은 초안을 다시 쓰면 행 하나를 고치고 처음 시각은 남긴다", async () => {
    await saveGarmentDraft(db, draft, FIRST);
    const edits = { ...NO_EDITS, rotation: 90 as const };
    await saveGarmentDraft(db, { ...draft, step: "info", edits }, LATER);
    const rows = await listGarmentDrafts(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "d-1",
      step: "info",
      edits,
      originalPath: "garment-drafts/d-1/original.png",
      createdAt: FIRST,
      updatedAt: LATER,
    });
  });

  it("사진 값을 읽지 못한 행은 목록에서 빠지지만 ID 목록에는 남는다", async () => {
    await saveGarmentDraft(db, draft, FIRST);
    await db.run(
      "INSERT INTO garment_drafts (id, method, step, original_path, cutout_path, photo, edits, form, created_at, updated_at) VALUES ('d-2', 'album', 'cutout', 'a', 'b', '{', '{}', NULL, ?, ?)",
      [FIRST, FIRST],
    );
    expect((await listGarmentDrafts(db)).map((row) => row.id)).toEqual(["d-1"]);
    expect((await listGarmentDraftIds(db)).sort()).toEqual(["d-1", "d-2"]);
  });

  it("원본 손보기를 고른 값을 사진 값과 함께 남긴다", async () => {
    await saveGarmentDraft(
      db,
      { ...draft, photo: { ...draft.photo, cutoutSource: "none", originalChosen: true } },
      FIRST,
    );
    const [row] = await listGarmentDrafts(db);
    expect(row?.photo).toMatchObject({ cutoutSource: "none", originalChosen: true });
  });

  it("지우면 행이 없다", async () => {
    await saveGarmentDraft(db, draft, FIRST);
    await deleteGarmentDraft(db, "d-1");
    expect(await listGarmentDraftIds(db)).toEqual([]);
  });
});
