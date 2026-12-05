import { describe, expect, it } from "vitest";
import { ageOn, defaultProfileVisibility } from "./profile-visibility";

describe("계정 공개 범위 첫 값", () => {
  it("오늘이 19번째 생일이면 전체 공개, 하루 전이면 나만 보기다", () => {
    expect(defaultProfileVisibility("2007-06-15", "2026-06-15")).toBe("public");
    expect(defaultProfileVisibility("2007-06-15", "2026-06-14")).toBe("only_me");
    expect(defaultProfileVisibility("1990-01-01", "2026-12-05")).toBe("public");
    expect(defaultProfileVisibility("2012-12-05", "2026-12-05")).toBe("only_me");
  });

  it("2월 29일 생일은 평년 2월 28일에는 아직 생일 전이고 3월 1일에 한 살을 더한다", () => {
    expect(ageOn("2008-02-29", "2027-02-28")).toBe(18);
    expect(ageOn("2008-02-29", "2027-03-01")).toBe(19);
    expect(defaultProfileVisibility("2008-02-29", "2027-02-28")).toBe("only_me");
    expect(defaultProfileVisibility("2008-02-29", "2027-03-01")).toBe("public");
    expect(ageOn("2008-02-29", "2028-02-29")).toBe(20);
  });
});
