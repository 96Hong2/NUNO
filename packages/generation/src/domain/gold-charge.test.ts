import { describe, expect, it } from "vitest";
import {
  chargeCheckVerdict,
  chargeContinueLabel,
  chargedMessage,
  chargePayLabel,
  defaultChargePack,
  GOLD_PACKS,
  goldPackWon,
  goldProductId,
  launchReconcileDue,
  restoreMessage,
  type ReconcileReply,
} from "./gold-charge";

// 기대값: 로드맵 T8 DoD D1~D3 문장, plan_T8 설계 결정 29(1골드 100원, 상품 셋), 34(7일), 35(2초 간격 10초).

const reply = (over: Partial<ReconcileReply> = {}): ReconcileReply => ({
  granted: 0,
  pending: false,
  ownedByOther: false,
  sandboxLimit: false,
  ...over,
});

describe("충전 칸과 결제 금액", () => {
  it("칸은 20, 50, 100골드이고 상품 ID 는 gold_20, gold_50, gold_100 이다", () => {
    expect(GOLD_PACKS).toEqual([20, 50, 100]);
    expect(GOLD_PACKS.map(goldProductId)).toEqual(["gold_20", "gold_50", "gold_100"]);
  });

  it("1골드는 100원이라 50골드 결제 버튼은 「5,000원 결제하기」 다", () => {
    expect(goldPackWon(20)).toBe("2,000원");
    expect(goldPackWon(100)).toBe("10,000원");
    expect(chargePayLabel(50)).toBe("5,000원 결제하기");
  });

  it("모자란 골드를 채우는 가장 작은 칸을 먼저 고른다", () => {
    expect(defaultChargePack()).toBe(20);
    expect(defaultChargePack(2)).toBe(20);
    expect(defaultChargePack(21)).toBe(50);
    expect(defaultChargePack(100)).toBe(100);
    expect(defaultChargePack(150)).toBe(100);
  });

  it("골드 부족 버튼과 알림 글", () => {
    expect(chargeContinueLabel(2)).toBe("2골드 충전하고 계속하기");
    expect(chargedMessage(50, 50)).toBe("50골드를 충전했어요. 내 골드 50");
    expect(chargedMessage(20, null)).toBe("20골드를 충전했어요");
    expect(restoreMessage(0, 50)).toBe("구매 내역을 확인했어요. 빠진 골드는 없어요");
    expect(restoreMessage(20, 70)).toBe("빠진 20골드를 추가했어요. 내 골드 70");
  });
});

describe("결제 뒤 구매 대조 판정", () => {
  it("확인되면 충전, 대조 요청이 실패하면 실패다", () => {
    expect(chargeCheckVerdict(reply({ granted: 50 }), 0)).toBe("charged");
    expect(chargeCheckVerdict(null, 0)).toBe("failed");
  });

  it("웹훅이 먼저 넣어 이번 대조가 0골드여도 그 거래가 확인됐으면 충전이다", () => {
    expect(chargeCheckVerdict(reply({ granted: 0 }), 4_000)).toBe("charged");
  });

  it("다른 계정의 거래이거나 샌드박스 상한에 걸려 넣지 못했으면 실패다", () => {
    expect(chargeCheckVerdict(reply({ ownedByOther: true }), 0)).toBe("failed");
    expect(chargeCheckVerdict(reply({ sandboxLimit: true }), 0)).toBe("failed");
  });

  it("아직 목록에 없으면 2초 뒤 다시 부르고, 10초를 넘기는 대조는 부르지 않고 늦어짐이다", () => {
    const pending = reply({ pending: true });
    expect(chargeCheckVerdict(pending, 0)).toBe("retry");
    expect(chargeCheckVerdict(pending, 8_000)).toBe("retry");
    expect(chargeCheckVerdict(pending, 8_001)).toBe("delayed");
    expect(chargeCheckVerdict(pending, 10_000)).toBe("delayed");
  });
});

describe("앱을 켤 때 구매 대조", () => {
  const now = new Date("2026-12-01T03:00:00.000Z");

  it("마지막 결제 시도가 7일 안이면 부르고, 7일이 지났거나 기록이 없으면 부르지 않는다", () => {
    expect(launchReconcileDue("2026-11-24T03:00:00.000Z", now)).toBe(true);
    expect(launchReconcileDue("2026-11-24T02:59:59.999Z", now)).toBe(false);
    expect(launchReconcileDue(null, now)).toBe(false);
    expect(launchReconcileDue("어제", now)).toBe(false);
  });
});
