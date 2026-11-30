import { fixedClock } from "@nuno/clock/testing";
import { describe, expect, it } from "vitest";
import {
  hasUnreadNotification,
  notificationTarget,
  notificationText,
  notificationTimeLabel,
} from "./notification";

// 기대값은 plan_T8 설계 결정의 알림 문구와 시각 표기다.
describe("알림 글자와 갈 곳", () => {
  it("성공은 「완성 룩이 다 됐어요. 눌러서 보기」 이고 결과 화면을 연다", () => {
    expect(notificationText({ kind: "look_ready", amount: null })).toBe(
      "완성 룩이 다 됐어요. 눌러서 보기",
    );
    expect(notificationTarget({ kind: "look_ready", jobId: "job-1", resultGone: false })).toEqual({
      kind: "job",
      jobId: "job-1",
    });
  });

  it("사진이 삭제된 성공은 결과 화면을 열지 않고 「사진이 삭제된 완성 룩이에요」 를 띄운다", () => {
    expect(notificationTarget({ kind: "look_ready", jobId: "job-1", resultGone: true })).toEqual({
      kind: "notice",
      message: "사진이 삭제된 완성 룩이에요",
    });
  });

  it("골드를 돌려받은 실패는 그 골드 수를 적고 「내 골드」 를 연다", () => {
    expect(notificationText({ kind: "refund_gold", amount: 4 })).toBe(
      "완성 룩을 만들지 못해 4골드를 돌려드렸어요",
    );
    expect(notificationTarget({ kind: "refund_gold", jobId: "job-2", resultGone: false })).toEqual({
      kind: "gold",
    });
  });

  it("무료 장을 돌려받은 실패는 무료 1장이고 그 작업의 실패 화면을 연다", () => {
    expect(notificationText({ kind: "refund_trial", amount: null })).toBe(
      "완성 룩을 만들지 못해 무료 1장을 돌려드렸어요",
    );
    expect(notificationTarget({ kind: "refund_trial", jobId: "job-3", resultGone: false })).toEqual(
      { kind: "job", jobId: "job-3" },
    );
  });
});

describe("알림 시각 표기", () => {
  // 한국 시각 2029-02-10 15:00
  const now = fixedClock("2029-02-10T06:00:00.000Z").now();

  it("1분 안은 「방금」, 미래 시각도 「방금」 이다", () => {
    expect(notificationTimeLabel("2029-02-10T05:59:01.000Z", now)).toBe("방금");
    expect(notificationTimeLabel("2029-02-10T06:00:30.000Z", now)).toBe("방금");
  });

  it("1분부터 59분까지는 「N분 전」 이다", () => {
    expect(notificationTimeLabel("2029-02-10T05:59:00.000Z", now)).toBe("1분 전");
    expect(notificationTimeLabel("2029-02-10T05:00:01.000Z", now)).toBe("59분 전");
  });

  it("한국 날짜로 오늘이면 「N시간 전」 이다", () => {
    expect(notificationTimeLabel("2029-02-10T05:00:00.000Z", now)).toBe("1시간 전");
    // 한국 시각 2029-02-10 00:00
    expect(notificationTimeLabel("2029-02-09T15:00:00.000Z", now)).toBe("15시간 전");
  });

  it("한국 날짜로 어제면 「어제」, 그 앞은 「M월 D일」 이다", () => {
    // 한국 시각 2029-02-09 23:59
    expect(notificationTimeLabel("2029-02-09T14:59:00.000Z", now)).toBe("어제");
    // 한국 시각 2029-02-09 00:00
    expect(notificationTimeLabel("2029-02-08T15:00:00.000Z", now)).toBe("어제");
    // 한국 시각 2029-02-08 23:59
    expect(notificationTimeLabel("2029-02-08T14:59:00.000Z", now)).toBe("2월 8일");
    expect(notificationTimeLabel("2029-01-11T03:00:00.000Z", now)).toBe("1월 11일");
  });

  it("읽은 표시에 없는 알림이 하나라도 있으면 읽지 않은 알림이 있다", () => {
    const list = [{ id: "a" }, { id: "b" }];
    expect(hasUnreadNotification(list, new Set(["a"]))).toBe(true);
    expect(hasUnreadNotification(list, new Set(["a", "b"]))).toBe(false);
    expect(hasUnreadNotification([], new Set())).toBe(false);
  });
});
