import { describe, expect, it } from "vitest";
import { closetIdsInLook, countLooksByGarment } from "./closet-filter";

describe("룩에 든 옷장 옷 ID", () => {
  const owners = new Map([
    ["coat", ["g-coat"]],
    ["knit", ["g-knit-1", "g-knit-2"]],
  ]);

  it("옷장 옷 키는 그 옷 ID, 기본 제공 옷 키는 그 견본을 옷장에 넣어 생긴 옷 ID 다", () => {
    expect(closetIdsInLook(["g:mine", "s:coat", "s:knit"], owners)).toEqual([
      "mine",
      "g-coat",
      "g-knit-1",
      "g-knit-2",
    ]);
  });

  it("옷장에 넣지 않은 기본 제공 옷과 모르는 키는 빠진다", () => {
    expect(closetIdsInLook(["s:skirt", "x:coat", ""], owners)).toEqual([]);
  });

  it("같은 기본 제공 옷이 든 룩 둘은 그 옷에 룩 2개로 센다", () => {
    const looks = [["s:coat", "g:mine"], ["s:coat"], ["g:mine", "g:mine"]].map((keys) =>
      closetIdsInLook(keys, owners),
    );
    expect(countLooksByGarment(looks)).toEqual({ "g-coat": 2, mine: 2 });
  });
});
