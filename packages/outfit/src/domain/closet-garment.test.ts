import { describe, expect, it } from "vitest";
import { closetGarmentOnStage, closetGarmentPiece, type ClosetGarment } from "./outfit";

// 기대값: 착용 위치 칸이 생기기 전에 넣은 액세서리(위치 없음)는 머리 자리로 두되 무대에 그리지 않는다.
// 착용 위치를 고른 액세서리는 그 자리에 그린다. 액세서리가 아닌 옷은 종류가 곧 자리이고 늘 그린다.
const garment = (
  category: ClosetGarment["category"],
  accessorySpot: ClosetGarment["accessorySpot"],
): ClosetGarment => ({ id: "g1", category, accessorySpot });

describe("옷장 옷의 무대 자리", () => {
  it("착용 위치가 없는 액세서리는 머리 자리이고 무대에 그리지 않는다", () => {
    const old = garment("acc", null);
    expect(closetGarmentPiece(old)).toEqual({
      ref: { kind: "garment", id: "g1" },
      category: "acc",
      slot: "head",
    });
    expect(closetGarmentOnStage(old)).toBe(false);
  });

  it("고른 착용 위치는 그 자리로 놓고 무대에 그린다", () => {
    for (const spot of ["head", "neck", "hands", "legwear"] as const) {
      const worn = garment("acc", spot);
      expect(closetGarmentPiece(worn).slot).toBe(spot);
      expect(closetGarmentOnStage(worn)).toBe(true);
    }
  });

  it("액세서리가 아닌 옷은 종류 자리에 놓고 무대에 그린다", () => {
    const top = garment("top", null);
    expect(closetGarmentPiece(top).slot).toBe("top");
    expect(closetGarmentOnStage(top)).toBe(true);
  });
});
