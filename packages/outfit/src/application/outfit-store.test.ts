import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OutfitPiece } from "../domain";
import {
  addOutfitItemAdjust,
  addOutfitItemWear,
  createOutfitTables,
  deleteSavedOutfit,
  listRecentOutfits,
  listSavedOutfits,
  readCurrentOutfit,
  removeGarmentFromOutfits,
  replaceRecentOutfits,
  saveOutfitToSlot,
  writeCurrentOutfit,
} from "./outfit-store";

let db: NodeSqliteDatabase;
beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(
    db,
    [
      { version: 1, ...createOutfitTables },
      { version: 2, ...addOutfitItemAdjust },
      { version: 3, ...addOutfitItemWear },
    ],
    {
      versionTable: "schema_migrations",
    },
  );
});
afterEach(() => db.close());

const NOW = "2026-11-25T02:00:00.000Z";
const coat: OutfitPiece = { ref: { kind: "garment", id: "g1" }, category: "outer", slot: "outer" };
const tights: OutfitPiece = {
  ref: { kind: "sample", key: "w49" },
  category: "acc",
  slot: "legwear",
};

describe("코디 표", () => {
  it("지금 입은 코디는 트윈마다 하나이고, 옷장 옷과 견본 옷을 순서대로 남긴다", async () => {
    expect(await readCurrentOutfit(db, "harin")).toBeNull();
    await writeCurrentOutfit(db, "harin", [coat, tights], "c1", NOW);
    await writeCurrentOutfit(db, "harin", [tights], "c2", NOW);
    expect(await readCurrentOutfit(db, "harin")).toEqual([tights]);
    expect(await db.all("SELECT id FROM outfits WHERE kind = 'current'")).toHaveLength(1);
  });

  it("내 코디 칸을 지우면 뒤 칸이 당겨지고, 옷장에서 지운 옷은 코디에서도 빠진다", async () => {
    for (const slot of [1, 2, 3]) {
      await saveOutfitToSlot(
        db,
        { id: `s${slot}`, slot, title: "11월 25일 코디", twinKey: "harin", outfit: [coat, tights] },
        NOW,
      );
    }
    await deleteSavedOutfit(db, "s1");
    expect((await listSavedOutfits(db)).map((s) => [s.id, s.slot])).toEqual([
      ["s2", 1],
      ["s3", 2],
    ]);
    await removeGarmentFromOutfits(db, "g1", NOW);
    expect((await listSavedOutfits(db))[0]?.outfit).toEqual([tights]);
  });

  it("지운 옷만 든 내 코디 칸은 사라지고, 최근 줄은 1벌 이하와 같은 조합 카드가 빠진다", async () => {
    const skirt: OutfitPiece = {
      ref: { kind: "sample", key: "w14" },
      category: "bottom",
      slot: "bottom",
    };
    await saveOutfitToSlot(
      db,
      { id: "s1", slot: 1, title: "a", twinKey: "harin", outfit: [coat] },
      NOW,
    );
    await saveOutfitToSlot(
      db,
      { id: "s2", slot: 2, title: "b", twinKey: "harin", outfit: [tights] },
      NOW,
    );
    await replaceRecentOutfits(
      db,
      [
        { id: "r1", twinKey: "harin", outfit: [coat, tights, skirt] },
        { id: "r2", twinKey: "harin", outfit: [tights, skirt] },
        { id: "r3", twinKey: "harin", outfit: [coat, tights] },
      ],
      NOW,
    );
    await removeGarmentFromOutfits(db, "g1", NOW);
    expect((await listSavedOutfits(db)).map((s) => [s.id, s.slot])).toEqual([["s2", 1]]);
    expect((await listRecentOutfits(db)).map((r) => r.id)).toEqual(["r1"]);
  });
});

// 기대값: plan_UX3 Y11 과 설계 결정(판 15 가 outfit_items 에 조정 칸 여섯을 더하고, 빈 값이면 처음 모습).
describe("옷 조정 값", () => {
  const moved: OutfitPiece = {
    ...coat,
    adjust: { offsetX: 0.04, offsetY: -0.02, scale: 1.25, rotation: -12, flipped: true },
    layer: 0,
  };
  const under: OutfitPiece = { ...tights, layer: 1 };

  it("지금 코디, 내 코디, 최근 줄 모두 조정 값과 겹침 순서를 그대로 다시 읽는다", async () => {
    await writeCurrentOutfit(db, "moa", [moved, under], "c1", NOW);
    expect(await readCurrentOutfit(db, "moa")).toEqual([moved, under]);
    await saveOutfitToSlot(
      db,
      { id: "s1", slot: 1, title: "첫 코디", twinKey: "moa", outfit: [moved, under] },
      NOW,
    );
    expect((await listSavedOutfits(db))[0]?.outfit).toEqual([moved, under]);
    await replaceRecentOutfits(db, [{ id: "r1", twinKey: "moa", outfit: [moved, under] }], NOW);
    expect((await listRecentOutfits(db))[0]?.outfit).toEqual([moved, under]);
  });

  it("처음 모습인 옷은 조정 칸을 비워 두고, 다시 읽으면 조정 값이 없다", async () => {
    await writeCurrentOutfit(
      db,
      "moa",
      [{ ...coat, adjust: { offsetX: 0, offsetY: 0, scale: 1, rotation: 0, flipped: false } }],
      "c1",
      NOW,
    );
    expect(
      await db.all(
        "SELECT offset_x, offset_y, scale, rotation, flipped, layer_order FROM outfit_items",
      ),
    ).toEqual([
      {
        offset_x: null,
        offset_y: null,
        scale: null,
        rotation: null,
        flipped: null,
        layer_order: null,
      },
    ]);
    expect(await readCurrentOutfit(db, "moa")).toEqual([coat]);
  });

  it("판 15 를 적용하기 전 DB 의 지금 코디, 내 코디, 최근 줄은 판 15 뒤에도 남고 처음 모습으로 읽힌다", async () => {
    const old = openNodeSqliteDatabase();
    try {
      // 판 15 앞(코디 표만 있는 판)까지 적용한 기기 DB
      await runMigrations(old, [{ version: 1, ...createOutfitTables }], {
        versionTable: "schema_migrations",
      });
      const rows: [string, string, number, string | null][] = [
        ["c0", "current", 0, null],
        ["s0", "saved", 1, "첫 코디"],
        ["r0", "recent", 0, null],
      ];
      for (const [id, kind, position, title] of rows) {
        await old.run(
          "INSERT INTO outfits (id, kind, twin_key, position, title, created_at, updated_at) VALUES (?, ?, 'yuna', ?, ?, ?, ?)",
          [id, kind, position, title, NOW, NOW],
        );
        await old.run(
          "INSERT INTO outfit_items (outfit_id, position, garment_id, sample_key, category, slot) VALUES (?, 0, 'g1', NULL, 'outer', 'outer'), (?, 1, NULL, 'w49', 'acc', 'legwear')",
          [id, id],
        );
      }
      // 앱을 새 판으로 올리면 판 15 와 판 23 이 이어서 돈다.
      await runMigrations(
        old,
        [
          { version: 1, ...createOutfitTables },
          { version: 2, ...addOutfitItemAdjust },
          { version: 3, ...addOutfitItemWear },
        ],
        { versionTable: "schema_migrations" },
      );
      expect(await readCurrentOutfit(old, "yuna")).toEqual([coat, tights]);
      expect((await listSavedOutfits(old))[0]?.outfit).toEqual([coat, tights]);
      expect((await listRecentOutfits(old))[0]?.outfit).toEqual([coat, tights]);
    } finally {
      old.close();
    }
  });

  it("판 15 앞에 쓴 옷 줄은 조정 칸이 빈 값이라 처음 모습으로 읽힌다", async () => {
    await db.run(
      "INSERT INTO outfits (id, kind, twin_key, position, created_at, updated_at) VALUES ('c0', 'current', 'yuna', 0, ?, ?)",
      [NOW, NOW],
    );
    await db.run(
      "INSERT INTO outfit_items (outfit_id, position, garment_id, sample_key, category, slot) VALUES ('c0', 0, 'g1', NULL, 'outer', 'outer')",
    );
    expect(await readCurrentOutfit(db, "yuna")).toEqual([coat]);
  });
});

// 기대값: plan_UX12 K7, K10(판 23 이 outfit_items 에 착용 방식 칸을 더하고, 자리에 맞지 않는 값과 처음 값은 읽을 때 비운다).
describe("착용 방식", () => {
  const bag: OutfitPiece = { ref: { kind: "sample", key: "w63" }, category: "bag", slot: "bag" };
  const glasses: OutfitPiece = {
    ref: { kind: "garment", id: "g9" },
    category: "acc",
    slot: "eyes",
  };

  it("지금 코디, 내 코디, 최근 줄 모두 가방과 아이웨어 착용 방식을 그대로 다시 읽는다", async () => {
    const outfit = [
      { ...bag, wear: "cross" as const },
      { ...glasses, wear: "on_head" as const },
    ];
    await writeCurrentOutfit(db, "harin", outfit, "c1", NOW);
    expect(await readCurrentOutfit(db, "harin")).toEqual(outfit);
    await saveOutfitToSlot(
      db,
      { id: "s1", slot: 1, title: "첫 코디", twinKey: "harin", outfit },
      NOW,
    );
    expect((await listSavedOutfits(db))[0]?.outfit).toEqual(outfit);
    await replaceRecentOutfits(db, [{ id: "r1", twinKey: "harin", outfit }], NOW);
    expect((await listRecentOutfits(db))[0]?.outfit).toEqual(outfit);
  });

  it("그 자리에 맞지 않는 값, 모르는 값, 아이웨어 처음 값 「눈에 쓰기」 는 읽을 때 비운다", async () => {
    await db.run(
      "INSERT INTO outfits (id, kind, twin_key, position, created_at, updated_at) VALUES ('c0', 'current', 'harin', 0, ?, ?)",
      [NOW, NOW],
    );
    await db.run(
      `INSERT INTO outfit_items (outfit_id, position, garment_id, sample_key, category, slot, wear) VALUES
        ('c0', 0, NULL, 'w63', 'bag', 'bag', 'on_head'),
        ('c0', 1, 'g9', NULL, 'acc', 'eyes', 'on_eyes'),
        ('c0', 2, 'g1', NULL, 'outer', 'outer', 'cross'),
        ('c0', 3, NULL, 'w49', 'acc', 'legwear', 'sideways')`,
    );
    expect(await readCurrentOutfit(db, "harin")).toEqual([bag, glasses, coat, tights]);
  });
});
