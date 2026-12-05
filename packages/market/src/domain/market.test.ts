import { describe, expect, it } from "vitest";
import {
  boughtFromCart,
  cartBuyLabel,
  cartLine,
  cartTotal,
  keepsRequestId,
  marketCardButton,
  marketPurchaseRejection,
  sameItemSet,
  splitCart,
  type MarketItem,
} from "./market";

// 기대값은 plan_T22 결정 2(헤어 20골드, 메이크업 10골드), 결정 9(장바구니와 요청 ID 규칙), 와이어프레임 S46, S47 문구다.
const hair = (code: string, owned = false): MarketItem => ({
  id: `hair:${code}`,
  kind: "hair",
  code,
  priceGold: 20,
  owned,
});
const makeup = (code: string, owned = false): MarketItem => ({
  id: `makeup:${code}`,
  kind: "makeup",
  code,
  priceGold: 10,
  owned,
});

describe("장바구니 규칙", () => {
  it("판매 중이고 사지 않은 상품만 담은 순서대로 남기고, 겹친 ID 는 하나만 남긴다", () => {
    const items = [hair("wave-bang"), hair("layered", true), makeup("pink-blush")];
    expect(
      splitCart(
        ["makeup:pink-blush", "hair:layered", "hair:gone", "hair:wave-bang", "makeup:pink-blush"],
        items,
      ),
    ).toEqual({
      keep: ["makeup:pink-blush", "hair:wave-bang"],
      drop: ["hair:layered", "hair:gone", "makeup:pink-blush"],
    });
  });

  it("헤어 하나와 메이크업 하나는 2개 30골드다", () => {
    const items = [hair("wave-bang"), makeup("pink-blush")];
    const sum = cartTotal(["hair:wave-bang", "makeup:pink-blush"], items);
    expect(sum).toEqual({ count: 2, total: 30 });
    expect(cartLine(sum.count, sum.total)).toBe("장바구니 2개 30골드");
    expect(cartBuyLabel(sum.count, sum.total)).toBe("2개 구매하기 30골드");
    expect(cartLine(0, 0)).toBe("장바구니가 비어 있어요");
    expect(cartBuyLabel(0, 0)).toBe("살 것을 골라 주세요");
  });

  it("구매 뒤에는 서버 보유 목록과 겹치는 상품만 장바구니에서 지운다", () => {
    expect(
      boughtFromCart(["hair:wave-bang", "makeup:pink-blush"], ["hair:layered", "hair:wave-bang"]),
    ).toEqual(["hair:wave-bang"]);
  });

  it("상품 묶음이 같으면 순서가 달라도 같은 묶음이다", () => {
    expect(sameItemSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameItemSet(["a", "b"], ["a"])).toBe(false);
    expect(sameItemSet(["a"], ["b"])).toBe(false);
  });
});

describe("카드 단추와 구매 결과", () => {
  it("산 상품은 보유, 기본 머리는 기본, 담은 상품은 담았어요, 나머지는 담기다", () => {
    expect(marketCardButton({ owned: true }, { inCart: true, isDefault: true })).toBe("보유");
    expect(marketCardButton({ owned: false }, { inCart: false, isDefault: true })).toBe("기본");
    expect(marketCardButton({ owned: false }, { inCart: true, isDefault: true })).toBe("담았어요");
    expect(marketCardButton({ owned: false }, { inCart: true, isDefault: false })).toBe("담았어요");
    expect(marketCardButton({ owned: false }, { inCart: false, isDefault: false })).toBe("담기");
  });

  it("서버에 닿지 못했거나 5xx 면 같은 요청 ID 를 쓰고, 스위치 꺼짐 503 은 새로 만든다", () => {
    expect(keepsRequestId(marketPurchaseRejection(0, null))).toBe(true);
    expect(keepsRequestId(marketPurchaseRejection(502, null))).toBe(true);
    expect(marketPurchaseRejection(503, "switch_off")).toEqual({ kind: "closed" });
    expect(keepsRequestId(marketPurchaseRejection(503, "switch_off"))).toBe(false);
    expect(keepsRequestId(marketPurchaseRejection(409, "price_changed"))).toBe(false);
    expect(marketPurchaseRejection(402, "insufficient_gold")).toEqual({ kind: "short" });
    expect(marketPurchaseRejection(409, "already_owned")).toEqual({ kind: "alreadyOwned" });
  });
});
