// 「검색」 의 「코디」 묶음 가운데 「내 코디」 와 추천 코디 이름 찾기.

/** 공백을 모두 빼고 소문자로 바꾼 글. 검색어와 이름을 같은 꼴로 견준다 */
function fold(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/** 이름에 검색어가 들어 있는 코디만 남긴다. 공백과 대소문자는 무시한다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchOutfits<T extends { name: string }>(
  outfits: readonly T[],
  query: string,
): T[] {
  const needle = fold(query);
  if (needle === "") return [];
  return outfits.filter((outfit) => fold(outfit.name).includes(needle));
}
