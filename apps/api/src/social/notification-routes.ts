import { Hono } from "hono";
import { requireUser, type AuthEnv } from "../account/require-user.ts";
import type { SqlClient } from "../db/sql-client.ts";
import { feedOn } from "../feed/post-card.ts";
import { NOTIFICATION_DAYS, NOTIFICATION_LIMIT } from "../generation/notification-routes.ts";

export interface SocialNotificationDeps {
  db: SqlClient;
  now: () => Date;
}

interface SocialNotificationRow {
  id: string;
  kind: "follow" | "comment" | "like";
  actor_id: string;
  actor_name: string | null;
  others_count: number;
  post_id: string | null;
  created_at: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 소셜 알림 목록(팔로우, 게시물 댓글, 게시물 좋아요). 줄은 판 38 트리거가 쓰고, 거르기와 좋아요 묶기는
 * nuno_social_notifications 가 한다. 기간과 상한은 생성 알림 목록과 같다. 피드 스위치가 꺼지면 503 이다.
 */
export function socialNotificationRoutes({ db, now }: SocialNotificationDeps): Hono<AuthEnv> {
  const routes = new Hono<AuthEnv>();

  routes.get("/v1/social-notifications", requireUser(db, now), async (c) => {
    if (!(await feedOn(db))) return c.json({ error: "switch_off" }, 503);
    const at = now();
    const since = new Date(at.getTime() - NOTIFICATION_DAYS * DAY_MS);
    const rows = await db.query<SocialNotificationRow>(
      `SELECT id, kind, actor_id, actor_name, others_count, post_id, created_at
       FROM nuno_social_notifications($1, $2, $3, $4)`,
      [c.get("userId"), since, at, NOTIFICATION_LIMIT],
    );
    return c.json({
      notifications: rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        actorId: row.actor_id,
        actorName: row.actor_name,
        othersCount: row.others_count,
        postId: row.post_id,
        createdAt: row.created_at.toISOString(),
      })),
    });
  });

  return routes;
}
