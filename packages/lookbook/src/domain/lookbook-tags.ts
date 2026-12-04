// 룩북 태그와 룩북 찾기. 태그는 # 없이 저장하고 화면에서 # 를 붙인다. 「모든 룩」 은 태그가 없다.

/** 태그 한 개의 글자 수 상한. 서버 판 0025 와 apps/api 룩북 주소가 같은 값을 쓴다 */
export const LOOKBOOK_TAG_MAX = 10;
/** 룩북 한 권에 붙이는 태그 수 상한. 서버 판 0025 의 CHECK 와 같다 */
export const LOOKBOOK_TAGS_MAX = 10;

/** 「룩북 편집」 시트의 「추천 태그」 후보. 이미 붙인 태그는 빼고 앞에서 넷을 보인다 */
const SUGGESTED_TAGS = ["데이트", "미니멀", "러블리", "캐주얼", "출근", "여행", "겨울", "여름"];
const SUGGESTED_SHOWN = 4;

/** 태그 글자 수는 서버 char_length 와 같게 코드 포인트로 센다 */
const lengthOf = (text: string) => [...text].length;

/**
 * 적은 태그를 저장 꼴로 바꾼다. 앞의 # 와 모든 공백을 뺀다. 비거나 상한을 넘으면 null 이다.
 */
export function normalizeLookbookTag(raw: string): string | null {
  const tag = raw.replace(/\s+/gu, "").replace(/^#+/u, "");
  if (tag === "" || tag.includes("#")) return null;
  return lengthOf(tag) <= LOOKBOOK_TAG_MAX ? tag : null;
}

/** 「태그 추가」 결과. 붙이지 못하면 tags 는 그대로이고 error 에 알림 글이 있다 */
export interface TagAddResult {
  tags: string[];
  error: string | null;
}

/**
 * 「태그 추가」 칸이나 「추천 태그」 칩으로 태그를 붙인다. 「#겨울#출근」 처럼 # 로 이어 적으면 태그 여럿으로 붙인다.
 * 하나라도 붙일 수 없으면 아무것도 붙이지 않고 알림 글을 준다. 이미 붙인 태그는 건너뛴다.
 */
export function addLookbookTag(tags: readonly string[], raw: string): TagAddResult {
  const unchanged = (error: string): TagAddResult => ({ tags: [...tags], error });
  const parts = raw
    .split("#")
    .map((part) => part.replace(/\s+/gu, ""))
    .filter((part) => part !== "");
  if (parts.length === 0) return unchanged("태그를 입력해 주세요");
  if (parts.some((part) => lengthOf(part) > LOOKBOOK_TAG_MAX)) {
    return unchanged(`태그는 ${LOOKBOOK_TAG_MAX}자까지 입력할 수 있어요`);
  }
  const next = [...tags];
  for (const part of parts) if (!next.includes(part)) next.push(part);
  if (next.length === tags.length) return unchanged("이미 추가한 태그예요");
  if (next.length > LOOKBOOK_TAGS_MAX) {
    return unchanged(`태그는 ${LOOKBOOK_TAGS_MAX}개까지 추가할 수 있어요`);
  }
  return { tags: next, error: null };
}

/** 「추천 태그」 칩. 이미 붙인 태그는 뺀다 */
export function suggestedLookbookTags(tags: readonly string[]): string[] {
  return SUGGESTED_TAGS.filter((tag) => !tags.includes(tag)).slice(0, SUGGESTED_SHOWN);
}

/** 이름 칸 오른쪽 글자 수(「6/12」) */
export function titleCounter(title: string, max: number): string {
  return `${lengthOf(title)}/${max}`;
}

/** 책장 태그 필터 칩: 룩북에 쓰인 태그를 책장 순서대로 한 번씩. 없으면 칩 줄을 숨긴다 */
export function shelfTagFilters(books: readonly { tags: readonly string[] }[]): string[] {
  const seen: string[] = [];
  for (const book of books) for (const tag of book.tags) if (!seen.includes(tag)) seen.push(tag);
  return seen;
}

/** 칩으로 고른 태그가 붙은 룩북만. tag 가 null 이면 「전체」 다 */
export function filterBooksByTag<T extends { tags: readonly string[] }>(
  books: readonly T[],
  tag: string | null,
): T[] {
  return tag === null ? [...books] : books.filter((book) => book.tags.includes(tag));
}

/**
 * 「검색」 의 「룩북」 묶음. 검색어 앞의 # 를 떼고, 룩북 이름이나 태그에 그 글이 들어 있으면 맞는다.
 * 영문은 대소문자를 가리지 않는다. 공백만 있는 검색어는 아무것도 맞지 않는다.
 */
export function searchLookbooks<T extends { title: string; tags: readonly string[] }>(
  books: readonly T[],
  query: string,
): T[] {
  const q = query.trim().replace(/^#+/u, "").trim().toLowerCase();
  if (q === "") return [];
  const squeezed = q.replace(/\s+/gu, "");
  return books.filter(
    (book) =>
      book.title.toLowerCase().includes(q) ||
      book.tags.some((tag) => tag.toLowerCase().includes(squeezed)),
  );
}
