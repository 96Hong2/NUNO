// 이번 주 챌린지의 주. @nuno/clock toKstWeekStart 와 같은 규칙이다.
// API 는 Node 가 TypeScript 를 그대로 돌려 @nuno/clock 공개 면을 실행 중에 import 하지 못한다.
// 그래서 옮겨 두고, challenge-week.test.ts 가 같은 값인지 본다.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 한 순간이 든 한국 주의 월요일 `YYYY-MM-DD` */
export function kstWeekStart(instant: Date): string {
  if (Number.isNaN(instant.getTime())) throw new RangeError("유효하지 않은 시각이다");
  const day = new Date(new Date(instant.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10) + "T00:00:00Z");
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** 그 주부터 count 주의 월요일들 */
export function kstWeekStarts(instant: Date, count: number): string[] {
  const first = new Date(`${kstWeekStart(instant)}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, index) =>
    new Date(first + index * 7 * DAY_MS).toISOString().slice(0, 10),
  );
}
