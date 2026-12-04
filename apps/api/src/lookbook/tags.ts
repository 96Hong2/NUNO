// 룩북 태그 받기. 앱 packages/lookbook 의 normalizeLookbookTag 와 같은 규칙이고, 판 0025 의 CHECK 가 마지막으로 막는다.

/** 태그 한 개 글자 수 상한. 판 0025 의 nuno_lookbook_tags_ok 와 같다 */
export const LOOKBOOK_TAG_MAX = 10;
/** 룩북 한 권의 태그 수 상한. 판 0025 와 같다 */
export const LOOKBOOK_TAGS_MAX = 10;

/**
 * 본문의 tags 를 저장 꼴로 바꾼다. 문자열 배열이어야 하고, 앞의 # 와 공백을 빼고, 같은 태그는 한 번만 남긴다.
 * 빈 태그, 상한을 넘는 태그, 개수 초과가 하나라도 있으면 null 이다.
 */
export function lookbookTags(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const tags: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") return null;
    const tag = item.replace(/\s+/gu, "").replace(/^#+/u, "");
    // 글자 수는 DB char_length 와 같게 코드 포인트로 센다.
    if (tag === "" || tag.includes("#") || [...tag].length > LOOKBOOK_TAG_MAX) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags.length <= LOOKBOOK_TAGS_MAX ? tags : null;
}
