-- 판 38: 알림 목록의 소셜 알림(팔로우, 게시물 댓글, 게시물 좋아요).
-- 알림 줄은 follows, post_comments, post_likes 의 INSERT 트리거가 쓴다. 기존 판의 함수는 고치지 않는다.
-- 자기 글에 자기가 한 행동, 받는 사람에게 닫힌 계정(나만 보기, 정지, 삭제 신청, 차단)의 행동은 줄을 쓰지 않는다.
-- 차단 트리거와 같은 두 사용자 쌍 잠금(nuno_follow_pair_lock)을 잡은 뒤 판정하므로,
-- 차단과 동시에 들어온 행동이 차단 뒤에 커밋돼도 알림 줄이 남지 않는다.
-- 되돌린 팔로우와 좋아요는 DELETE 트리거가, 지운 댓글과 게시물은 외래 키 CASCADE 가 알림 줄을 지운다.
-- 읽을 때 한 번 더 거른다(nuno_social_notifications). nuno_api 는 표에 권한이 없고 이 함수로만 닿는다.

-- 사용자 두 키는 CASCADE 라 계정 삭제 확정이 두 방향 줄을 함께 지운다.
CREATE TABLE social_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('follow', 'comment', 'like')),
  post_id uuid REFERENCES posts (id) ON DELETE CASCADE,
  comment_id uuid REFERENCES post_comments (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  CONSTRAINT social_notifications_not_self CHECK (recipient_id <> actor_id),
  CONSTRAINT social_notifications_shape CHECK (
    (kind = 'follow' AND post_id IS NULL AND comment_id IS NULL)
    OR (kind = 'comment' AND post_id IS NOT NULL AND comment_id IS NOT NULL)
    OR (kind = 'like' AND post_id IS NOT NULL AND comment_id IS NULL)
  )
);
CREATE INDEX social_notifications_recent ON social_notifications (recipient_id, created_at DESC);
CREATE INDEX social_notifications_actor ON social_notifications (actor_id);
CREATE INDEX social_notifications_post ON social_notifications (post_id);
CREATE INDEX social_notifications_comment ON social_notifications (comment_id);
-- 팔로우 하나, 좋아요 하나에 알림 줄은 하나다. 아래 DELETE 트리거는 이 한 줄만 지운다.
CREATE UNIQUE INDEX social_notifications_follow_once ON social_notifications (recipient_id, actor_id)
  WHERE kind = 'follow';
CREATE UNIQUE INDEX social_notifications_like_once ON social_notifications (actor_id, post_id)
  WHERE kind = 'like';
REVOKE ALL ON social_notifications FROM PUBLIC;

-- 한 사람이 받는 사람에게 알림을 남길 수 있는지. 쌍 잠금을 쥔 뒤 새 스냅숏으로 차단을 본다.
-- 같은 트랜잭션이 이미 잠금을 쥐었으면(팔로우, 좋아요 함수) 바로 지나간다.
CREATE FUNCTION nuno_social_notify_allowed(p_actor uuid, p_recipient uuid)
RETURNS boolean
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF p_actor = p_recipient THEN
    RETURN false;
  END IF;
  PERFORM nuno_follow_pair_lock(p_actor, p_recipient);
  RETURN nuno_social_row_visible(p_actor, p_recipient);
END;
$$;

CREATE FUNCTION nuno_notify_follow()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF nuno_social_notify_allowed(NEW.follower_id, NEW.followee_id) THEN
    INSERT INTO social_notifications (recipient_id, actor_id, kind, created_at)
    VALUES (NEW.followee_id, NEW.follower_id, 'follow', NEW.created_at)
    ON CONFLICT (recipient_id, actor_id) WHERE kind = 'follow' DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION nuno_unnotify_follow()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM social_notifications n
  WHERE n.kind = 'follow' AND n.recipient_id = OLD.followee_id AND n.actor_id = OLD.follower_id;
  RETURN NULL;
END;
$$;

CREATE FUNCTION nuno_notify_comment()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT p.user_id INTO v_author FROM posts p WHERE p.id = NEW.post_id;
  IF v_author IS NOT NULL AND NEW.hidden_at IS NULL
    AND nuno_social_notify_allowed(NEW.user_id, v_author) THEN
    INSERT INTO social_notifications (recipient_id, actor_id, kind, post_id, comment_id, created_at)
    VALUES (v_author, NEW.user_id, 'comment', NEW.post_id, NEW.id, NEW.created_at);
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION nuno_notify_like()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT p.user_id INTO v_author FROM posts p WHERE p.id = NEW.post_id;
  IF v_author IS NOT NULL AND nuno_social_notify_allowed(NEW.user_id, v_author) THEN
    INSERT INTO social_notifications (recipient_id, actor_id, kind, post_id, created_at)
    VALUES (v_author, NEW.user_id, 'like', NEW.post_id, NEW.created_at)
    ON CONFLICT (actor_id, post_id) WHERE kind = 'like' DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION nuno_unnotify_like()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM social_notifications n
  WHERE n.kind = 'like' AND n.actor_id = OLD.user_id AND n.post_id = OLD.post_id;
  RETURN NULL;
END;
$$;

-- 차단 줄이 생기면 두 사람 사이 알림을 두 방향 모두 지운다. 차단을 풀어도 되살리지 않는다.
-- 팔로우와 좋아요 알림은 판 32, 36 의 차단 트리거가 줄을 지울 때 DELETE 트리거로도 지워진다.
-- 댓글은 차단으로 지워지지 않으므로 댓글 알림은 이 트리거가 지운다.
CREATE FUNCTION nuno_blocks_drop_notifications()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nuno_follow_pair_lock(NEW.blocker_id, NEW.blocked_id);
  DELETE FROM social_notifications n
  WHERE (n.recipient_id = NEW.blocker_id AND n.actor_id = NEW.blocked_id)
     OR (n.recipient_id = NEW.blocked_id AND n.actor_id = NEW.blocker_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER follows_notify AFTER INSERT ON follows
FOR EACH ROW EXECUTE FUNCTION nuno_notify_follow();
CREATE TRIGGER follows_unnotify AFTER DELETE ON follows
FOR EACH ROW EXECUTE FUNCTION nuno_unnotify_follow();
CREATE TRIGGER post_comments_notify AFTER INSERT ON post_comments
FOR EACH ROW EXECUTE FUNCTION nuno_notify_comment();
CREATE TRIGGER post_likes_notify AFTER INSERT ON post_likes
FOR EACH ROW EXECUTE FUNCTION nuno_notify_like();
CREATE TRIGGER post_likes_unnotify AFTER DELETE ON post_likes
FOR EACH ROW EXECUTE FUNCTION nuno_unnotify_like();
CREATE TRIGGER blocks_drop_notifications AFTER INSERT ON blocks
FOR EACH ROW EXECUTE FUNCTION nuno_blocks_drop_notifications();

-- 받는 사람의 소셜 알림 목록, 최근 순. 피드 스위치가 꺼지면 빈 목록이다.
-- 한 사람이 받는 사람에게 보여야 하고(나중에 나만 보기로 바꾼 계정, 정지, 삭제 신청, 차단을 거른다),
-- 댓글과 좋아요는 게시물이 받는 사람에게 열려 있어야 하며, 댓글은 그 줄이 보여야 한다.
-- 좋아요는 게시물마다 한 줄로 묶는다. 가장 최근 줄의 한 사람과 시각을 쓰고 나머지 사람 수를 others_count 로 준다.
-- 묶음 ID 는 like:<게시물 ID>:<가장 최근 알림 ID> 라 새 좋아요가 오면 바뀐다.
CREATE FUNCTION nuno_social_notifications(
  p_recipient_id uuid, p_since timestamptz, p_until timestamptz, p_limit integer
) RETURNS TABLE (
  id text,
  kind text,
  actor_id uuid,
  actor_name text,
  others_count integer,
  post_id uuid,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH visible AS (
    SELECT n.id, n.kind, n.actor_id, n.post_id, n.created_at
    FROM social_notifications n
    WHERE nuno_feed_on()
      AND n.recipient_id = p_recipient_id
      AND n.created_at > p_since
      AND n.created_at <= p_until
      AND nuno_social_row_visible(n.actor_id, p_recipient_id)
      AND (n.kind = 'follow' OR nuno_post_visible(n.post_id, p_recipient_id))
      AND (n.kind <> 'comment' OR EXISTS (
        SELECT 1 FROM post_comments c
        WHERE c.id = n.comment_id AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_recipient_id)
      ))
  ),
  likes AS (
    SELECT DISTINCT ON (v.post_id)
      v.id, v.actor_id, v.post_id, v.created_at,
      (count(*) OVER (PARTITION BY v.post_id) - 1)::int AS others_count
    FROM visible v
    WHERE v.kind = 'like'
    ORDER BY v.post_id, v.created_at DESC, v.id DESC
  ),
  merged AS (
    SELECT v.id::text AS id, v.kind, v.actor_id, 0 AS others_count, v.post_id, v.created_at
    FROM visible v
    WHERE v.kind <> 'like'
    UNION ALL
    SELECT 'like:' || l.post_id::text || ':' || l.id::text, 'like', l.actor_id, l.others_count, l.post_id, l.created_at
    FROM likes l
  )
  SELECT m.id, m.kind, m.actor_id, u.nickname, m.others_count, m.post_id, m.created_at
  FROM merged m
  JOIN users u ON u.id = m.actor_id
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT p_limit;
$$;

REVOKE EXECUTE ON FUNCTION nuno_social_notify_allowed(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_notify_follow() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unnotify_follow() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_notify_comment() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_notify_like() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unnotify_like() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_blocks_drop_notifications() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_social_notifications(uuid, timestamptz, timestamptz, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_social_notifications(uuid, timestamptz, timestamptz, integer) TO nuno_api;
