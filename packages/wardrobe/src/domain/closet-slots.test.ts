import { describe, expect, it } from "vitest";
import {
  closetFullTitle,
  closetHasRoom,
  closetSlotOfferView,
  closetSlotsAddedMessage,
  closetSlotsLabel,
} from "./closet";

// 기대값은 로드맵 T8 DoD D31, T3 DoD D17 문장과 plan_T8 「옷장 칸」 설계(한 번에 20칸 4골드)다.
describe("옷장 칸", () => {
  it("상한을 넘기지 않을 때만 자리가 있다. 여러 벌이 남은 칸보다 많으면 한 벌도 넣지 않는다", () => {
    expect(closetHasRoom(99, 100, 1)).toBe(true);
    expect(closetHasRoom(100, 100, 1)).toBe(false);
    expect(closetHasRoom(99, 100, 2)).toBe(false);
    expect(closetHasRoom(100, 120, 1)).toBe(true);
  });

  it("서버 상한을 한 번도 받지 못했으면 막지 않는다", () => {
    expect(closetHasRoom(500, null, 3)).toBe(true);
  });

  it("칸 줄, 찬 시트 제목, 추가 알림 문구", () => {
    expect(closetSlotsLabel({ mine: 60, wanted: 40 })).toBe("내 옷장 100 / 100칸");
    expect(closetSlotsLabel({ mine: 101, wanted: 0 }, 120)).toBe("내 옷장 101 / 120칸");
    expect(closetFullTitle(100)).toBe("옷장 100칸이 다 찼어요");
    expect(closetSlotsAddedMessage(100, 120)).toBe(
      "옷장 칸을 20칸 추가했어요. 내 옷장 100 / 120칸",
    );
  });

  it("골드가 4 이상이면 「4골드 사용」, 모자라면 필요한 골드와 부족한 골드 표다", () => {
    expect(closetSlotOfferView(20)).toEqual({
      kind: "buy",
      rows: [
        { label: "가격", value: "4골드" },
        { label: "내 골드", value: "20골드" },
      ],
      button: "4골드 사용",
    });
    expect(closetSlotOfferView(1)).toEqual({
      kind: "short",
      rows: [
        { label: "필요한 골드", value: "4골드" },
        { label: "내 골드", value: "1골드" },
        { label: "부족한 골드", value: "3골드" },
      ],
    });
  });
});
