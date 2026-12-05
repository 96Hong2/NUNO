// 계정 공개 범위의 첫 값. 만 19세 미만은 「나만 보기」 로 닫고 시작한다.
// 생년월일과 today 는 달력 날짜 `YYYY-MM-DD` 문자열이다(today 는 한국 날짜).

/** 계정 공개 범위. 서버 `users.profile_visibility` 와 같은 값이다 */
export type ProfileVisibility = "public" | "only_me";

/** 공개를 기본으로 두는 만 나이 */
export const PROFILE_PUBLIC_MIN_AGE = 19;

/** 만 나이. 생일이 2월 29일이면 평년에는 3월 1일에 한 살을 더한다 */
export function ageOn(birthDate: string, today: string): number {
  const [by = 0, bm = 0, bd = 0] = birthDate.split("-").map(Number);
  const [ty = 0, tm = 0, td = 0] = today.split("-").map(Number);
  const hadBirthday = tm > bm || (tm === bm && td >= bd);
  return ty - by - (hadBirthday ? 0 : 1);
}

/** 기기 생년월일로 정한 첫 공개 범위 */
export function defaultProfileVisibility(birthDate: string, today: string): ProfileVisibility {
  return ageOn(birthDate, today) >= PROFILE_PUBLIC_MIN_AGE ? "public" : "only_me";
}

/** 설정 「공개 범위」 시트 선택지. 「팔로워만」 은 팔로우가 생기면 더한다 */
export const PROFILE_VISIBILITY_OPTIONS: readonly {
  value: ProfileVisibility;
  label: string;
  description: string;
}[] = [
  { value: "public", label: "전체 공개", description: "룩북마다 정한 공개 범위대로 보여요" },
  {
    value: "only_me",
    label: "나만 보기",
    description: "룩북 공개 범위와 상관없이 아무에게도 보이지 않아요",
  },
];

/** 설정 「공개 범위」 줄 오른쪽 값. 아직 정하지 않은 빈 값은 남에게 「나만 보기」 로 보이므로 그렇게 적는다 */
export function profileVisibilityLabel(value: ProfileVisibility | null): string {
  return value === "public" ? "전체 공개" : "나만 보기";
}
