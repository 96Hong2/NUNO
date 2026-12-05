import { Hono, type Context, type Next } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import type { ResultStore } from "../generation/ports.ts";
import { kstWeekStart } from "./challenge-week.ts";
import { feedOn } from "./feed-routes.ts";

export interface ChallengeDeps {
  db: SqlClient;
  now: () => Date;
  store: ResultStore;
}

/** 챌린지 카드의 작은 사진 수. 앱 `CHALLENGE_THUMBS`(`@nuno/feed`)와 같다 */
export const CHALLENGE_THUMBS = 3;

/**
 * 이번 주 챌린지. 주는 한국 날짜의 월요일이고 판 37 의 함수가 열림과 참여 수를 정한다.
 * 그 주 챌린지가 없으면 200 과 null 이다. 피드 스위치가 꺼졌으면 503 이다.
 */
export function challengeRoutes({ db, now, store }: ChallengeDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();
  const auth = requireUser(db, now);
  const switchOn = async (c: Context<AuthEnv>, next: Next) => {
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    await next();
  };

  routes.get("/v1/challenges/current", auth, switchOn, async (c) => {
    const viewer = c.get("userId");
    const at = now();
    const [row] = await db.query<{
      challenge_id: string;
      title: string;
      week_start: string;
      joined_count: number;
    }>("SELECT challenge_id, title, week_start::text AS week_start, joined_count FROM nuno_current_challenge($1, $2::date)", [
      viewer,
      kstWeekStart(at),
    ]);
    if (!row) return c.json({ challenge: null });
    const posts = await db.query<{ post_id: string; r2_key: string }>(
      "SELECT * FROM nuno_challenge_posts($1, $2, $3)",
      [viewer, row.challenge_id, CHALLENGE_THUMBS],
    );
    return c.json({
      challenge: {
        challengeId: row.challenge_id,
        title: row.title,
        weekStart: row.week_start,
        joinedCount: row.joined_count,
        posts: await Promise.all(
          posts.map(async (post) => ({
            postId: post.post_id,
            imageUrl: (await store.signedUrl(post.r2_key, at)).url,
          })),
        ),
      },
    });
  });

  return routes;
}
