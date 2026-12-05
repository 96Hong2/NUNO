import { Hono, type Context, type Next } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { UUID } from "../generation/routes.ts";
import type { ResultStore } from "../generation/ports.ts";
import { badRequest, readJsonObject } from "../http/request-body.ts";
import { readPublicProfile } from "./public-profile.ts";

export interface SocialDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 팔로워, 팔로잉 목록 한 번에 주는 줄 수. 앱 `FOLLOW_LIST_LIMIT`(`@nuno/social`)와 같다 */
export const FOLLOW_LIST_LIMIT = 100;
/** 닉네임 묶음 주소가 한 번에 받는 사용자 수. 앱 `NICKNAME_BATCH_LIMIT`(`@nuno/social`)와 같다 */
export const NICKNAME_BATCH_LIMIT = 100;
const QUERY_MAX = 40;

interface ProfileRow {
  nickname: string | null;
  bio: string | null;
  links: string[];
  style_tags: string[];
  follower_count: number;
  following_count: number;
  viewer_follows: boolean;
  follows_viewer: boolean;
}

interface FollowRow {
  user_id: string;
  nickname: string | null;
  follower_count: number;
  viewer_follows: boolean;
  follows_viewer: boolean;
}

const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

/** profile_follow 가 꺼지면 이 주소들은 모두 503 이다 */
export async function profileFollowOn(db: SqlClient): Promise<boolean> {
  const [row] = await db.query<{ enabled: boolean }>(
    "SELECT enabled FROM feature_switches WHERE key = 'profile_follow'",
  );
  return row?.enabled === true;
}

/**
 * 남의 프로필, 팔로우, 팔로워 목록, 공개 프로필 값 올리기. 열림 판정과 쓰기는 판 32 의 함수로만 한다.
 * 닫힌 프로필과 없는 사용자는 같은 404 다. 그림 주소는 결과 서명 주소이고, 화면에 다시 들어올 때마다 다시 받는다.
 */
export function socialRoutes({ db, now, store }: SocialDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const switchOn = async (c: Context<AuthEnv>, next: Next) => {
    if (!(await profileFollowOn(db))) return c.json({ error: "switch_off" }, 503);
    await next();
  };

  // 여러 사용자의 지금 닉네임만 준다(「담은 옷」 출처 글). 열림 판정은 프로필 주소와 같은 nuno_social_profile 이고,
  // 닫힌 사용자, 없는 사용자, 보는 사람 자신, 닉네임이 없는 사용자는 답에서 빠진다. 서명과 룩 질의는 하지 않는다.
  routes.get("/v1/users/nicknames", auth, switchOn, async (c) => {
    const viewer = c.get("userId");
    const raw = c.req.query("ids") ?? "";
    const ids = [...new Set(raw.split(",").map((id) => id.trim().toLowerCase()).filter((id) => id.length > 0))];
    if (ids.length === 0 || ids.length > NICKNAME_BATCH_LIMIT || !ids.every((id) => UUID.test(id))) {
      return badRequest(c, "ids");
    }
    const rows = await db.query<{ user_id: string; nickname: string }>(
      `SELECT ids.id::text AS user_id, p.nickname
       FROM unnest($1::uuid[]) AS ids(id)
       CROSS JOIN LATERAL nuno_social_profile(ids.id, $2) AS p
       WHERE ids.id <> $2 AND p.nickname IS NOT NULL AND btrim(p.nickname) <> ''`,
      [ids, viewer],
    );
    return c.json({ nicknames: Object.fromEntries(rows.map((row) => [row.user_id, row.nickname])) });
  });

  routes.get("/v1/users/:userId/profile", auth, switchOn, async (c) => {
    const owner = c.req.param("userId");
    const viewer = c.get("userId");
    if (!UUID.test(owner)) return notFound(c);
    // 내 프로필은 마이에서 본다. 앱은 isMe 면 마이로 옮긴다.
    if (owner === viewer) return c.json({ userId: owner, isMe: true });
    const [profile] = await db.query<ProfileRow>("SELECT * FROM nuno_social_profile($1, $2)", [
      owner,
      viewer,
    ]);
    if (!profile) return notFound(c);

    const [books, featured, worn] = await Promise.all([
      db.query<{ lookbook_id: string; lookbook_title: string; look_id: string; result_id: string; r2_key: string }>(
        "SELECT lookbook_id, lookbook_title, look_id, result_id, r2_key FROM nuno_visible_lookbook_looks($1, $2)",
        [owner, viewer],
      ),
      db.query<{ result_id: string; r2_key: string }>(
        "SELECT result_id, r2_key FROM nuno_visible_featured_looks($1, $2) ORDER BY slot",
        [owner, viewer],
      ),
      db.query<{ look_id: string; result_id: string; worn_items: unknown[] }>(
        "SELECT look_id, result_id, worn_items FROM nuno_visible_worn_items($1, $2)",
        [owner, viewer],
      ),
    ]);
    const wornByLook = new Map(worn.map((row) => [row.look_id, row.worn_items]));
    // 대표 룩은 같은 결과의 공개 줄 가운데 가장 먼저 저장한 줄의 입은 옷이다(함수가 저장 순으로 준다).
    const wornByResult = new Map<string, unknown[]>();
    for (const row of worn) if (!wornByResult.has(row.result_id)) wornByResult.set(row.result_id, row.worn_items);

    const urls = new Map<string, string>();
    const urlOf = async (key: string) => {
      const known = urls.get(key);
      if (known) return known;
      const { url } = await store.signedUrl(key, now());
      urls.set(key, url);
      return url;
    };

    const lookbooks: {
      lookbookId: string;
      title: string;
      looks: { lookId: string; resultId: string; imageUrl: string; wornItems: unknown[] }[];
    }[] = [];
    for (const row of books) {
      let book = lookbooks.at(-1);
      if (!book || book.lookbookId !== row.lookbook_id) {
        book = { lookbookId: row.lookbook_id, title: row.lookbook_title, looks: [] };
        lookbooks.push(book);
      }
      book.looks.push({
        lookId: row.look_id,
        resultId: row.result_id,
        imageUrl: await urlOf(row.r2_key),
        wornItems: wornByLook.get(row.look_id) ?? [],
      });
    }

    return c.json({
      userId: owner,
      isMe: false,
      nickname: profile.nickname,
      bio: profile.bio,
      links: profile.links,
      styleTags: profile.style_tags,
      followerCount: profile.follower_count,
      followingCount: profile.following_count,
      following: profile.viewer_follows,
      followsMe: profile.follows_viewer,
      featured: await Promise.all(
        featured.map(async (row) => ({
          resultId: row.result_id,
          imageUrl: await urlOf(row.r2_key),
          wornItems: wornByResult.get(row.result_id) ?? [],
        })),
      ),
      lookbooks,
    });
  });

  routes.put("/v1/users/:userId/follow", auth, switchOn, async (c) => {
    const target = c.req.param("userId");
    if (!UUID.test(target)) return notFound(c);
    const [row] = await db.query<{ outcome: string }>("SELECT nuno_follow($1, $2, $3) AS outcome", [
      c.get("userId"),
      target,
      now(),
    ]);
    const outcome = row?.outcome;
    if (outcome === "followed") return c.json({ following: true }, 201);
    if (outcome === "already") return c.json({ following: true });
    if (outcome === "self") return badRequest(c, "self");
    if (outcome === "not_found") return notFound(c);
    if (outcome === "account_inactive") return c.json({ error: "account_inactive" }, 403);
    if (outcome === "switch_off") return c.json({ error: "switch_off" }, 503);
    throw new Error(`nuno_follow 가 모르는 값을 주었다: ${outcome}`);
  });

  routes.delete("/v1/users/:userId/follow", auth, switchOn, async (c) => {
    const target = c.req.param("userId");
    if (UUID.test(target)) await db.query("SELECT nuno_unfollow($1, $2)", [c.get("userId"), target]);
    return c.body(null, 204);
  });

  const list = (kind: "followers" | "following") =>
    async (c: Context<AuthEnv>) => {
      const owner = c.req.param("userId") ?? "";
      const viewer = c.get("userId");
      if (!UUID.test(owner)) return notFound(c);
      // 주인 프로필이 닫혀 있으면 프로필과 같은 404 다.
      const [open] = await db.query("SELECT 1 FROM nuno_social_profile($1, $2)", [owner, viewer]);
      if (!open) return notFound(c);
      const query = (c.req.query("q") ?? "").trim().slice(0, QUERY_MAX);
      const rows = await db.query<FollowRow>(
        "SELECT * FROM nuno_follow_list($1, $2, $3, $4, $5)",
        [owner, viewer, kind, query, FOLLOW_LIST_LIMIT],
      );
      return c.json({
        users: rows.map((row) => ({
          userId: row.user_id,
          nickname: row.nickname,
          followerCount: row.follower_count,
          following: row.viewer_follows,
          followsMe: row.follows_viewer,
          isMe: row.user_id === viewer,
        })),
      });
    };
  routes.get("/v1/users/:userId/followers", auth, switchOn, list("followers"));
  routes.get("/v1/users/:userId/following", auth, switchOn, list("following"));

  routes.put("/v1/me/public-profile", auth, switchOn, async (c) => {
    const value = readPublicProfile(await readJsonObject(c));
    if (!value) return badRequest(c, "invalid_body");
    const [row] = await db.query<{ outcome: string }>(
      "SELECT nuno_set_public_profile($1, $2, $3::text[], $4::text[]) AS outcome",
      [c.get("userId"), value.bio, value.links, value.styleTags],
    );
    if (row?.outcome === "ok") return c.json(value);
    if (row?.outcome === "switch_off") return c.json({ error: "switch_off" }, 503);
    return badRequest(c, "invalid_body");
  });

  return routes;
}
