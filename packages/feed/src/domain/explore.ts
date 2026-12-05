// 하단 탭 「탐색」 과 탐색 검색의 순수 규칙과 화면 문구.
// 검색어 상한과 다듬기는 서버 `apps/api/src/explore/explore-input.ts` 와 같다(그 파일의 시험이 비교한다).

export type ExploreTab = "recommended" | "coordi" | "users";
/** 탐색 탭 줄. 처음 켜진 칸은 「추천」 이다 */
export const EXPLORE_TABS: readonly { key: ExploreTab; label: string }[] = [
  { key: "recommended", label: "추천" },
  { key: "coordi", label: "코디" },
  { key: "users", label: "유저" },
];

export function readExploreTab(raw: string | undefined): ExploreTab {
  return EXPLORE_TABS.some((tab) => tab.key === raw) ? (raw as ExploreTab) : "recommended";
}

export const EXPLORE_HEAD_PLACEHOLDER = "코디, 유저 검색";
export const EXPLORE_SEARCH_PLACEHOLDER = "레더 재킷 코디, 교복룩";
export const HOME_SEARCH_PLACEHOLDER = "레더 재킷 코디, 겨울 데일리룩";
export const USER_QUERY_PLACEHOLDER = "유저 이름이나 #해시태그";
export const EXPLORE_CLOSED = "지금은 탐색을 볼 수 없어요";
export const EXPLORE_LOAD_FAILED = "불러오지 못했어요. 다시 시도해 주세요";
export const CREATORS_TITLE = "이번 주 주목받는 유저";
export const TWIN_LOOK_BADGE = "트윈 룩";
export const TWIN_LOOK_SUBTITLE = "트윈이 입은 룩";
export const EMPTY_RECOMMENDED = "아직 올라온 코디가 없어요";
export const EMPTY_COORDI = "조건에 맞는 코디가 없어요";
export const EMPTY_USERS = "조건에 맞는 유저가 없어요";
export const SIMILAR_CHIP = "내 해시태그와 비슷한 사람";
export const SIMILAR_NEEDS_TAGS = "내 해시태그를 고르면 비슷한 사람을 찾아 드려요";
export const PICK_MY_TAGS = "내 해시태그 고르기";
export const RECENT_SEARCH_TITLE = "최근 검색";
export const TRENDING_TAGS_TITLE = "요즘 많이 쓰는 태그";
export const GRID_VIEW = "격자 보기";
export const BIG_VIEW = "크게 보기";
export const RECENT_POST_THUMB = "최근 코디 보기";
export const SUGGEST_USER = "유저";
export const SUGGEST_TAG = "태그";

/** 트윈 룩 한 장 보기 머리 줄. 「리아의 룩」 */
export function twinLookHeader(name: string): string {
  return `${name}의 룩`;
}

/** 「코디」 칸 수 글자. 「코디 18개」 */
export function coordiCountLabel(count: number): string {
  return `코디 ${Math.max(0, count)}개`;
}

/** 검색 결과 없음. 와이어프레임의 체형 문장 대신 다른 말로 찾기를 권한다 */
export function noSearchResultText(query: string): string {
  return `「${query}」 결과가 없어요. 다른 말로 찾아 보세요`;
}

export type ExploreItem<P, L> = { kind: "post"; post: P } | { kind: "look"; look: L };

/**
 * 「추천」 섞기: 게시물 둘마다 트윈 룩 하나. 어느 한쪽이 먼저 떨어지면 남은 쪽을 그대로 잇는다.
 */
export function mixRecommended<P, L>(posts: readonly P[], looks: readonly L[]): ExploreItem<P, L>[] {
  const items: ExploreItem<P, L>[] = [];
  let p = 0;
  let l = 0;
  while (p < posts.length || l < looks.length) {
    for (let n = 0; n < 2 && p < posts.length; n += 1) items.push({ kind: "post", post: posts[p++] as P });
    if (l < looks.length) items.push({ kind: "look", look: looks[l++] as L });
  }
  return items;
}

/**
 * 두 열 쌓기: 카드마다 높이(같은 폭에서의 비율)를 받아, 지금 더 짧은 열에 놓는다. 같으면 왼쪽이다.
 * 돌려주는 값은 카드마다 놓을 열 번호(0 왼쪽, 1 오른쪽)다.
 */
export function placeInColumns(heights: readonly number[]): (0 | 1)[] {
  const columns = [0, 0];
  return heights.map((height) => {
    const column: 0 | 1 = (columns[1] as number) < (columns[0] as number) ? 1 : 0;
    columns[column] = (columns[column] as number) + height;
    return column;
  });
}

/** 검색어 상한. 서버 `EXPLORE_QUERY_MAX` 와 같다 */
export const EXPLORE_QUERY_MAX = 40;
/** 최근 검색 수 */
export const RECENT_SEARCH_MAX = 5;

/** 검색어 다듬기: 앞뒤 빈칸을 지우고 앞의 `#` 을 뗀다. 서버와 같은 글자가 된다 */
export function normalizeExploreQuery(raw: string): string {
  return raw.trim().replace(/^#+/, "").trim();
}

/** 최근 검색 갱신: 찾은 말을 맨 앞에 두고 같은 말은 하나만 남긴다. 빈 말은 무시하고 5개까지 둔다 */
export function pushRecentSearch(list: readonly string[], query: string): string[] {
  const word = query.trim().replace(/\s+/g, " ");
  if (word.length === 0) return [...list];
  return [word, ...list.filter((item) => item !== word)].slice(0, RECENT_SEARCH_MAX);
}

export type SearchResultTab = "posts" | "users";

/** 검색 결과 탭 글자. 「코디 3」, 「유저 2」 */
export function searchResultTabs(counts: { posts: number; users: number }): { key: SearchResultTab; label: string }[] {
  return [
    { key: "posts", label: `코디 ${counts.posts}` },
    { key: "users", label: `유저 ${counts.users}` },
  ];
}

/** 처음 켜질 결과 탭: 결과가 있는 첫 탭(코디, 유저 순). 둘 다 없으면 코디다 */
export function firstResultTab(counts: { posts: number; users: number }): SearchResultTab {
  return counts.posts === 0 && counts.users > 0 ? "users" : "posts";
}

/**
 * 입력 중 태그 제안: 후보 가운데 다듬은 글을 품은 것(대소문자 무시), 후보 순서로 limit 개.
 * 후보는 해시태그 목록과 요즘 많이 쓰는 태그를 합친 것이고 같은 태그는 한 번만 낸다.
 */
export function suggestTags(raw: string, candidates: readonly string[], limit = 3): string[] {
  const word = normalizeExploreQuery(raw).toLowerCase();
  if (word.length === 0) return [];
  return [...new Set(candidates)].filter((tag) => tag.toLowerCase().includes(word)).slice(0, limit);
}
