// 「검색」 의 「코디」 묶음 가운데 저장한 룩 찾기.

/** 공백을 모두 빼고 소문자로 바꾼 글. 검색어와 제목을 같은 꼴로 견준다 */
function fold(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/** 제목이나 입은 옷 이름에 검색어가 들어 있는 룩만 남긴다. 공백과 대소문자는 무시한다. 빈 검색어는 아무것도 찾지 않는다 */
export function searchLooks<T extends { title: string; items: readonly { name: string }[] }>(
  looks: readonly T[],
  query: string,
): T[] {
  const needle = fold(query);
  if (needle === "") return [];
  return looks.filter(
    (look) =>
      fold(look.title).includes(needle) ||
      look.items.some((item) => fold(item.name).includes(needle)),
  );
}
