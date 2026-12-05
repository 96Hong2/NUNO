import { describe, expect, it } from "vitest";
import { fixedClock } from "../testing";
import { toKstDateString, toKstWeekStart } from "./kst-date";

describe("toKstDateString", () => {
  it("UTC 15시 전이면 같은 날짜다", () => {
    expect(toKstDateString(new Date("2026-11-24T14:59:59.999Z"))).toBe("2026-11-24");
  });

  it("UTC 15시부터는 한국 날짜가 다음 날이다", () => {
    expect(toKstDateString(new Date("2026-11-24T15:00:00.000Z"))).toBe("2026-11-25");
  });

  it("해가 바뀌는 순간도 한국 날짜로 센다", () => {
    expect(toKstDateString(new Date("2026-12-31T15:00:00.000Z"))).toBe("2027-01-01");
  });

  it("고정 시계의 시각을 그대로 받는다", () => {
    const clock = fixedClock("2026-11-23T20:00:00.000Z");
    expect(toKstDateString(clock.now())).toBe("2026-11-24");
  });

  it("유효하지 않은 시각은 받지 않는다", () => {
    expect(() => toKstDateString(new Date("not a date"))).toThrow(RangeError);
  });
});

describe("toKstWeekStart", () => {
  it("한국 일요일 23:59 는 그 주 월요일이다", () => {
    // 2049-03-07(일) 23:59 KST
    expect(toKstWeekStart(new Date("2049-03-07T14:59:00.000Z"))).toBe("2049-03-01");
  });

  it("한국 월요일 00:00 부터 새 주다", () => {
    // 2049-03-08(월) 00:00 KST 는 UTC 로 아직 일요일 15:00 이다
    expect(toKstWeekStart(new Date("2049-03-07T15:00:00.000Z"))).toBe("2049-03-08");
  });

  it("월요일 자신은 그대로다", () => {
    expect(toKstWeekStart(new Date("2049-03-01T03:00:00.000Z"))).toBe("2049-03-01");
  });

  it("해를 넘는 주는 앞 해 월요일이다", () => {
    expect(toKstWeekStart(new Date("2048-12-31T03:00:00.000Z"))).toBe("2048-12-28");
    expect(toKstWeekStart(new Date("2049-01-03T03:00:00.000Z"))).toBe("2048-12-28");
  });

  it("유효하지 않은 시각은 받지 않는다", () => {
    expect(() => toKstWeekStart(new Date("x"))).toThrow(RangeError);
  });
});
