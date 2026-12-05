import { describe, expect, it } from "vitest";
import {
  isSampleWishKey,
  planWishPicked,
  sortWishItems,
  wishPickedLabel,
  wishPickedMessage,
  wishTabLabel,
  wornRowStatus,
  type WishItem,
} from "./wishlist";

describe("찜 키와 순서", () => {
  it("기본 제공 옷 키는 w 와 숫자 두세 자리만 받는다", () => {
    expect(["w01", "w65", "w100"].map(isSampleWishKey)).toEqual([true, true, true]);
    expect(["w1", "s:w01", "abc", "w0001", "W01", ""].map(isSampleWishKey)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("찜한 시각 최근 순이고 같은 시각이면 키 순이다", () => {
    const items: WishItem[] = [
      { kind: "sample", key: "w03", createdAt: "2026-12-01T00:00:00.000Z" },
      { kind: "market", key: "hair:layered", createdAt: "2026-12-03T00:00:00.000Z" },
      { kind: "sample", key: "w02", createdAt: "2026-12-01T00:00:00.000Z" },
    ];
    expect(sortWishItems(items).map((item) => item.key)).toEqual(["hair:layered", "w02", "w03"]);
  });
});

describe("「찜 N」", () => {
  it("단추 글자는 고른 기본 제공 옷 수다", () => {
    expect(wishPickedLabel(0)).toBe("찜 0");
    expect(wishPickedLabel(3)).toBe("찜 3");
  });

  it("고른 옷이 없으면, 모두 찜했으면, 일부만 찜했으면 각각 다르게 한다", () => {
    expect(planWishPicked([], new Set())).toEqual({ kind: "notice", message: "찜할 옷을 골라 주세요" });
    expect(planWishPicked(["w01", "w02"], new Set(["w01", "w02"]))).toEqual({
      kind: "notice",
      message: "고른 옷은 이미 찜했어요",
    });
    expect(planWishPicked(["w01", "w02", "w03", "w02"], new Set(["w01"]))).toEqual({
      kind: "send",
      keys: ["w02", "w03"],
    });
  });

  it("알림은 새로 찜한 수를 세고, 0 이면 이미 찜했다고 한다", () => {
    expect(wishPickedMessage(4)).toBe("4벌을 찜했어요");
    expect(wishPickedMessage(0)).toBe("고른 옷은 이미 찜했어요");
  });
});

describe("글자", () => {
  it("줄 상태 글은 넷이다", () => {
    expect(wornRowStatus(true, true)).toBe("찜함, 옷장에 있음");
    expect(wornRowStatus(true, false)).toBe("찜함");
    expect(wornRowStatus(false, true)).toBe("옷장에 있음");
    expect(wornRowStatus(false, false)).toBeNull();
  });

  it("탭 줄 글자는 「옷 N」, 「꾸미기 N」 이다", () => {
    expect(wishTabLabel("sample", 18)).toBe("옷 18");
    expect(wishTabLabel("market", 0)).toBe("꾸미기 0");
  });
});
