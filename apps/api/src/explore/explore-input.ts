// 탐색 주소의 검색어, 해시태그, 쪽 번호 검사. 앱 `@nuno/feed` 의 검색어 다듬기와 같은 규칙이다.
// 해시태그 목록은 공개 프로필 검사와 같은 `PUBLIC_STYLE_TAGS` 하나를 쓴다(그 파일의 시험이 @nuno/profile 과 비교한다).

import { PUBLIC_STYLE_TAGS, PUBLIC_STYLE_TAGS_MAX } from "../social/public-profile.ts";

/** 검색어 상한. 앱 `EXPLORE_QUERY_MAX` 와 같다 */
export const EXPLORE_QUERY_MAX = 40;
/** 「추천」 쪽 번호 상한. 순위 목록을 끝없이 건너뛰지 않게 막는다 */
export const EXPLORE_PAGE_MAX = 50;

const length = (value: string) => Array.from(value).length;

/**
 * 검색어. 앞뒤 빈칸을 지우고 앞의 `#` 을 뗀다. 없으면 빈 글자, 40자를 넘으면 null(400)이다.
 * 글자 수는 다듬기 전 글자로 센다. 앱은 입력 칸에서 40자까지만 받는다.
 */
export function readExploreQuery(raw: string | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (length(trimmed) > EXPLORE_QUERY_MAX) return null;
  return trimmed.replace(/^#+/, "").trim();
}

/** 해시태그 하나. 목록 밖이면 null */
export function readStyleTag(raw: string | undefined): string | null | undefined {
  if (raw === undefined || raw === "") return undefined;
  return PUBLIC_STYLE_TAGS.includes(raw) ? raw : null;
}

/** 쉼표로 나눈 해시태그 목록. 없으면 빈 목록, 목록 밖 태그가 있거나 max 개를 넘으면 null */
export function readStyleTagList(raw: string | undefined, max: number = PUBLIC_STYLE_TAGS.length): string[] | null {
  if (raw === undefined || raw === "") return [];
  const tags = [...new Set(raw.split(","))];
  if (tags.length > max || !tags.every((tag) => PUBLIC_STYLE_TAGS.includes(tag))) return null;
  return tags;
}

/** 「내 해시태그와 비슷한 사람」 의 기준 해시태그(기기 「내 해시태그」). 프로필 해시태그 상한과 같다 */
export function readSimilarTags(raw: string | undefined): string[] | null | undefined {
  if (raw === undefined) return undefined;
  return readStyleTagList(raw, PUBLIC_STYLE_TAGS_MAX);
}

/** 「추천」 쪽 번호. 없으면 0, 숫자가 아니거나 상한을 넘으면 null */
export function readExplorePage(raw: string | undefined): number | null {
  if (raw === undefined || raw === "") return 0;
  if (!/^\d{1,3}$/.test(raw)) return null;
  const page = Number(raw);
  return page <= EXPLORE_PAGE_MAX ? page : null;
}

/** 「추천」 다음 쪽 번호. 이 쪽이 덜 찼거나 상한 쪽이면 null 이다(그 너머는 400 이라 앱이 더 부르지 않게 한다) */
export function nextExplorePage(page: number, full: boolean): string | null {
  return full && page < EXPLORE_PAGE_MAX ? String(page + 1) : null;
}
