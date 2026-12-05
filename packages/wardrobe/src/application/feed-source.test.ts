import { fixedClock } from "@nuno/clock/testing";
import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wantedSellerLabel } from "../domain/closet";
import {
  addGarmentAccessorySpot,
  addGarmentFeedSource,
  addGarmentSampleKey,
  createGarmentTables,
  insertGarment,
  listGarmentFeedSources,
  type NewGarment,
} from "./garment-store";

const BEFORE_FEED = [
  { version: 1, ...createGarmentTables },
  { version: 2, ...addGarmentSampleKey },
  { version: 3, ...addGarmentAccessorySpot },
];

let db: NodeSqliteDatabase;
beforeEach(() => {
  db = openNodeSqliteDatabase();
});
afterEach(() => db.close());

const NOW = fixedClock(new Date("2026-12-06T01:00:00.000Z")).now().toISOString();
const kept = (id: string, feedSource?: NewGarment["feedSource"]): NewGarment => ({
  id,
  closet: "wanted",
  category: "outer",
  color: "white",
  name: "아이보리 케이프 벨티드 코트",
  brand: null,
  seasons: [],
  priceKrw: null,
  linkUrl: null,
  sizeLabel: null,
  measurements: {},
  placement: null,
  accessorySpot: null,
  cutoutSource: "fixture",
  maskEdited: false,
  originalPath: `garments/${id}/original.png`,
  cutoutPath: `garments/${id}/cutout.png`,
  thumbPath: `garments/${id}/thumb.png`,
  method: "sample",
  hadPerson: false,
  sampleKey: "w18",
  feedSource,
});

describe("「담은 옷」 피드 출처", () => {
  it("판 20 뒤 게시물에서 담은 옷은 글쓴이 ID 와 닉네임을 돌려주고, 출처 없이 담은 옷은 결과에 없다", async () => {
    await runMigrations(db, [...BEFORE_FEED, { version: 4, ...addGarmentFeedSource }], {
      versionTable: "schema_migrations",
    });
    await insertGarment(db, kept("g1", { userId: "user-b", nickname: "리아" }), NOW);
    await insertGarment(db, kept("g2"), NOW);
    const sources = await listGarmentFeedSources(db, ["g1", "g2"]);
    expect([...sources.entries()]).toEqual([["g1", { userId: "user-b", nickname: "리아" }]]);
    expect((await listGarmentFeedSources(db, [])).size).toBe(0);
  });

  it("판 20 전에 넣은 옷은 판을 올린 뒤에도 출처가 없다", async () => {
    await runMigrations(db, BEFORE_FEED, { versionTable: "schema_migrations" });
    await insertGarment(db, kept("old"), NOW);
    await runMigrations(db, [...BEFORE_FEED, { version: 4, ...addGarmentFeedSource }], {
      versionTable: "schema_migrations",
    });
    expect((await listGarmentFeedSources(db, ["old"])).size).toBe(0);
  });
});

describe("wantedSellerLabel", () => {
  it("피드 출처가 있으면 브랜드와 링크보다 먼저 「<닉네임> 피드에서」 다", () => {
    expect(
      wantedSellerLabel({
        brand: "노이어",
        linkUrl: "https://shop.example.com/a",
        feedNickname: "리아",
      }),
    ).toBe("리아 피드에서");
  });

  it("피드 출처가 없으면 브랜드, 그다음 링크 주소이고 모두 없으면 null 이다", () => {
    expect(wantedSellerLabel({ brand: "노이어", linkUrl: null, feedNickname: null })).toBe(
      "노이어",
    );
    expect(
      wantedSellerLabel({
        brand: null,
        linkUrl: "https://monowhale.kr/goods/1",
        feedNickname: null,
      }),
    ).toBe("monowhale.kr");
    expect(wantedSellerLabel({ brand: null, linkUrl: null, feedNickname: null })).toBeNull();
  });
});
