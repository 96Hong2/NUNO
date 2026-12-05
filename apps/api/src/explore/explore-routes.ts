import { Hono, type Context, type Next } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import { badRequest } from "../http/request-body.ts";
import { withPostStates } from "../feed/likes.ts";
import { decodeCursor, encodeCursor, feedOn, postCardOf, urlSigner, type CardRow } from "../feed/post-card.ts";
import { PUBLIC_STYLE_TAGS } from "../social/public-profile.ts";
import {
  nextExplorePage,
  readExplorePage,
  readExploreQuery,
  readSimilarTags,
  readStyleTag,
  readStyleTagList,
} from "./explore-input.ts";

export interface ExploreDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 「이번 주 주목받는 유저」 사람 수 */
export const EXPLORE_CREATORS_LIMIT = 10;
/** 「추천」 한 쪽의 게시물 수와 트윈 룩 수. 게시물 둘마다 룩 하나를 섞는다 */
export const EXPLORE_POSTS_PAGE = 20;
export const EXPLORE_LOOKS_PAGE = 10;
/** 「코디」 칸과 검색 「코디」 한 쪽 게시물 수. 앱 `FEED_PAGE_SIZE` 와 같다 */
export const FIND_POSTS_PAGE = 20;
/** 유저 찾기 한 번에 주는 사람 수. 수(total)는 자르기 전 전체 수로 준다 */
export const USER_SEARCH_LIMIT = 50;
/** 「요즘 많이 쓰는 태그」 칩 수와, 칩이 되려면 그 태그를 쓴 서로 다른 작성자 수 */
export const TRENDING_TAGS_LIMIT = 8;
export const TRENDING_TAG_MIN_AUTHORS = 2;

const invalid = (c: Context) => badRequest(c, "invalid_query");

/**
 * 하단 탭 「탐색」 과 탐색 검색. 모두 로그인이 필요하고 피드 스위치가 꺼지면 503 이다.
 * 열림 판정은 판 35 의 함수(게시물은 nuno_post_listable, 사용자는 nuno_social_row_visible)로만 한다.
 */
export function exploreRoutes({ db, now, store }: ExploreDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const switchOn = async (c: Context<AuthEnv>, next: Next) => {
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    await next();
  };

  routes.get("/v1/explore/creators", auth, switchOn, async (c) => {
    const rows = await db.query<{ user_id: string; nickname: string | null; r2_key: string }>(
      "SELECT * FROM nuno_explore_creators($1, $2, $3)",
      [c.get("userId"), now(), EXPLORE_CREATORS_LIMIT],
    );
    const urlOf = urlSigner(store, now);
    return c.json({
      users: await Promise.all(
        rows.map(async (row) => ({ userId: row.user_id, nickname: row.nickname, imageUrl: await urlOf(row.r2_key) })),
      ),
    });
  });

  // 게시물과 룩을 따로 준다. 둘을 섞는 규칙(게시물 둘, 룩 하나)은 앱 `@nuno/feed` 의 mixRecommended 다.
  routes.get("/v1/explore/recommended", auth, switchOn, async (c) => {
    const page = readExplorePage(c.req.query("cursor"));
    if (page === null) return invalid(c);
    const viewer = c.get("userId");
    const [posts, looks] = await Promise.all([
      db.query<CardRow>("SELECT * FROM nuno_explore_posts($1, $2, $3, $4)", [
        viewer,
        now(),
        page * EXPLORE_POSTS_PAGE,
        EXPLORE_POSTS_PAGE,
      ]),
      db.query<{ owner_id: string; nickname: string | null; result_id: string; r2_key: string; worn_names: string[] }>(
        "SELECT * FROM nuno_explore_looks($1, $2, $3)",
        [viewer, page * EXPLORE_LOOKS_PAGE, EXPLORE_LOOKS_PAGE],
      ),
    ]);
    const urlOf = urlSigner(store, now);
    const more = posts.length === EXPLORE_POSTS_PAGE || looks.length === EXPLORE_LOOKS_PAGE;
    return c.json({
      posts: await withPostStates(db, viewer, await Promise.all(posts.map((row) => postCardOf(row, viewer, urlOf)))),
      looks: await Promise.all(
        looks.map(async (row) => ({
          ownerId: row.owner_id,
          nickname: row.nickname,
          resultId: row.result_id,
          imageUrl: await urlOf(row.r2_key),
          wornNames: row.worn_names,
        })),
      ),
      nextCursor: nextExplorePage(page, more),
    });
  });

  routes.get("/v1/explore/posts", auth, switchOn, async (c) => {
    const query = readExploreQuery(c.req.query("q"));
    const tags = readStyleTagList(c.req.query("tags"));
    const cursor = decodeCursor(c.req.query("cursor"));
    if (query === null || tags === null || cursor === "invalid") return invalid(c);
    const viewer = c.get("userId");
    const rows = await db.query<CardRow & { cursor_at: string; total: number }>(
      "SELECT * FROM nuno_find_posts($1, $2, $3::text[], $4::timestamptz, $5, $6)",
      [viewer, query, tags, cursor?.at ?? null, cursor?.id ?? null, FIND_POSTS_PAGE],
    );
    const urlOf = urlSigner(store, now);
    const last = rows.at(-1);
    // 마지막 쪽 너머를 부르면 줄이 없어 수를 모른다. 그때는 수 없이 빈 목록을 준다(앱은 첫 쪽 수를 쓴다).
    return c.json({
      total: rows[0]?.total ?? (cursor ? null : 0),
      posts: await withPostStates(db, viewer, await Promise.all(rows.map((row) => postCardOf(row, viewer, urlOf)))),
      nextCursor: rows.length === FIND_POSTS_PAGE && last ? encodeCursor(last.cursor_at, last.post_id) : null,
    });
  });

  routes.get("/v1/explore/users", auth, switchOn, async (c) => {
    const query = readExploreQuery(c.req.query("q"));
    const tag = readStyleTag(c.req.query("tag"));
    const similar = readSimilarTags(c.req.query("similar"));
    if (query === null || tag === null || similar === null) return invalid(c);
    const viewer = c.get("userId");
    const rows = await db.query<{
      user_id: string;
      nickname: string | null;
      follower_count: number;
      style_tags: string[];
      viewer_follows: boolean;
      shared_count: number;
      latest_post_id: string | null;
      latest_r2_key: string | null;
      total: number;
    }>("SELECT * FROM nuno_find_users($1, $2, $3, $4::text[], $5)", [
      viewer,
      query,
      tag ?? null,
      similar ?? null,
      USER_SEARCH_LIMIT,
    ]);
    const urlOf = urlSigner(store, now);
    return c.json({
      total: rows[0]?.total ?? 0,
      users: await Promise.all(
        rows.map(async (row) => ({
          userId: row.user_id,
          nickname: row.nickname,
          followerCount: row.follower_count,
          styleTags: row.style_tags,
          following: row.viewer_follows,
          sharedTags: row.shared_count,
          latestPost:
            row.latest_post_id && row.latest_r2_key
              ? { postId: row.latest_post_id, imageUrl: await urlOf(row.latest_r2_key) }
              : null,
        })),
      ),
    });
  });

  routes.get("/v1/explore/tags", auth, switchOn, async (c) => {
    const rows = await db.query<{ tag: string }>("SELECT tag FROM nuno_trending_tags($1, $2, $3::text[], $4, $5)", [
      c.get("userId"),
      now(),
      PUBLIC_STYLE_TAGS,
      TRENDING_TAG_MIN_AUTHORS,
      TRENDING_TAGS_LIMIT,
    ]);
    return c.json({ tags: rows.map((row) => row.tag) });
  });

  return routes;
}
