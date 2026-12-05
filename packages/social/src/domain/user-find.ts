// 탐색 「유저」 칸과 탐색 검색 「유저」 줄의 순수 규칙.
// 해시태그 목록은 인자로 받는다(이 컨텍스트는 @nuno/profile 에 의존하지 않는다).

import { formatFollowCount } from "./social";

/** 유저 찾기 줄 둘째 줄. 비슷한 사람 보기에서는 겹치는 해시태그 수, 아니면 팔로워 수다 */
export function userFindMeta(row: { followerCount: number; sharedTags: number }, similar: boolean): string {
  return similar ? `겹치는 해시태그 ${Math.max(0, row.sharedTags)}개` : `팔로워 ${formatFollowCount(row.followerCount)}명`;
}

/** 해시태그 칩 순서: 내 해시태그를 앞에(목록 순서), 나머지는 목록 순서. 목록 밖 글자는 뺀다 */
export function orderStyleChips(all: readonly string[], mine: readonly string[]): string[] {
  const own = all.filter((tag) => mine.includes(tag));
  return [...own, ...all.filter((tag) => !mine.includes(tag))];
}

/** 줄의 해시태그 가운데 굵게 보일 것: 켠 칩과 같거나, 검색 글을 품은 것(대소문자 무시) */
export function isMatchedTag(tag: string, filter: { chip: string | null; query: string; similarTo: readonly string[] }): boolean {
  if (filter.chip !== null && tag === filter.chip) return true;
  if (filter.similarTo.includes(tag)) return true;
  const word = filter.query.trim().replace(/^#+/, "").toLowerCase();
  return word.length > 0 && tag.toLowerCase().includes(word);
}

/** 줄에 보일 해시태그: 맞은 것을 앞에 두고 max 개까지, 넘친 수는 「+N」 으로 */
export function visibleTags(
  tags: readonly string[],
  matched: (tag: string) => boolean,
  max = 3,
): { shown: string[]; more: number } {
  const ordered = [...tags.filter(matched), ...tags.filter((tag) => !matched(tag))];
  return { shown: ordered.slice(0, max), more: Math.max(0, ordered.length - max) };
}
