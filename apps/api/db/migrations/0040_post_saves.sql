-- 판 40: 게시물 저장(북마크)과 마이 「게시물 저장」 의 두 목록(저장한 게시물, 좋아요한 게시물).
-- 저장은 피드 스위치(nuno_feed_on)를 따른다. 새 스위치는 없다. 수만 내고 누가 저장했는지는 어느 함수도 내지 않는다.
-- 쓰는 함수는 맨 먼저 자기 users 행만 FOR NO KEY UPDATE 로 잠근다(판 32, 34, 36 과 같은 까닭).
-- 저장과 차단이 동시에 들어와도 차단된 사이에 저장이 남지 않게, 저장 함수와 차단 트리거가
-- 두 사용자 쌍 잠금(nuno_follow_pair_lock)을 잡은 뒤 열림을 보거나 지운다.
-- 두 목록은 탐색과 같은 nuno_post_listable(열림 판정에 「이 게시물 숨기기」 빼기를 더한 것)로 거른다.
-- 닫힌 게시물의 줄은 지우지 않고 목록에서만 뺀다. 작성자가 다시 공개하면 다시 보인다.
-- nuno_api 는 post_saves 에 표 권한이 없다. 아래 함수로만 닿는다.

CREATE TABLE post_saves (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX post_saves_recent ON post_saves (user_id, created_at DESC, post_id DESC);
CREATE INDEX post_saves_post ON post_saves (post_id);
REVOKE ALL ON post_saves FROM PUBLIC;

-- 「좋아요」 탭은 내가 누른 시각 최근 순으로 커서를 건다.
CREATE INDEX post_likes_recent ON post_likes (user_id, created_at DESC, post_id DESC);

-- 게시물 저장. 자기 행 잠금, 계정 상태, 스위치, 작성자와 쌍 잠금, 열림 순서다. 내 게시물도 저장한다.
CREATE FUNCTION nuno_save_post(p_user_id uuid, p_post_id uuid, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_author uuid;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF NOT nuno_feed_on() THEN
    RETURN 'switch_off';
  END IF;
  SELECT p.user_id INTO v_author FROM posts p WHERE p.id = p_post_id;
  IF v_author IS NULL THEN
    RETURN 'not_found';
  END IF;
  IF v_author <> p_user_id THEN
    PERFORM nuno_follow_pair_lock(p_user_id, v_author);
  END IF;
  IF NOT nuno_post_visible(p_post_id, p_user_id) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO post_saves (user_id, post_id, created_at) VALUES (p_user_id, p_post_id, p_now)
  ON CONFLICT (user_id, post_id) DO NOTHING;
  IF FOUND THEN
    RETURN 'saved';
  END IF;
  RETURN 'already';
END;
$$;

-- 저장 해제. 게시물이 닫혔어도 내 줄은 지운다.
CREATE FUNCTION nuno_unsave_post(p_user_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM post_saves s WHERE s.user_id = p_user_id AND s.post_id = p_post_id;
  RETURN FOUND;
END;
$$;

-- 게시물마다 저장 수와 내가 저장했는지. 보는 사람에게 열린 게시물만 낸다. 수는 활성 계정의 줄만 센다.
CREATE FUNCTION nuno_post_save_states(p_viewer_id uuid, p_post_ids uuid[])
RETURNS TABLE (post_id uuid, save_count integer, saved boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    p.id,
    (SELECT count(*)::int FROM post_saves s JOIN users u ON u.id = s.user_id
     WHERE s.post_id = p.id AND u.status = 'active'),
    EXISTS (SELECT 1 FROM post_saves s WHERE s.post_id = p.id AND s.user_id = p_viewer_id)
  FROM posts p
  WHERE p.id = ANY (p_post_ids) AND nuno_post_visible(p.id, p_viewer_id);
$$;

-- 「저장」 탭: 내가 저장한 게시물 가운데 지금 나에게 열린 것, 저장한 시각 최근 순.
-- total 은 커서와 상관없이 조건에 맞는 전체 수다. 둘째 쪽에서도 첫 쪽과 같다.
CREATE FUNCTION nuno_saved_posts(
  p_viewer_id uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  nickname text,
  title text,
  r2_key text,
  created_at timestamptz,
  comment_count integer,
  sponsored boolean,
  viewer_follows boolean,
  marked_at timestamptz,
  cursor_at text,
  total integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH marked AS (
    SELECT s.post_id, s.created_at AS marked_at
    FROM post_saves s
    WHERE s.user_id = p_viewer_id AND nuno_post_listable(s.post_id, p_viewer_id)
  )
  SELECT
    p.id,
    p.user_id,
    u.nickname,
    p.title,
    g.r2_key,
    p.created_at,
    nuno_post_comment_count(p.id, p_viewer_id),
    p.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id),
    m.marked_at,
    m.marked_at::text,
    (SELECT count(*)::int FROM marked)
  FROM marked m
  JOIN posts p ON p.id = m.post_id
  JOIN users u ON u.id = p.user_id
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE p_before_at IS NULL OR (m.marked_at, m.post_id) < (p_before_at, p_before_id)
  ORDER BY m.marked_at DESC, m.post_id DESC
  LIMIT p_limit;
$$;

-- 「좋아요」 탭: 내가 좋아요한 게시물 가운데 지금 나에게 열린 것, 누른 시각 최근 순. 꼴과 조건은 nuno_saved_posts 와 같다.
CREATE FUNCTION nuno_liked_posts(
  p_viewer_id uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  nickname text,
  title text,
  r2_key text,
  created_at timestamptz,
  comment_count integer,
  sponsored boolean,
  viewer_follows boolean,
  marked_at timestamptz,
  cursor_at text,
  total integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH marked AS (
    SELECT l.post_id, l.created_at AS marked_at
    FROM post_likes l
    WHERE l.user_id = p_viewer_id AND nuno_post_listable(l.post_id, p_viewer_id)
  )
  SELECT
    p.id,
    p.user_id,
    u.nickname,
    p.title,
    g.r2_key,
    p.created_at,
    nuno_post_comment_count(p.id, p_viewer_id),
    p.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id),
    m.marked_at,
    m.marked_at::text,
    (SELECT count(*)::int FROM marked)
  FROM marked m
  JOIN posts p ON p.id = m.post_id
  JOIN users u ON u.id = p.user_id
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE p_before_at IS NULL OR (m.marked_at, m.post_id) < (p_before_at, p_before_id)
  ORDER BY m.marked_at DESC, m.post_id DESC
  LIMIT p_limit;
$$;

-- 차단 줄이 생기면 두 사람이 서로의 게시물에 둔 저장을 지운다. 차단을 풀어도 되살리지 않는다.
-- 저장 함수와 같은 쌍 잠금을 쥔 뒤 새 스냅숏으로 지우므로, 막 커밋된 저장 줄도 지운다.
CREATE FUNCTION nuno_blocks_drop_saves()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nuno_follow_pair_lock(NEW.blocker_id, NEW.blocked_id);
  DELETE FROM post_saves s USING posts p
  WHERE p.id = s.post_id
    AND ((s.user_id = NEW.blocker_id AND p.user_id = NEW.blocked_id)
      OR (s.user_id = NEW.blocked_id AND p.user_id = NEW.blocker_id));
  RETURN NULL;
END;
$$;

CREATE TRIGGER blocks_drop_saves
AFTER INSERT ON blocks
FOR EACH ROW EXECUTE FUNCTION nuno_blocks_drop_saves();

REVOKE EXECUTE ON FUNCTION nuno_save_post(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unsave_post(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_save_states(uuid, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_saved_posts(uuid, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_liked_posts(uuid, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_blocks_drop_saves() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_save_post(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_unsave_post(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_post_save_states(uuid, uuid[]) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_saved_posts(uuid, timestamptz, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_liked_posts(uuid, timestamptz, uuid, integer) TO nuno_api;
