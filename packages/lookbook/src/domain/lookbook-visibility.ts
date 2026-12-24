// 룩북 공개 범위와 대표 룩: 화면 글자, 알림 문구, 공개 범위 시트와 「대표 룩 고르기」 시트의 판정.

/** 룩북 공개 범위. 서버 `lookbooks.visibility` 와 같은 값이다 */
export type LookbookVisibility = "public" | "partial" | "private";

/** 공개 범위 알약과 시트 선택지 글자 */
export const VISIBILITY_LABEL: Record<LookbookVisibility, string> = {
  public: "전체 공개",
  partial: "일부 공개",
  private: "비공개",
};

/** 공개 범위 시트 선택지. 위에서부터 이 순서다 */
export const VISIBILITY_OPTIONS: readonly {
  value: LookbookVisibility;
  label: string;
  description: string;
}[] = [
  { value: "public", label: "전체 공개", description: "이 룩북의 모든 룩을 내 프로필에 보여요" },
  { value: "partial", label: "일부 공개", description: "고른 룩만 내 프로필에 보여요" },
  { value: "private", label: "비공개", description: "나만 봐요" },
];

/** 대표 룩 수 상한. 등급 기능 전이라 가입 등급의 값이고 서버 `FEATURED_LOOKS_MAX` 와 같다 */
export const FEATURED_LOOKS_MAX = 3;

export const SAVE_FAILED_MESSAGE = "저장하지 못했어요. 다시 시도해 주세요";
export const ACCOUNT_ONLY_ME_NOTICE = "계정 공개 범위가 나만 보기라 지금은 아무에게도 보이지 않아요";
export const PRIVATE_LOOK_MESSAGE = "비공개 룩이에요. 공개하면 대표 룩에 추가할 수 있어요";
export const NOT_IN_LOOKBOOK_MESSAGE = "룩북에 담은 룩만 공개할 수 있어요";
export const UNDO_RESET_NOTICE = "공개와 대표 룩은 다시 설정해 주세요";
export const FEATURED_STAGE_EMPTY = "아직 대표 룩이 없어요";
/** 대표 룩만 읽지 못했을 때 무대 자리의 안내 줄 */
export const FEATURED_LOAD_FAILED = "대표 룩을 불러오지 못했어요";
export const FEATURED_STAGE_GUIDE = "내 프로필에 먼저 보이는 룩이에요";

/** 끝 글자에 받침이 있는지. 끝의 기호는 건너뛰고 숫자는 읽는 소리로 본다. 한글과 숫자가 아니면 받침 없음이다 */
function endsWithFinal(word: string): boolean {
  const last = word.replace(/[^가-힣0-9]+$/u, "").at(-1) ?? "";
  if (/[0-9]/.test(last)) return /[013678]/.test(last);
  const code = last.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}

const unfeaturedSuffix = (count: number) =>
  count > 0 ? `. 대표 룩에서도 ${count}개 해제했어요` : "";

/** 공개 범위 저장 알림. 일부 공개는 공개한 룩 수, 나머지는 바꾼 범위를 말한다. 뺀 대표 룩이 있으면 끝에 붙인다 */
export function visibilitySavedMessage(
  title: string,
  visibility: LookbookVisibility,
  publicCount: number,
  unfeatured: number,
): string {
  const head =
    visibility === "partial"
      ? `「${title}」에서 룩 ${publicCount}개를 공개했어요`
      : `「${title}」${endsWithFinal(title) ? "을" : "를"} ${VISIBILITY_LABEL[visibility]}로 바꿨어요`;
  return head + unfeaturedSuffix(unfeatured);
}

export interface PartialPickState {
  /** 「공개할 룩 N / M」 */
  counter: string;
  /** 고정 버튼 글자. 고르기 전에는 회색 「공개할 룩을 골라 주세요」 */
  button: string;
  enabled: boolean;
  /** 「전체 선택」, 모두 골랐으면 「전체 선택 해제」 */
  selectAll: string;
  allPicked: boolean;
}

/** 공개 범위 시트 「일부 공개」 룩 칸의 상태 */
export function partialPickState(picked: number, total: number): PartialPickState {
  const allPicked = total > 0 && picked === total;
  return {
    counter: `공개할 룩 ${picked} / ${total}`,
    button: picked === 0 ? "공개할 룩을 골라 주세요" : `고른 ${picked}개 공개하기`,
    enabled: picked > 0,
    selectAll: allPicked ? "전체 선택 해제" : "전체 선택",
    allPicked,
  };
}

/** 크게 보기 「이 룩 비공개」/「이 룩 공개 중」 칩을 누른 뒤 알림 */
export function lookPublicMessage(on: boolean, unfeatured: number): string {
  if (on) return "이 룩을 내 프로필에 보여요";
  return unfeatured > 0 ? "이 룩은 나만 봐요. 대표 룩에서도 해제했어요" : "이 룩은 나만 봐요";
}

/** 「공개하기」 뒤 대표 룩에 넣었을 때 알림 */
export function publishedAndFeaturedMessage(title: string): string {
  return `「${title}」에서 이 룩을 공개하고 대표 룩에 추가했어요`;
}

/** 「룩북에 추가」 시트 안내 끝 줄 */
export function moveFollowsMessage(title: string): string {
  return `옮긴 룩은 「${title}」의 공개 범위를 따라요`;
}

/** 대표 룩 수 상한을 넘겨 누를 때 알림 */
export function featuredLimitMessage(max: number): string {
  return `지금 등급에서는 대표 룩을 ${max}개까지 추가할 수 있어요`;
}

/** 무대 맨 위 「대표 룩 N / 3」 */
export function featuredCountLabel(count: number, max: number): string {
  return `대표 룩 ${count} / ${max}`;
}

/** 「대표 룩 고르기」 시트 제목 아래 줄 */
export function featuredPickerGuide(count: number, max: number): string {
  return `${count} / ${max}. 고른 순서대로 내 프로필 맨 위에 보여요`;
}

export type FeaturedToggle =
  | { kind: "picked"; picked: string[] }
  | { kind: "limit"; picked: string[] }
  | { kind: "private"; picked: string[] };

/**
 * 「대표 룩 고르기」 시트에서 룩 한 칸을 눌렀을 때. 고른 칸은 빠지고 뒤 번호가 당겨진다.
 * 비공개 룩은 고르지 않고 private, 상한에 닿았으면 limit 이다. picked 는 고른 순서대로의 결과 ID 다.
 */
export function toggleFeaturedPick(
  picked: readonly string[],
  id: string,
  isPublic: boolean,
  max: number,
): FeaturedToggle {
  if (picked.includes(id)) return { kind: "picked", picked: picked.filter((item) => item !== id) };
  if (!isPublic) return { kind: "private", picked: [...picked] };
  if (picked.length >= max) return { kind: "limit", picked: [...picked] };
  return { kind: "picked", picked: [...picked, id] };
}
