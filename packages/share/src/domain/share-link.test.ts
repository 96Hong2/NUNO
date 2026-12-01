import { fixedClock } from "@nuno/clock/testing";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHARE_EXPIRY_DAYS,
  SHARE_NOTICE_ITEMS,
  shareButtonState,
  shareCardDates,
  shareCardState,
  shareConfirmBody,
  shareCreateResult,
  shareRejectionOutcome,
} from "./share-link";

describe("공유 링크 만들기 규칙", () => {
  it("만료일은 「7일」 이 골라져 있고, 안내 항목 넷 가운데 하나가 「링크는 7일 뒤 자동으로 만료돼요」 다", () => {
    expect(DEFAULT_SHARE_EXPIRY_DAYS).toBe(7);
    expect(SHARE_NOTICE_ITEMS).toHaveLength(4);
    expect(SHARE_NOTICE_ITEMS.map((item) => item.title)).toContain(
      "링크는 7일 뒤 자동으로 만료돼요",
    );
  });

  it("시트 본문과 복사 알림은 고른 만료일을 쓴다", () => {
    expect(shareConfirmBody(7)).toMatch(/7일 뒤 자동으로 만료돼요\.$/);
    expect(shareConfirmBody(30)).toMatch(/30일 뒤 자동으로 만료돼요\.$/);
    expect(shareCreateResult("copied", 7)).toEqual({
      message: "링크를 복사했어요. 7일 뒤 만료돼요",
      closeSheet: true,
    });
  });

  it("만들지 못하면 시트를 둔 채 같은 요청 ID 로 다시 보내게 하고, 링크를 만든 경우와 스위치가 꺼진 경우는 닫는다", () => {
    expect(shareCreateResult("failed", 7).closeSheet).toBe(false);
    expect(shareCreateResult("copy_failed", 7).closeSheet).toBe(true);
    expect(shareCreateResult("switch_off", 7)).toEqual({
      message: "지금은 공유 링크를 만들 수 없어요",
      closeSheet: true,
    });
  });

  it("닿지 못함, 서버 오류, 사본을 쓰는 중만 다시 보내고, 다시 보내도 같은 거절은 시트를 닫는다", () => {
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
    expect(shareCreateResult("rejected", 7)).toEqual({
      message: "이 룩은 공유 링크를 만들 수 없어요",
      closeSheet: true,
    });
    expect(shareCreateResult("signed_out", 7)).toEqual({
      message: "로그아웃됐어요. 다시 로그인한 뒤 공유 링크를 만들어 주세요",
      closeSheet: true,
    });
  });

  it("스위치가 꺼졌으면 저장 여부와 관계없이 스위치 글을 보이고, 저장 전이면 저장 안내를 보인다", () => {
    expect(shareButtonState(true, true)).toEqual({ enabled: true, note: null });
    expect(shareButtonState(false, true)).toEqual({
      enabled: false,
      note: "내 룩북에 저장하면 링크를 만들 수 있어요",
    });
    expect(shareButtonState(false, false).note).toBe("지금은 공유 링크를 만들 수 없어요");
    expect(shareButtonState(true, false).enabled).toBe(false);
  });
});

describe("카드 상태와 날짜 글자", () => {
  // 한국 시간 2031-03-01 08:30 에 만든 7일 링크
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
    expect(shareCardDates(link, now)).toBe("3월 1일 생성, 3월 8일 만료 예정");
    expect(shareCardDates({ ...link, revokedAt: "2031-03-01T10:00:00.000Z" }, now)).toBe(
      "3월 1일 생성, 3월 1일 공유 중지",
    );
  });

  it("만료된 링크의 날짜 줄은 만료일을 쓰고, 상태는 만료됨이다", () => {
    const now = fixedClock("2031-03-08T00:00:00.000Z").now();
    expect(shareCardState(link, now)).toBe("expired");
    expect(shareCardDates(link, now)).toBe("3월 1일 생성, 3월 8일 만료");
  });

  it("만료일이 지난 뒤 중지한 기록이 있어도 중지한 날을 쓴다", () => {
    const now = fixedClock("2031-04-01T00:00:00.000Z").now();
    const revoked = { ...link, revokedAt: "2031-03-05T03:00:00.000Z" };
    expect(shareCardDates(revoked, now)).toBe("3월 1일 생성, 3월 5일 공유 중지");
  });
});
