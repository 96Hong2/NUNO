import { describe, expect, it } from "vitest";
import { suggestionPool } from "./suggest";

describe("「내 옷으로 추천」 후보 고르기", () => {
  it("내 옷이 한 벌이라도 있으면 내 옷만 후보로 쓴다", () => {
    expect(suggestionPool(["내 코트"], ["기본 패딩", "기본 치마"])).toEqual({
      source: "closet",
      pool: ["내 코트"],
    });
  });

  it("내 옷이 0벌이면 기본 제공 옷을 후보로 쓴다", () => {
    expect(suggestionPool([], ["기본 패딩", "기본 치마"])).toEqual({
      source: "samples",
      pool: ["기본 패딩", "기본 치마"],
    });
  });

  it("내 옷과 기본 제공 옷이 모두 0벌이면 후보가 비어 있다", () => {
    expect(suggestionPool([], []).pool).toEqual([]);
  });
});
