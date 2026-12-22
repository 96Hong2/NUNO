import {
  listRecentSearches,
  mixRecommended,
  normalizeExploreQuery,
  recordRecentSearch,
  type ExploreItem,
} from "@nuno/feed";
import { lookTitleFromNames } from "@nuno/lookbook";
import { STYLE_TAGS } from "@nuno/profile";
import { apiRequest } from "../adapters/api-client";
import { systemClock } from "../adapters/system-clock";
import { forgetSession, mayReadFeed, sessionToken } from "./account";
import { getDeviceDb } from "./device-db";
import type { PostCard } from "./feed";
import { UNNAMED_USER } from "./safety";

// 하단 탭 「탐색」 과 탐색 검색. 2차 출시 범위이고 로그인했고 피드 스위치가 켜졌을 때만 서버를 부른다.
// 최근 검색은 이 휴대폰에만 둔다. 해시태그 목록은 「내 해시태그」 와 같은 STYLE_TAGS 다.

/** 탐색 칩과 태그 제안의 해시태그 목록(「내 해시태그」 와 같은 목록) */
export const EXPLORE_STYLE_TAGS: readonly string[] = STYLE_TAGS;

/** 「추천」 의 트윈 룩 카드 */
export interface ExploreLook {
  ownerId: string;
  name: string;
  resultId: string;
  imageUrl: string;
  title: string;
}

export type RecommendedItem = ExploreItem<PostCard, ExploreLook>;

export interface ExploreCreator {
  userId: string;
  name: string;
  imageUrl: string;
}

export interface UserFindRow {
  userId: string;
  name: string;
  followerCount: number;
  styleTags: string[];
  following: boolean;
  sharedTags: number;
  latestPost: { postId: string; imageUrl: string } | null;
}

interface CardBody extends Omit<PostCard, "author"> {
  author: { userId: string; nickname: string | null; following: boolean; isMe: boolean };
}

const cardOf = (body: CardBody): PostCard => ({
  ...body,
  author: { ...body.author, name: body.author.nickname ?? UNNAMED_USER },
});

/** 탐색을 부를 수 있으면 세션 토큰, 아니면 null */
async function exploreToken(): Promise<string | null> {
  const token = await sessionToken();
  if (!token || !(await mayReadFeed())) return null;
  return token;
}

async function get<T>(path: string): Promise<T | null> {
  const token = await exploreToken();
  if (!token) return null;
  const result = await apiRequest<T>(path, { token });
  if (result.ok) return result.data;
  if (result.status === 401) await forgetSession();
  return null;
}

export async function loadCreators(): Promise<ExploreCreator[] | null> {
  const body = await get<{ users: { userId: string; nickname: string | null; imageUrl: string }[] }>(
    "/v1/explore/creators",
  );
  return body?.users.map((row) => ({ userId: row.userId, name: row.nickname ?? UNNAMED_USER, imageUrl: row.imageUrl })) ?? null;
}

export interface RecommendedPage {
  items: RecommendedItem[];
  nextCursor: string | null;
}

/**
 * 「추천」 한 쪽. 게시물 둘마다 트윈 룩 하나를 섞는다. 앞 쪽에서 이미 받은 게시물과 룩은 뺀다
 * (순위 목록이라 새 게시물이 들어오면 다음 쪽에 같은 카드가 다시 올 수 있다).
 */
export async function loadRecommended(cursor: string | null, seen: ReadonlySet<string>): Promise<RecommendedPage | null> {
  const body = await get<{
    posts: CardBody[];
    looks: { ownerId: string; nickname: string | null; resultId: string; imageUrl: string; wornNames: string[] }[];
    nextCursor: string | null;
  }>(`/v1/explore/recommended${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  if (!body) return null;
  const posts = body.posts.map(cardOf).filter((post) => !seen.has(`post:${post.postId}`));
  const looks = body.looks
    .map((row) => ({
      ownerId: row.ownerId,
      name: row.nickname ?? UNNAMED_USER,
      resultId: row.resultId,
      imageUrl: row.imageUrl,
      title: lookTitleFromNames(row.wornNames),
    }))
    .filter((look) => !seen.has(`look:${look.resultId}`));
  return { items: mixRecommended(posts, looks), nextCursor: body.nextCursor };
}

/**
 * 「추천」 을 첫 쪽부터 pages 쪽까지 다시 받는다. 상세에서 숨기거나 차단하고 돌아온 화면이 그 카드를 빼면서도
 * 내려 둔 길이를 지키게 한다. 첫 쪽을 못 받으면 null, 뒤 쪽에서 실패하면 거기까지 받은 것과 그 쪽 커서를 준다.
 */
export async function rereadRecommended(pages: number): Promise<RecommendedPage | null> {
  const first = await loadRecommended(null, new Set());
  if (!first) return null;
  const items = [...first.items];
  let cursor = first.nextCursor;
  for (let page = 1; page < pages && cursor; page += 1) {
    const next = await loadRecommended(cursor, new Set(items.map(recommendedKey)));
    if (!next) break;
    items.push(...next.items);
    cursor = next.nextCursor;
  }
  return { items, nextCursor: cursor };
}

/** 카드의 중복 판정 열쇠 */
export function recommendedKey(item: RecommendedItem): string {
  return item.kind === "post" ? `post:${item.post.postId}` : `look:${item.look.resultId}`;
}

export interface PostSearchPage {
  total: number | null;
  posts: PostCard[];
  nextCursor: string | null;
}

/** 「코디」 칸과 검색 「코디」. 칩 태그는 하나라도 맞으면 보인다 */
export async function findPosts(input: { query?: string; tags?: readonly string[]; cursor?: string | null }): Promise<PostSearchPage | null> {
  const params = new URLSearchParams();
  if (input.query) params.set("q", normalizeExploreQuery(input.query));
  if (input.tags && input.tags.length > 0) params.set("tags", input.tags.join(","));
  if (input.cursor) params.set("cursor", input.cursor);
  const body = await get<{ total: number | null; posts: CardBody[]; nextCursor: string | null }>(
    `/v1/explore/posts?${params.toString()}`,
  );
  return body ? { total: body.total, posts: body.posts.map(cardOf), nextCursor: body.nextCursor } : null;
}

/** 「코디」 칸과 검색 「코디」 를 첫 쪽부터 pages 쪽까지 다시 받는다. 받는 꼴은 rereadRecommended 와 같다 */
export async function rereadPosts(
  input: { query?: string; tags?: readonly string[] },
  pages: number,
): Promise<PostSearchPage | null> {
  const first = await findPosts(input);
  if (!first) return null;
  const posts = [...first.posts];
  let cursor = first.nextCursor;
  for (let page = 1; page < pages && cursor; page += 1) {
    const next = await findPosts({ ...input, cursor });
    if (!next) break;
    const known = new Set(posts.map((post) => post.postId));
    posts.push(...next.posts.filter((post) => !known.has(post.postId)));
    cursor = next.nextCursor;
  }
  return { total: first.total, posts, nextCursor: cursor };
}

export interface UserSearch {
  users: UserFindRow[];
  /** 서버가 한 번에 주는 사람 수로 자르기 전 맞는 사람 전체 수 */
  total: number;
}

/** 「유저」 칸, 검색 「유저」 와 제안 줄. similar 는 기기 「내 해시태그」 다 */
export async function findUsers(input: {
  query?: string;
  tag?: string | null;
  similar?: readonly string[] | null;
}): Promise<UserSearch | null> {
  const params = new URLSearchParams();
  if (input.query) params.set("q", normalizeExploreQuery(input.query));
  if (input.tag) params.set("tag", input.tag);
  if (input.similar) params.set("similar", input.similar.join(","));
  const body = await get<{ total: number; users: (Omit<UserFindRow, "name"> & { nickname: string | null })[] }>(
    `/v1/explore/users?${params.toString()}`,
  );
  if (!body) return null;
  return { total: body.total, users: body.users.map(({ nickname, ...row }) => ({ ...row, name: nickname ?? UNNAMED_USER })) };
}

/** 「요즘 많이 쓰는 태그」. 닫혔거나 읽지 못하면 빈 목록 */
export async function loadTrendingTags(): Promise<string[]> {
  return (await get<{ tags: string[] }>("/v1/explore/tags"))?.tags ?? [];
}

export async function loadRecentSearches(): Promise<string[]> {
  const { db } = await getDeviceDb();
  return listRecentSearches(db);
}

export async function saveRecentSearch(query: string): Promise<string[]> {
  const { db } = await getDeviceDb();
  return recordRecentSearch(db, query, systemClock.now().toISOString());
}
