const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 한 순간을 한국 시간대 달력 날짜 `YYYY-MM-DD` 로 바꾼다.
 * 한국은 서머타임이 없어 UTC+9 를 더하는 것으로 충분하다.
 */
export function toKstDateString(instant: Date): string {
  if (Number.isNaN(instant.getTime())) {
    throw new RangeError("유효하지 않은 시각이다");
  }
  return new Date(instant.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * 한 순간이 든 한국 주의 월요일 `YYYY-MM-DD`. 주는 한국 날짜의 월요일부터 일요일까지다.
 * 이번 주 챌린지가 이 값으로 정해진다.
 */
export function toKstWeekStart(instant: Date): string {
  const day = new Date(`${toKstDateString(instant)}T00:00:00Z`);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
