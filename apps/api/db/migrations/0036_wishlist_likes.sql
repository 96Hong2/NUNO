-- 판 36: 찜(기본 제공 옷, 트윈 마켓 상품)과 좋아요(게시물, 댓글).
-- 찜은 옷장 「담은 옷」 과 다른 목록이다. 찜한 사람 수를 세려고 서버에 둔다. 스위치는 wishlist 이고,
-- 트윈 마켓 상품 찜은 twin_market 도 켜져 있어야 한다.
-- 좋아요는 피드 스위치(nuno_feed_on)를 따른다. 수만 내고 누가 눌렀는지는 어느 함수도 내지 않는다.
-- 쓰는 함수는 맨 먼저 자기 users 행만 FOR NO KEY UPDATE 로 잠근다(판 32, 34 와 같은 까닭).
-- 좋아요와 차단이 동시에 들어와도 차단된 사이에 좋아요가 남지 않게, 좋아요 함수와 차단 트리거가
-- 두 사용자 쌍 잠금(nuno_follow_pair_lock)을 잡은 뒤 열림을 보거나 지운다.
-- nuno_api 는 세 표에 권한이 없다. 아래 함수로만 닿는다.

INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('wishlist', false, '2차 출시 기능', 'migration');

-- sample 키는 앱 SAMPLE_GARMENTS 의 키(w01 꼴), market 키는 market_items.id 다.
-- 마켓 상품은 판매를 내려도 찜 줄을 남긴다. 목록에서 그릴지는 앱이 판매 중 목록으로 정한다.
CREATE TABLE wishlist_items (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item_kind text NOT NULL CHECK (item_kind IN ('sample', 'market')),
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, item_kind, item_key)
);
CREATE INDEX wishlist_items_item ON wishlist_items (item_kind, item_key);
CREATE INDEX wishlist_items_recent ON wishlist_items (user_id, created_at DESC);
REVOKE ALL ON wishlist_items FROM PUBLIC;

CREATE TABLE post_likes (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX post_likes_post ON post_likes (post_id);
REVOKE ALL ON post_likes FROM PUBLIC;

CREATE TABLE comment_likes (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  comment_id uuid NOT NULL REFERENCES post_comments (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, comment_id)
);
CREATE INDEX comment_likes_comment ON comment_likes (comment_id);
REVOKE ALL ON comment_likes FROM PUBLIC;

-- 그 종류의 찜이 열렸는지. 마켓 상품은 트윈 마켓도 켜져 있어야 한다.
CREATE FUNCTION nuno_wish_kind_open(p_kind text)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'wishlist' AND f.enabled)
    AND (p_kind <> 'market' OR EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'twin_market' AND f.enabled));
$$;

-- 찜 하나 넣기. 확인 순서는 자기 행 잠금, 계정 상태, 스위치, 키 꼴, 마켓 상품 있음이다.
CREATE FUNCTION nuno_wish_add(p_user_id uuid, p_kind text, p_key text, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF NOT nuno_wish_kind_open(p_kind) THEN
    RETURN 'switch_off';
  END IF;
  IF p_kind NOT IN ('sample', 'market') OR (p_kind = 'sample' AND p_key !~ '^w[0-9]{2,3}$') THEN
    RETURN 'invalid_item';
  END IF;
  IF p_kind = 'market'
    AND NOT EXISTS (SELECT 1 FROM market_items i WHERE i.id = p_key AND i.on_sale) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO wishlist_items (user_id, item_kind, item_key, created_at)
  VALUES (p_user_id, p_kind, p_key, p_now)
  ON CONFLICT (user_id, item_kind, item_key) DO NOTHING;
  IF FOUND THEN
    RETURN 'wished';
  END IF;
  RETURN 'already';
END;
$$;

-- 입은 옷 시트 「찜 N」. 기본 제공 옷 여러 벌을 한 번에 찜한다. 꼴이 틀린 키가 하나라도 있으면 하나도 넣지 않는다.
CREATE FUNCTION nuno_wish_batch(p_user_id uuid, p_keys text[], p_now timestamptz)
RETURNS TABLE (error_code text, added integer, already integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_keys text[];
  v_added integer;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    error_code := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT nuno_wish_kind_open('sample') THEN
    error_code := 'switch_off';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT array_agg(DISTINCT k) INTO v_keys FROM unnest(p_keys) AS k;
  IF v_keys IS NULL OR cardinality(v_keys) > 20
    OR EXISTS (SELECT 1 FROM unnest(v_keys) AS k WHERE k IS NULL OR k !~ '^w[0-9]{2,3}$') THEN
    error_code := 'invalid_item';
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO wishlist_items (user_id, item_kind, item_key, created_at)
  SELECT p_user_id, 'sample', k, p_now FROM unnest(v_keys) AS k
  ON CONFLICT (user_id, item_kind, item_key) DO NOTHING;
  GET DIAGNOSTICS v_added = ROW_COUNT;
  added := v_added;
  already := cardinality(v_keys) - v_added;
  RETURN NEXT;
END;
$$;

-- 찜 해제. 줄이 없으면 거짓을 돌려줄 뿐 오류가 아니다. 트윈 마켓이 꺼져도 내 줄은 지운다.
CREATE FUNCTION nuno_wish_remove(p_user_id uuid, p_kind text, p_key text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM wishlist_items w WHERE w.user_id = p_user_id AND w.item_kind = p_kind AND w.item_key = p_key;
  RETURN FOUND;
END;
$$;

-- 내 찜 목록, 찜한 시각 최근 순. 트윈 마켓이 꺼졌으면 마켓 상품 줄을 뺀다.
CREATE FUNCTION nuno_wishlist(p_user_id uuid)
RETURNS TABLE (item_kind text, item_key text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT w.item_kind, w.item_key, w.created_at
  FROM wishlist_items w
  WHERE w.user_id = p_user_id AND nuno_wish_kind_open(w.item_kind)
  ORDER BY w.created_at DESC, w.item_kind, w.item_key;
$$;

-- 상품 하나의 찜한 사람 수와 내가 찜했는지. 수는 활성 계정의 줄만 센다.
CREATE FUNCTION nuno_wish_state(p_viewer_id uuid, p_kind text, p_key text)
RETURNS TABLE (wish_count integer, wished boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    (SELECT count(*)::int FROM wishlist_items w JOIN users u ON u.id = w.user_id
     WHERE w.item_kind = p_kind AND w.item_key = p_key AND u.status = 'active'),
    EXISTS (SELECT 1 FROM wishlist_items w
            WHERE w.user_id = p_viewer_id AND w.item_kind = p_kind AND w.item_key = p_key);
$$;

-- 게시물 좋아요. 자기 행 잠금, 계정 상태, 스위치, 작성자와 쌍 잠금, 열림 순서다. 내 게시물에도 누른다.
CREATE FUNCTION nuno_like_post(p_user_id uuid, p_post_id uuid, p_now timestamptz)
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
  INSERT INTO post_likes (user_id, post_id, created_at) VALUES (p_user_id, p_post_id, p_now)
  ON CONFLICT (user_id, post_id) DO NOTHING;
  IF FOUND THEN
    RETURN 'liked';
  END IF;
  RETURN 'already';
END;
$$;

-- 댓글 좋아요. 쌍 잠금은 댓글 작성자와 잡는다. 게시물과 댓글 줄이 모두 보여야 한다.
CREATE FUNCTION nuno_like_comment(p_user_id uuid, p_comment_id uuid, p_now timestamptz)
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
  SELECT c.user_id INTO v_author FROM post_comments c WHERE c.id = p_comment_id;
  IF v_author IS NULL THEN
    RETURN 'not_found';
  END IF;
  IF v_author <> p_user_id THEN
    PERFORM nuno_follow_pair_lock(p_user_id, v_author);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM post_comments c
    WHERE c.id = p_comment_id
      AND nuno_post_visible(c.post_id, p_user_id)
      AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_user_id)
  ) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO comment_likes (user_id, comment_id, created_at) VALUES (p_user_id, p_comment_id, p_now)
  ON CONFLICT (user_id, comment_id) DO NOTHING;
  IF FOUND THEN
    RETURN 'liked';
  END IF;
  RETURN 'already';
END;
$$;

-- 좋아요 끄기. 게시물이 닫혔어도 내 줄은 지운다.
CREATE FUNCTION nuno_unlike_post(p_user_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM post_likes l WHERE l.user_id = p_user_id AND l.post_id = p_post_id;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION nuno_unlike_comment(p_user_id uuid, p_comment_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM comment_likes l WHERE l.user_id = p_user_id AND l.comment_id = p_comment_id;
  RETURN FOUND;
END;
$$;

-- 게시물마다 좋아요 수와 내가 눌렀는지. 보는 사람에게 열린 게시물만 낸다. 수는 활성 계정의 줄만 센다.
CREATE FUNCTION nuno_post_like_states(p_viewer_id uuid, p_post_ids uuid[])
RETURNS TABLE (post_id uuid, like_count integer, liked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    p.id,
    (SELECT count(*)::int FROM post_likes l JOIN users u ON u.id = l.user_id
     WHERE l.post_id = p.id AND u.status = 'active'),
    EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = p_viewer_id)
  FROM posts p
  WHERE p.id = ANY (p_post_ids) AND nuno_post_visible(p.id, p_viewer_id);
$$;

-- 댓글마다 좋아요 수와 내가 눌렀는지. 게시물과 댓글 줄이 모두 보이는 것만 낸다.
CREATE FUNCTION nuno_comment_like_states(p_viewer_id uuid, p_comment_ids uuid[])
RETURNS TABLE (comment_id uuid, like_count integer, liked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    c.id,
    (SELECT count(*)::int FROM comment_likes l JOIN users u ON u.id = l.user_id
     WHERE l.comment_id = c.id AND u.status = 'active'),
    EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = p_viewer_id)
  FROM post_comments c
  WHERE c.id = ANY (p_comment_ids)
    AND nuno_post_visible(c.post_id, p_viewer_id)
    AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_viewer_id);
$$;

-- 차단 줄이 생기면 두 사람이 서로의 게시물과 댓글에 누른 좋아요를 지운다. 차단을 풀어도 되살리지 않는다.
-- 좋아요 함수와 같은 쌍 잠금을 쥔 뒤 새 스냅숏으로 지우므로, 막 커밋된 좋아요 줄도 지운다.
CREATE FUNCTION nuno_blocks_drop_likes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nuno_follow_pair_lock(NEW.blocker_id, NEW.blocked_id);
  DELETE FROM post_likes l USING posts p
  WHERE p.id = l.post_id
    AND ((l.user_id = NEW.blocker_id AND p.user_id = NEW.blocked_id)
      OR (l.user_id = NEW.blocked_id AND p.user_id = NEW.blocker_id));
  DELETE FROM comment_likes l USING post_comments c
  WHERE c.id = l.comment_id
    AND ((l.user_id = NEW.blocker_id AND c.user_id = NEW.blocked_id)
      OR (l.user_id = NEW.blocked_id AND c.user_id = NEW.blocker_id));
  RETURN NULL;
END;
$$;

CREATE TRIGGER blocks_drop_likes
AFTER INSERT ON blocks
FOR EACH ROW EXECUTE FUNCTION nuno_blocks_drop_likes();

REVOKE EXECUTE ON FUNCTION nuno_wish_kind_open(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_wish_add(uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_wish_batch(uuid, text[], timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_wish_remove(uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_wishlist(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_wish_state(uuid, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_like_post(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_like_comment(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unlike_post(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unlike_comment(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_like_states(uuid, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_comment_like_states(uuid, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_blocks_drop_likes() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_wish_add(uuid, text, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_wish_batch(uuid, text[], timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_wish_remove(uuid, text, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_wishlist(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_wish_state(uuid, text, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_like_post(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_like_comment(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_unlike_post(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_unlike_comment(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_post_like_states(uuid, uuid[]) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_comment_like_states(uuid, uuid[]) TO nuno_api;
