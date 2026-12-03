import { fixedClock } from "@nuno/clock/testing";
import { describe, expect, it } from "vitest";
import {
  shareButtonState,
  shareCardDates,
  shareCardState,
  shareOutcomeMessage,
  shareRejectionOutcome,
  shareWornLines,
} from "./share-link";

describe("공유하기 규칙", () => {
  it("저장 여부와 관계없이 누를 수 있고, 스위치가 꺼지면 스위치 글과 함께 누를 수 없다", () => {
    expect(shareButtonState(true)).toEqual({ enabled: true, note: null });
    expect(shareButtonState(false)).toEqual({
      enabled: false,
      note: "지금은 공유 링크를 만들 수 없어요",
    });
  });

  it("시스템 공유 시트를 열면 알림이 없고, 웹에서 복사하면 만료 없이 「링크를 복사했어요」 다", () => {
    expect(shareOutcomeMessage("shared")).toBeNull();
    expect(shareOutcomeMessage("copied")).toBe("링크를 복사했어요");
    expect(shareOutcomeMessage("copy_failed")).toBe(
      "링크를 만들었어요. 「내 공유 링크」 에서 복사해 주세요",
    );
    expect(shareOutcomeMessage("switch_off")).toBe("지금은 공유 링크를 만들 수 없어요");
    expect(shareOutcomeMessage("failed")).toBe(
      "링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요",
    );
  });

  it("닿지 못함, 서버 오류, 사본을 쓰는 중만 실패로 다시 누르게 하고, 다시 눌러도 같은 거절은 거절 글을 보인다", () => {
    expect(shareRejectionOutcome(0, "network")).toBe("failed");
    expect(shareRejectionOutcome(500, "http_500")).toBe("failed");
    expect(shareRejectionOutcome(409, "pending")).toBe("failed");
    expect(shareRejectionOutcome(503, "switch_off")).toBe("switch_off");
    expect(shareRejectionOutcome(401, "unauthorized")).toBe("signed_out");
    for (const [status, error] of [
      [403, "report_blocked"],
      [403, "account_inactive"],
      [404, "not_found"],
      [422, "unsupported_image"],
    ] as const) {
      expect(shareRejectionOutcome(status, error)).toBe("rejected");
    }
    expect(shareOutcomeMessage("rejected")).toBe("이 룩은 공유 링크를 만들 수 없어요");
    expect(shareOutcomeMessage("signed_out")).toBe(
      "로그아웃됐어요. 다시 로그인한 뒤 공유 링크를 만들어 주세요",
    );
  });

  it("입은 옷은 한 줄에 하나씩이고, 넷을 넘으면 넷 다음 줄이 「…」 다", () => {
    expect(shareWornLines(["코트", "니트"])).toEqual(["코트", "니트"]);
    expect(shareWornLines(["a", "b", "c", "d"])).toEqual(["a", "b", "c", "d"]);
    expect(shareWornLines(["a", "b", "c", "d", "e", "f"])).toEqual(["a", "b", "c", "d", "…"]);
  });
});

describe("카드 상태와 날짜 글자", () => {
  // 만료가 있던 옛 링크: 한국 시간 2031-03-01 08:30 에 만든 7일 링크
  const link = {
    createdAt: "2031-02-28T23:30:00.000Z",
    expiresAt: "2031-03-07T23:30:00.000Z",
    revokedAt: null,
  };

  it("만료 시각 1ms 전은 열림이고, 만료 시각부터는 만료됨이며, 중지한 링크는 만료 전후 모두 공유 종료다", () => {
    expect(shareCardState(link, fixedClock("2031-03-07T23:29:59.999Z").now())).toBe("open");
    expect(shareCardState(link, fixedClock("2031-03-07T23:30:00.000Z").now())).toBe("expired");
    const revoked = { ...link, revokedAt: "2031-03-02T00:00:00.000Z" };
    expect(shareCardState(revoked, fixedClock("2031-03-03T00:00:00.000Z").now())).toBe("revoked");
    expect(shareCardState(revoked, fixedClock("2031-04-01T00:00:00.000Z").now())).toBe("revoked");
  });

  it("날짜는 한국 날짜로 쓴다. UTC 로는 2월 28일인 생성 시각이 3월 1일이다", () => {
    const now = fixedClock("2031-03-02T00:00:00.000Z").now();
    expect(shareCardDates(link, now)).toBe("3월 1일 생성");
    expect(shareCardDates({ ...link, revokedAt: "2031-03-01T10:00:00.000Z" }, now)).toBe(
      "3월 1일 생성, 3월 1일 공유 중지",
    );
  });

  it("만료된 옛 링크도 날짜 줄에 만료일을 쓰지 않고, 상태는 만료됨이다", () => {
    const now = fixedClock("2031-03-08T00:00:00.000Z").now();
    expect(shareCardState(link, now)).toBe("expired");
    expect(shareCardDates(link, now)).toBe("3월 1일 생성");
  });

  it("만료 시각이 없는 링크는 만든 지 몇 해가 지나도 열림이다", () => {
    const open = { ...link, expiresAt: null };
    expect(shareCardState(open, fixedClock("2035-01-01T00:00:00.000Z").now())).toBe("open");
    expect(shareCardDates(open, fixedClock("2035-01-01T00:00:00.000Z").now())).toBe("3월 1일 생성");
  });

  it("만료일이 지난 뒤 중지한 기록이 있어도 중지한 날을 쓴다", () => {
    const now = fixedClock("2031-04-01T00:00:00.000Z").now();
    const revoked = { ...link, revokedAt: "2031-03-05T03:00:00.000Z" };
    expect(shareCardDates(revoked, now)).toBe("3월 1일 생성, 3월 5일 공유 중지");
  });
});
