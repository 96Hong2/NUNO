-- 판 37: 이번 주 챌린지와 게시물의 챌린지 꼬리표.
-- 챌린지는 운영자가 운영 명령으로 한 주에 하나씩 넣는다. 주는 한국 날짜의 월요일이고, API 가 계산해 넘긴다.
-- 내릴 때는 행을 지우지 않고 removed_at 을 채운다. 꼬리표 게시물의 challenge_id 는 그대로 남아 되살릴 수 있다.
-- 챌린지는 게시물 위에 서 있어 따로 스위치를 두지 않고 피드 스위치(nuno_feed_on)가 함께 연다.
-- nuno_api 는 challenges 에 표 권한이 없다. 아래 함수로만 닿는다.

CREATE TABLE challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  week_start date NOT NULL CONSTRAINT challenges_week_monday CHECK (extract(isodow FROM week_start) = 1),
  -- 카드 첫 줄과 「「<제목>」 챌린지에 올리기」 가 한 줄에 들어가는 길이. 앱 CHALLENGE_TITLE_MAX 와 같다.
  title text NOT NULL CONSTRAINT challenges_title_len CHECK (
    char_length(btrim(title)) BETWEEN 1 AND 20 AND title = btrim(title) AND title !~ '[\r\n]'
  ),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removed_by text,
  CONSTRAINT challenges_removed_check CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);
-- 한 주에 살아 있는 챌린지는 하나다. 내린 줄은 세지 않는다.
CREATE UNIQUE INDEX challenges_week_live ON challenges (week_start) WHERE removed_at IS NULL;
REVOKE ALL ON challenges FROM PUBLIC;

ALTER TABLE posts ADD COLUMN challenge_id uuid REFERENCES challenges (id) ON DELETE SET NULL;
CREATE INDEX posts_challenge ON posts (challenge_id, created_at DESC, id DESC) WHERE challenge_id IS NOT NULL;

-- 보는 사람에게 사진으로 나올 수 있는 그 챌린지의 꼬리표 게시물. 피드(nuno_feed)와 같은 조건이다.
-- 참여 수와 작은 사진 줄이 이 한 곳을 거친다. 어느 역할에도 주지 않는다.
CREATE FUNCTION nuno_challenge_open_posts(p_viewer_id uuid, p_challenge_id uuid)
RETURNS TABLE (post_id uuid, author_id uuid, r2_key text, created_at timestamptz)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT p.id, p.user_id, g.r2_key, p.created_at
  FROM posts p
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE nuno_feed_on()
    AND p.challenge_id = p_challenge_id
    AND p.hidden_at IS NULL
    AND g.hidden_at IS NULL
    AND g.storage_state <> 'deleted'
    AND nuno_post_open(p.user_id, p.visibility, p_viewer_id)
    AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id = p_viewer_id AND h.post_id = p.id);
$$;

-- 그 주의 살아 있는 챌린지. 피드가 닫혔거나 그 주 챌린지가 없으면 행이 없다.
-- joined_count 는 보는 사람에게 열린 꼬리표 게시물을 올린 서로 다른 작성자 수다.
CREATE FUNCTION nuno_current_challenge(p_viewer_id uuid, p_week_start date)
RETURNS TABLE (challenge_id uuid, title text, week_start date, joined_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.title, c.week_start,
    (SELECT count(DISTINCT o.author_id)::int FROM nuno_challenge_open_posts(p_viewer_id, c.id) o)
  FROM challenges c
  WHERE nuno_feed_on() AND c.week_start = p_week_start AND c.removed_at IS NULL;
$$;

-- 챌린지 카드의 작은 사진 줄. 최근 순으로 p_limit 장까지.
CREATE FUNCTION nuno_challenge_posts(p_viewer_id uuid, p_challenge_id uuid, p_limit integer)
RETURNS TABLE (post_id uuid, r2_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT o.post_id, o.r2_key
  FROM nuno_challenge_open_posts(p_viewer_id, p_challenge_id) o
  ORDER BY o.created_at DESC, o.post_id DESC
  LIMIT p_limit;
$$;

-- 「올리기」 에 챌린지 꼬리표를 더한다. 판 34 의 확인 순서는 그대로이고 「내 룩」 뒤, 「하루 상한」 앞에 챌린지를 본다.
-- p_challenge_id 가 그 주(p_week_start)의 살아 있는 챌린지가 아니면 challenge_closed 다.
-- 같은 client_request_id 다시 보내기는 챌린지가 끝난 뒤에도 앞 게시물을 돌려준다.
DROP FUNCTION nuno_create_post(uuid, uuid, text, text, text[], boolean, text, text, timestamptz);
CREATE FUNCTION nuno_create_post(
  p_user_id uuid,
  p_look_id uuid,
  p_title text,
  p_body text,
  p_tags text[],
  p_sponsored boolean,
  p_visibility text,
  p_client_request_id text,
  p_challenge_id uuid,
  p_week_start date,
  p_now timestamptz
) RETURNS TABLE (error_code text, post_id uuid, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_id uuid;
  v_result uuid;
  v_worn jsonb;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    error_code := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT p.id INTO v_id FROM posts p
  WHERE p.user_id = p_user_id AND p.client_request_id = p_client_request_id;
  IF v_id IS NOT NULL THEN
    post_id := v_id;
    created := false;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT nuno_feed_on() THEN
    error_code := 'switch_off';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT l.result_id, nuno_public_worn_items(l.worn_items) INTO v_result, v_worn
  FROM looks l
  JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
  WHERE l.id = p_look_id AND l.user_id = p_user_id
    AND g.hidden_at IS NULL AND g.storage_state <> 'deleted';
  IF v_result IS NULL THEN
    error_code := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_challenge_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM challenges c
    WHERE c.id = p_challenge_id AND c.week_start = p_week_start AND c.removed_at IS NULL
  ) THEN
    error_code := 'challenge_closed';
    RETURN NEXT;
    RETURN;
  END IF;
  IF (
    SELECT count(*) FROM posts p
    WHERE p.user_id = p_user_id
      AND (p.created_at AT TIME ZONE 'Asia/Seoul')::date = (p_now AT TIME ZONE 'Asia/Seoul')::date
  ) >= 20 THEN
    error_code := 'too_many';
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO posts (user_id, result_id, look_id, title, body, tags, sponsored, visibility, worn_items,
    client_request_id, challenge_id, created_at)
  VALUES (p_user_id, v_result, p_look_id, p_title, coalesce(p_body, ''), coalesce(p_tags, '{}'),
    coalesce(p_sponsored, false), p_visibility, v_worn, p_client_request_id, p_challenge_id, p_now)
  RETURNING id INTO v_id;
  post_id := v_id;
  created := true;
  RETURN NEXT;
END;
$$;

-- 운영 명령 「challenge add」. 만든 사람은 실제로 접속한 관리 계정(session_user)이다.
-- 월요일이 아니거나 제목 꼴이 틀리거나 그 주에 살아 있는 챌린지가 있으면 오류가 그대로 난다.
CREATE FUNCTION nuno_ops_add_challenge(p_week_start date, p_title text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO challenges (week_start, title, created_by)
  VALUES (p_week_start, p_title, session_user)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- 운영 명령 「challenge remove」. 살아 있는 줄만 내린다. 내린 줄이 있으면 참이다.
CREATE FUNCTION nuno_ops_remove_challenge(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE challenges SET removed_at = now(), removed_by = session_user
  WHERE id = p_id AND removed_at IS NULL;
  RETURN FOUND;
END;
$$;

-- 운영 명령 「challenge restore」. 내린 줄을 되살린다. 그 주에 살아 있는 다른 챌린지가 있으면 고유 색인 오류다.
CREATE FUNCTION nuno_ops_restore_challenge(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE challenges SET removed_at = NULL, removed_by = NULL
  WHERE id = p_id AND removed_at IS NOT NULL;
  RETURN FOUND;
END;
$$;

REVOKE EXECUTE ON FUNCTION nuno_challenge_open_posts(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_current_challenge(uuid, date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_challenge_posts(uuid, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_create_post(uuid, uuid, text, text, text[], boolean, text, text, uuid, date, timestamptz)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_ops_add_challenge(date, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_ops_remove_challenge(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_ops_restore_challenge(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_current_challenge(uuid, date) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_challenge_posts(uuid, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_create_post(uuid, uuid, text, text, text[], boolean, text, text, uuid, date, timestamptz)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_ops_add_challenge(date, text) TO nuno_ops;
GRANT EXECUTE ON FUNCTION nuno_ops_remove_challenge(uuid) TO nuno_ops;
GRANT EXECUTE ON FUNCTION nuno_ops_restore_challenge(uuid) TO nuno_ops;
