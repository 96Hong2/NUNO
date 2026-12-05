import { runMigrations } from "@nuno/device-db";
import { openNodeSqliteDatabase, type NodeSqliteDatabase } from "@nuno/device-db/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addCartItem,
  createMarketCartTable,
  listCartItems,
  removeCartItems,
} from "./market-cart-store";

let db: NodeSqliteDatabase;
beforeEach(async () => {
  db = openNodeSqliteDatabase();
  await runMigrations(db, [{ version: 1, ...createMarketCartTable }], {
    versionTable: "schema_migrations",
  });
});
afterEach(() => db.close());

describe("트윈 마켓 장바구니 표", () => {
  it("담은 순서대로 읽고, 같은 상품을 다시 담아도 한 줄이며, 고른 줄만 지운다", async () => {
    await addCartItem(db, "hair:wave-bang", "2041-03-01T00:00:00.000Z");
    await addCartItem(db, "makeup:pink-blush", "2041-03-01T00:01:00.000Z");
    await addCartItem(db, "hair:wave-bang", "2041-03-01T00:02:00.000Z");
    await addCartItem(db, "hair:layered", "2041-03-01T00:03:00.000Z");
    expect(await listCartItems(db)).toEqual([
      "hair:wave-bang",
      "makeup:pink-blush",
      "hair:layered",
    ]);

    await removeCartItems(db, ["hair:wave-bang", "hair:layered"]);
    expect(await listCartItems(db)).toEqual(["makeup:pink-blush"]);
  });
});
