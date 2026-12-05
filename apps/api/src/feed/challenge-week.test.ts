import { toKstWeekStart } from "@nuno/clock";
import { CHALLENGE_THUMBS as APP_CHALLENGE_THUMBS } from "@nuno/feed";
import { describe, expect, it } from "vitest";
import { CHALLENGE_THUMBS } from "./challenge-routes.ts";
import { kstWeekStart, kstWeekStarts } from "./challenge-week.ts";

// 서버의 주 계산이 앱과 같은 @nuno/clock 규칙과 갈라지지 않았는지 본다.

const INSTANTS = [
  "2049-03-07T14:59:00.000Z",
  "2049-03-07T15:00:00.000Z",
  "2049-03-01T03:00:00.000Z",
  "2048-12-31T03:00:00.000Z",
  "2049-01-03T14:59:59.999Z",
  "2026-12-05T13:00:00.000Z",
];

describe("kstWeekStart", () => {
  it("@nuno/clock toKstWeekStart 와 같다", () => {
    for (const at of INSTANTS) expect(kstWeekStart(new Date(at))).toBe(toKstWeekStart(new Date(at)));
  });

  it("다섯 주는 이번 주 월요일부터 7일씩이다", () => {
    expect(kstWeekStarts(new Date("2049-03-07T15:00:00.000Z"), 5)).toEqual([
      "2049-03-08",
      "2049-03-15",
      "2049-03-22",
      "2049-03-29",
      "2049-04-05",
    ]);
  });

  it("작은 사진 수가 앱과 같다", () => {
    expect(CHALLENGE_THUMBS).toBe(APP_CHALLENGE_THUMBS);
  });
});
