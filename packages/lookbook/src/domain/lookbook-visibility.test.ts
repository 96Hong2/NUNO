import { describe, expect, it } from "vitest";
import {
  featuredLimitMessage,
  lookPublicMessage,
  partialPickState,
  toggleFeaturedPick,
  visibilitySavedMessage,
} from "./lookbook-visibility";

describe("공개 범위 알림", () => {
  it("이름 끝 받침으로 을/를 을 고르고, 숫자는 읽는 소리로 본다", () => {
    expect(visibilitySavedMessage("겨울 출근", "public", 3, 0)).toBe("「겨울 출근」을 전체 공개로 바꿨어요");
    expect(visibilitySavedMessage("주말", "private", 0, 0)).toBe("「주말」을 비공개로 바꿨어요");
    expect(visibilitySavedMessage("데이트", "private", 0, 0)).toBe("「데이트」를 비공개로 바꿨어요");
    expect(visibilitySavedMessage("여행 2", "public", 1, 0)).toBe("「여행 2」를 전체 공개로 바꿨어요");
    expect(visibilitySavedMessage("여행 3!", "public", 1, 0)).toBe("「여행 3!」을 전체 공개로 바꿨어요");
    expect(visibilitySavedMessage("OOTD", "public", 1, 0)).toBe("「OOTD」를 전체 공개로 바꿨어요");
  });

  it("일부 공개는 공개한 룩 수를 말하고, 뺀 대표 룩이 있으면 끝에 붙인다", () => {
    expect(visibilitySavedMessage("겨울 출근", "partial", 2, 0)).toBe("「겨울 출근」에서 룩 2개를 공개했어요");
    expect(visibilitySavedMessage("주말", "private", 0, 1)).toBe(
      "「주말」을 비공개로 바꿨어요. 대표 룩에서도 1개 해제했어요",
    );
  });

  it("「이 룩 비공개」 칩 알림", () => {
    expect(lookPublicMessage(true, 0)).toBe("이 룩을 내 프로필에 보여요");
    expect(lookPublicMessage(false, 0)).toBe("이 룩은 나만 봐요");
    expect(lookPublicMessage(false, 1)).toBe("이 룩은 나만 봐요. 대표 룩에서도 해제했어요");
  });
});

describe("공개 범위 시트 룩 칸", () => {
  it("고르기 전에는 회색 버튼, 고르면 수가 따라오고 모두 고르면 「전체 선택 해제」 다", () => {
    expect(partialPickState(0, 4)).toEqual({
      counter: "공개할 룩 0 / 4",
      button: "공개할 룩을 골라 주세요",
      enabled: false,
      selectAll: "전체 선택",
      allPicked: false,
    });
    expect(partialPickState(2, 4)).toMatchObject({ counter: "공개할 룩 2 / 4", button: "고른 2개 공개하기", enabled: true });
    expect(partialPickState(4, 4)).toMatchObject({ selectAll: "전체 선택 해제", allPicked: true });
    expect(partialPickState(0, 0).allPicked).toBe(false);
  });
});

describe("대표 룩 고르기", () => {
  it("누른 순서대로 쌓고, 빼면 뒤 번호가 당겨진다", () => {
    let picked: string[] = [];
    for (const id of ["a", "b", "c"]) {
      const next = toggleFeaturedPick(picked, id, true, 3);
      expect(next.kind).toBe("picked");
      picked = next.picked;
    }
    expect(picked).toEqual(["a", "b", "c"]);
    expect(toggleFeaturedPick(picked, "a", true, 3)).toEqual({ kind: "picked", picked: ["b", "c"] });
  });

  it("상한에 닿으면 limit, 비공개 룩은 private 이고 고른 목록은 그대로다", () => {
    expect(toggleFeaturedPick(["a", "b", "c"], "d", true, 3)).toEqual({ kind: "limit", picked: ["a", "b", "c"] });
    expect(toggleFeaturedPick(["a"], "x", false, 3)).toEqual({ kind: "private", picked: ["a"] });
    expect(featuredLimitMessage(3)).toBe("지금 등급에서는 대표 룩을 3개까지 추가할 수 있어요");
  });
});
