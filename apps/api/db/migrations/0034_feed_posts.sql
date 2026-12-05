-- 판 34: 홈 피드, 게시물, 댓글, 게시물 숨김, 게시물과 댓글 신고.
-- 게시물은 룩북에 저장한 완성 룩(서버 결과) 한 장과 글이다. 남에게 열리는 조건은 nuno_post_visible 한 곳이고,
-- 피드와 얼굴 줄은 같은 조건을 줄마다 건다. 피드 스위치는 feed_posts 와 프로필이 열리는 두 스위치(profile_follow,
-- lookbook_visibility)가 모두 켜졌을 때만 열린다. 그래서 피드에 게시물이 보이면 작성자 프로필도 열린다.
-- 쓰는 함수는 맨 먼저 자기 users 행만 FOR NO KEY UPDATE 로 잠근다(판 32 와 같은 까닭).
-- nuno_api 는 posts, post_comments, hidden_posts 에 표 권한이 없다. 아래 함수로만 닿는다.

INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('feed_posts', false, '2차 출시 기능', 'migration');

-- 두 사용자 외래 키와 결과 외래 키는 CASCADE 라 계정 삭제 확정과 결과 지우기가 게시물을 함께 지운다.
-- 룩북 줄은 지워져도 게시물은 결과를 가리키므로 남긴다.
CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  result_id uuid NOT NULL,
  look_id uuid REFERENCES looks (id) ON DELETE SET NULL,
  title text NOT NULL CONSTRAINT posts_title_len CHECK (char_length(title) BETWEEN 1 AND 40),
  body text NOT NULL DEFAULT '' CONSTRAINT posts_body_len CHECK (char_length(body) <= 300),
  tags text[] NOT NULL DEFAULT '{}' CONSTRAINT posts_tags_max CHECK (cardinality(tags) <= 5),
  sponsored boolean NOT NULL DEFAULT false,
  visibility text NOT NULL CHECK (visibility IN ('public', 'followers', 'only_me')),
  -- 그 룩 줄의 입은 옷을 남에게 줄 꼴로 다듬은 사본. 주인이 직접 넣은 옷의 ID 는 없다.
  worn_items jsonb NOT NULL DEFAULT '[]',
  client_request_id text NOT NULL CHECK (char_length(client_request_id) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL,
  hidden_at timestamptz,
  hidden_reason text CHECK (hidden_reason IN ('report')),
  CONSTRAINT posts_hidden_check CHECK ((hidden_at IS NULL) = (hidden_reason IS NULL)),
  FOREIGN KEY (user_id, result_id) REFERENCES generation_results (user_id, id) ON DELETE CASCADE,
  UNIQUE (user_id, client_request_id)
);
CREATE INDEX posts_feed ON posts (created_at DESC, id DESC) WHERE hidden_at IS NULL;
CREATE INDEX posts_user ON posts (user_id, created_at DESC);
CREATE INDEX posts_result ON posts (user_id, result_id);
CREATE INDEX posts_look ON posts (look_id);
REVOKE ALL ON posts FROM PUBLIC;

CREATE TABLE post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body text NOT NULL CONSTRAINT post_comments_body_len CHECK (char_length(body) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL,
  hidden_at timestamptz,
  -- report: 바로 숨기는 사유의 신고, owner: 게시물 작성자가 「숨기기」 를 눌렀다.
  hidden_reason text CHECK (hidden_reason IN ('report', 'owner')),
  CONSTRAINT post_comments_hidden_check CHECK ((hidden_at IS NULL) = (hidden_reason IS NULL))
);
CREATE INDEX post_comments_post ON post_comments (post_id, created_at DESC);
CREATE INDEX post_comments_user ON post_comments (user_id, created_at DESC);
REVOKE ALL ON post_comments FROM PUBLIC;

-- 「이 게시물 숨기기」. 숨긴 사람 피드에서만 빠진다.
CREATE TABLE hidden_posts (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX hidden_posts_post ON hidden_posts (post_id);
REVOKE ALL ON hidden_posts FROM PUBLIC;

-- 신고 대상 둘을 더한다. 종류마다 알맞은 대상 칸 하나만 채운다(대상이 지워지면 SET NULL 로 비어도 된다).
ALTER TABLE reports
  ADD COLUMN target_post_id uuid REFERENCES posts (id) ON DELETE SET NULL,
  ADD COLUMN target_comment_id uuid REFERENCES post_comments (id) ON DELETE SET NULL;
ALTER TABLE reports DROP CONSTRAINT reports_target_kind_check;
ALTER TABLE reports
  ADD CONSTRAINT reports_target_kind_check
    CHECK (target_kind IN ('generation_result', 'post', 'comment')),
  ADD CONSTRAINT reports_target_column_check CHECK (
    (target_kind = 'generation_result' AND target_post_id IS NULL AND target_comment_id IS NULL)
    OR (target_kind = 'post' AND target_result_id IS NULL AND target_comment_id IS NULL)
    OR (target_kind = 'comment' AND target_result_id IS NULL AND target_post_id IS NULL)
  ),
  ADD CONSTRAINT reports_post_once UNIQUE (reporter_id, target_kind, target_post_id),
  ADD CONSTRAINT reports_comment_once UNIQUE (reporter_id, target_kind, target_comment_id);
CREATE INDEX reports_target_post ON reports (target_post_id);
CREATE INDEX reports_target_comment ON reports (target_comment_id);

-- 피드가 열렸는지. 프로필이 열리는 두 스위치를 함께 본다.
CREATE FUNCTION nuno_feed_on()
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'feed_posts' AND f.enabled)
    AND nuno_profile_follow_on()
    AND nuno_lookbook_visibility_on();
$$;

-- 작성자와 게시물 공개 범위만으로 본 열림. 게시물과 결과의 숨김, 스위치는 부르는 쪽이 함께 건다.
-- 작성자 자신에게는 늘 열린다. 남에게는 작성자 계정이 열려 있고(nuno_social_row_visible: 전체 공개, 활성, 차단 없음)
-- 게시물 공개 범위가 맞아야 한다.
CREATE FUNCTION nuno_post_open(p_author_id uuid, p_visibility text, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT p_author_id = p_viewer_id OR (
    nuno_social_row_visible(p_author_id, p_viewer_id)
    AND (
      p_visibility = 'public'
      OR (p_visibility = 'followers' AND EXISTS (
        SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p_author_id
      ))
    )
  );
$$;

-- 게시물 하나가 보는 사람에게 열리는지. 닫힌 게시물과 없는 게시물은 똑같이 거짓이다.
CREATE FUNCTION nuno_post_visible(p_post_id uuid, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT nuno_feed_on() AND EXISTS (
    SELECT 1
    FROM posts p
    JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
    WHERE p.id = p_post_id
      AND p.hidden_at IS NULL
      AND g.hidden_at IS NULL
      AND g.storage_state <> 'deleted'
      AND nuno_post_open(p.user_id, p.visibility, p_viewer_id)
  );
$$;

-- 댓글 한 줄이 보는 사람에게 보이는지(게시물이 열려 있는지는 부르는 쪽이 본다).
CREATE FUNCTION nuno_comment_row_visible(p_comment_user uuid, p_hidden_at timestamptz, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT p_hidden_at IS NULL AND nuno_social_row_visible(p_comment_user, p_viewer_id);
$$;

-- 보는 사람에게 보이는 댓글 수. 댓글 목록과 같은 조건으로 센다.
CREATE FUNCTION nuno_post_comment_count(p_post_id uuid, p_viewer_id uuid)
RETURNS integer
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT count(*)::int FROM post_comments c
  WHERE c.post_id = p_post_id AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_viewer_id);
$$;

-- 룩 줄의 입은 옷을 남에게 줄 꼴로 다듬는다. 판 32 nuno_visible_worn_items 와 같은 규칙이다.
-- 견본 옷(`s:`)만 ID 를 남기고, 주인이 직접 넣은 옷은 ID 없이 direct 로 낸다.
CREATE FUNCTION nuno_public_worn_items(p_items jsonb)
RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce((
    SELECT jsonb_agg(jsonb_build_object(
        'id', CASE WHEN e ->> 'id' LIKE 's:%' THEN left(e ->> 'id', 100) END,
        'name', left(e ->> 'name', 100),
        'category', CASE WHEN jsonb_typeof(e -> 'category') = 'string'
          THEN left(e ->> 'category', 40) END,
        'direct', NOT coalesce(e ->> 'id', '') LIKE 's:%'
      ) ORDER BY t.ord)
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]'::jsonb END)
      WITH ORDINALITY AS t (e, ord)
    WHERE jsonb_typeof(e) = 'object' AND jsonb_typeof(e -> 'name') = 'string'
  ), '[]'::jsonb);
$$;

-- 「올리기」. 확인 순서는 자기 행 잠금, 계정 상태, 같은 요청 다시 보내기, 스위치, 내 룩, 하루 상한이다.
-- 같은 client_request_id 는 상한과 스위치보다 먼저 앞 게시물을 돌려준다(망 오류로 다시 보낸 요청).
-- 내 룩이 아니거나, 결과가 숨겨지거나 지워졌으면 not_found 다. 하루 상한은 한국 날짜로 20건이다.
CREATE FUNCTION nuno_create_post(
  p_user_id uuid,
  p_look_id uuid,
  p_title text,
  p_body text,
  p_tags text[],
  p_sponsored boolean,
  p_visibility text,
  p_client_request_id text,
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
    client_request_id, created_at)
  VALUES (p_user_id, v_result, p_look_id, p_title, coalesce(p_body, ''), coalesce(p_tags, '{}'),
    coalesce(p_sponsored, false), p_visibility, v_worn, p_client_request_id, p_now)
  RETURNING id INTO v_id;
  post_id := v_id;
  created := true;
  RETURN NEXT;
END;
$$;

-- 「추천」(recommended)과 「팔로잉」(following) 피드. 최근 순이고 커서는 (만든 시각, ID) 다.
-- 「추천」 은 보는 사람에게 열린 게시물 모두(내 게시물 포함), 「팔로잉」 은 그 가운데 내가 팔로우한 사람과 내 것만이다.
-- 둘 다 내가 숨긴 게시물을 뺀다. cursor_at 은 다음 쪽 요청에 그대로 돌려줄 만든 시각 글자다.
CREATE FUNCTION nuno_feed(
  p_viewer_id uuid, p_tab text, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  nickname text,
  title text,
  r2_key text,
  created_at timestamptz,
  cursor_at text,
  comment_count integer,
  sponsored boolean,
  viewer_follows boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    p.id,
    p.user_id,
    u.nickname,
    p.title,
    g.r2_key,
    p.created_at,
    p.created_at::text,
    nuno_post_comment_count(p.id, p_viewer_id),
    p.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id)
  FROM posts p
  JOIN users u ON u.id = p.user_id
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE nuno_feed_on()
    AND p_tab IN ('recommended', 'following')
    AND p.hidden_at IS NULL
    AND g.hidden_at IS NULL
    AND g.storage_state <> 'deleted'
    AND nuno_post_open(p.user_id, p.visibility, p_viewer_id)
    AND (
      p_tab = 'recommended'
      OR p.user_id = p_viewer_id
      OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id)
    )
    AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id = p_viewer_id AND h.post_id = p.id)
    AND (p_before_at IS NULL OR (p.created_at, p.id) < (p_before_at, p_before_id))
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT p_limit;
$$;

-- 홈 얼굴 줄. 내가 팔로우한 사람마다 나에게 열린 가장 최근 게시물 하나를, 그 게시물이 최근인 순으로 준다.
CREATE FUNCTION nuno_feed_stories(p_viewer_id uuid, p_limit integer)
RETURNS TABLE (post_id uuid, author_id uuid, nickname text, r2_key text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.post_id, s.author_id, s.nickname, s.r2_key, s.created_at
  FROM (
    SELECT DISTINCT ON (p.user_id)
      p.id AS post_id, p.user_id AS author_id, u.nickname, g.r2_key, p.created_at
    FROM follows f
    JOIN posts p ON p.user_id = f.followee_id
    JOIN users u ON u.id = p.user_id
    JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
    WHERE nuno_feed_on()
      AND f.follower_id = p_viewer_id
      AND p.hidden_at IS NULL
      AND g.hidden_at IS NULL
      AND g.storage_state <> 'deleted'
      AND nuno_post_open(p.user_id, p.visibility, p_viewer_id)
      AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id = p_viewer_id AND h.post_id = p.id)
    ORDER BY p.user_id, p.created_at DESC, p.id DESC
  ) s
  ORDER BY s.created_at DESC, s.post_id DESC
  LIMIT p_limit;
$$;

-- 게시물 상세. 열리지 않으면 행이 없다.
CREATE FUNCTION nuno_post_detail(p_post_id uuid, p_viewer_id uuid)
RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  nickname text,
  title text,
  body text,
  tags text[],
  visibility text,
  worn_items jsonb,
  r2_key text,
  created_at timestamptz,
  comment_count integer,
  sponsored boolean,
  viewer_follows boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    p.id,
    p.user_id,
    u.nickname,
    p.title,
    p.body,
    p.tags,
    p.visibility,
    p.worn_items,
    g.r2_key,
    p.created_at,
    nuno_post_comment_count(p.id, p_viewer_id),
    p.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id)
  FROM posts p
  JOIN users u ON u.id = p.user_id
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE p.id = p_post_id AND nuno_post_visible(p_post_id, p_viewer_id);
$$;

-- 남의 프로필 「게시물」 수와 「전체」 탭. 보는 사람에게 열린 게시물만 센다. total 은 잘리기 전 전체 수다.
-- 내가 「이 게시물 숨기기」 를 누른 게시물도 프로필에서는 보인다.
CREATE FUNCTION nuno_user_posts(p_owner_id uuid, p_viewer_id uuid, p_limit integer)
RETURNS TABLE (
  post_id uuid,
  title text,
  r2_key text,
  created_at timestamptz,
  comment_count integer,
  sponsored boolean,
  total integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH open_posts AS (
    SELECT p.id, p.title, g.r2_key, p.created_at, p.sponsored
    FROM posts p
    JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
    WHERE nuno_feed_on()
      AND p.user_id = p_owner_id
      AND p.hidden_at IS NULL
      AND g.hidden_at IS NULL
      AND g.storage_state <> 'deleted'
      AND nuno_post_open(p.user_id, p.visibility, p_viewer_id)
  )
  SELECT o.id, o.title, o.r2_key, o.created_at, nuno_post_comment_count(o.id, p_viewer_id), o.sponsored,
    (SELECT count(*)::int FROM open_posts)
  FROM open_posts o
  ORDER BY o.created_at DESC, o.id DESC
  LIMIT p_limit;
$$;


-- 「게시물 삭제」. 내 게시물만 지운다. 댓글, 숨김 줄은 CASCADE 로, 신고 줄의 대상 칸은 SET NULL 로 따라간다.
-- 결과와 룩북 줄은 그대로 둔다.
CREATE FUNCTION nuno_delete_post(p_user_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM posts p WHERE p.id = p_post_id AND p.user_id = p_user_id;
  RETURN FOUND;
END;
$$;

-- 「이 게시물 숨기기」. 내게 열린 남의 게시물만 받는다.
CREATE FUNCTION nuno_hide_post(p_user_id uuid, p_post_id uuid, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF NOT nuno_post_visible(p_post_id, p_user_id)
    OR EXISTS (SELECT 1 FROM posts p WHERE p.id = p_post_id AND p.user_id = p_user_id) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO hidden_posts (user_id, post_id, created_at) VALUES (p_user_id, p_post_id, p_now)
  ON CONFLICT (user_id, post_id) DO NOTHING;
  RETURN 'hidden';
END;
$$;

-- 댓글 목록. 게시물이 열려 있어야 하고, 숨긴 댓글과 보는 사람에게 닫힌 작성자의 댓글을 뺀다.
-- 최근 순이고 커서는 (만든 시각, ID) 다. cursor_at 은 다음 쪽 요청에 그대로 돌려줄 만든 시각 글자다.
CREATE FUNCTION nuno_post_comments(
  p_post_id uuid, p_viewer_id uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  comment_id uuid,
  author_id uuid,
  nickname text,
  body text,
  created_at timestamptz,
  cursor_at text,
  is_post_author boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.user_id, u.nickname, c.body, c.created_at, c.created_at::text, c.user_id = p.user_id
  FROM post_comments c
  JOIN posts p ON p.id = c.post_id
  JOIN users u ON u.id = c.user_id
  WHERE c.post_id = p_post_id
    AND nuno_post_visible(p_post_id, p_viewer_id)
    AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_viewer_id)
    AND (p_before_at IS NULL OR (c.created_at, c.id) < (p_before_at, p_before_id))
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT p_limit;
$$;

-- 「보내기」. 계정이 「전체 공개」 일 때만 남의 게시물에 댓글을 단다. 내 게시물에는 계정 범위와 상관없이 단다.
-- 하루 상한은 한국 날짜로 200건이다.
CREATE FUNCTION nuno_add_comment(p_user_id uuid, p_post_id uuid, p_body text, p_now timestamptz)
RETURNS TABLE (error_code text, comment_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_visibility text;
  v_author uuid;
  v_id uuid;
BEGIN
  SELECT u.status, u.profile_visibility INTO v_status, v_visibility
  FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    error_code := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT nuno_feed_on() THEN
    error_code := 'switch_off';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT p.user_id INTO v_author FROM posts p WHERE p.id = p_post_id;
  IF v_author IS NULL OR NOT nuno_post_visible(p_post_id, p_user_id) THEN
    error_code := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  IF v_author <> p_user_id AND v_visibility IS DISTINCT FROM 'public' THEN
    error_code := 'account_private';
    RETURN NEXT;
    RETURN;
  END IF;
  IF (
    SELECT count(*) FROM post_comments c
    WHERE c.user_id = p_user_id
      AND (c.created_at AT TIME ZONE 'Asia/Seoul')::date = (p_now AT TIME ZONE 'Asia/Seoul')::date
  ) >= 200 THEN
    error_code := 'too_many';
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO post_comments (post_id, user_id, body, created_at)
  VALUES (p_post_id, p_user_id, p_body, p_now)
  RETURNING id INTO v_id;
  comment_id := v_id;
  RETURN NEXT;
END;
$$;

-- 댓글 「삭제」. 내 댓글만 지운다.
CREATE FUNCTION nuno_delete_comment(p_user_id uuid, p_comment_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  DELETE FROM post_comments c WHERE c.id = p_comment_id AND c.user_id = p_user_id;
  RETURN FOUND;
END;
$$;

-- 댓글 「숨기기」. 내 게시물에 달린 남의 댓글만 숨긴다.
CREATE FUNCTION nuno_hide_comment(p_user_id uuid, p_comment_id uuid, p_now timestamptz)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  UPDATE post_comments c
  SET hidden_at = p_now, hidden_reason = 'owner'
  FROM posts p
  WHERE c.id = p_comment_id AND p.id = c.post_id AND p.user_id = p_user_id
    AND c.user_id <> p_user_id AND c.hidden_at IS NULL;
  RETURN FOUND;
END;
$$;

-- 게시물 신고. 결과 신고(판 32 nuno_record_result_report)와 같은 꼴과 순서다: 계정 상태, 이미 신고함, 열림.
-- 신고자에게 열린 게시물만 받는다. 바로 숨기는 사유면 게시물, 그 결과, 결과의 공유 링크를 함께 닫는다.
-- 결과를 report 로 숨기므로 작성자는 판 24 에 따라 공유 링크를 새로 만들 수 없다(결과 신고와 같다).
CREATE FUNCTION nuno_report_post(
  p_user_id uuid, p_post_id uuid, p_reason text, p_seen_url text, p_now timestamptz
) RETURNS TABLE (report_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_id uuid;
  v_result uuid;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    outcome := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM reports r
    WHERE r.reporter_id = p_user_id AND r.target_kind = 'post' AND r.target_post_id = p_post_id
  ) THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT nuno_post_visible(p_post_id, p_user_id) THEN
    outcome := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO reports (reporter_id, target_kind, target_post_id, reason, seen_url, created_at)
  VALUES (p_user_id, 'post', p_post_id, p_reason, p_seen_url, p_now)
  ON CONFLICT (reporter_id, target_kind, target_post_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;

  report_id := v_id;
  IF p_reason IN ('child_safety', 'sexual') THEN
    UPDATE posts p SET hidden_at = p_now, hidden_reason = 'report'
    WHERE p.id = p_post_id AND p.hidden_at IS NULL
    RETURNING p.result_id INTO v_result;
    IF v_result IS NULL THEN
      SELECT p.result_id INTO v_result FROM posts p WHERE p.id = p_post_id;
    END IF;
    UPDATE generation_results g
    SET hidden_at = coalesce(g.hidden_at, p_now), hidden_reason = 'report'
    WHERE g.id = v_result;
    UPDATE share_links s SET revoked_at = p_now, revoke_reason = 'report'
    WHERE s.result_id = v_result AND s.revoked_at IS NULL;
    outcome := 'hidden';
  ELSE
    outcome := 'created';
  END IF;
  RETURN NEXT;
END;
$$;

-- 댓글 신고. 신고자에게 열린 게시물의 보이는 댓글만 받는다. 바로 숨기는 사유면 그 댓글만 숨긴다.
CREATE FUNCTION nuno_report_comment(
  p_user_id uuid, p_comment_id uuid, p_reason text, p_seen_url text, p_now timestamptz
) RETURNS TABLE (report_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_id uuid;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    outcome := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM reports r
    WHERE r.reporter_id = p_user_id AND r.target_kind = 'comment' AND r.target_comment_id = p_comment_id
  ) THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM post_comments c
    WHERE c.id = p_comment_id
      AND nuno_post_visible(c.post_id, p_user_id)
      AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_user_id)
  ) THEN
    outcome := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO reports (reporter_id, target_kind, target_comment_id, reason, seen_url, created_at)
  VALUES (p_user_id, 'comment', p_comment_id, p_reason, p_seen_url, p_now)
  ON CONFLICT (reporter_id, target_kind, target_comment_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;

  report_id := v_id;
  IF p_reason IN ('child_safety', 'sexual') THEN
    UPDATE post_comments c SET hidden_at = p_now, hidden_reason = 'report'
    WHERE c.id = p_comment_id AND c.hidden_at IS NULL;
    outcome := 'hidden';
  ELSE
    outcome := 'created';
  END IF;
  RETURN NEXT;
END;
$$;

-- 신고 밀림. 판 12 의 몸통에 대상 종류를 더했다. 게시물과 댓글 신고가 밀리면 피드(feed_posts)를 끄고,
-- 결과 신고가 밀리면 지금처럼 「공유 링크 만들기」(create_share_link)를 끈다. 끈 스위치 키를 돌려준다.
DROP FUNCTION nuno_escalate_next_report(timestamptz);
CREATE FUNCTION nuno_escalate_next_report(p_now timestamptz)
RETURNS TABLE (escalated_report uuid, turned_off boolean, switch_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
  v_kind text;
  v_switch text;
BEGIN
  SELECT r.id, r.target_kind INTO v_id, v_kind
  FROM reports r
  WHERE r.handled_at IS NULL AND r.escalated_at IS NULL
    AND r.created_at <= p_now - interval '24 hours'
  ORDER BY r.created_at, r.id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN
    RETURN;
  END IF;
  v_switch := CASE WHEN v_kind IN ('post', 'comment') THEN 'feed_posts' ELSE 'create_share_link' END;

  UPDATE reports r SET escalated_at = p_now WHERE r.id = v_id;
  UPDATE feature_switches f
  SET enabled = false, reason = '신고 처리 지연', updated_by = 'worker:report_escalation',
      updated_at = p_now
  WHERE f.key = v_switch AND f.enabled;
  turned_off := FOUND;
  IF turned_off THEN
    INSERT INTO moderation_events (kind, switch_key, enabled, reason, actor, report_id, created_at)
    VALUES ('switch_changed', v_switch, false, '신고 처리 지연', 'worker:report_escalation', v_id, p_now);
  END IF;
  escalated_report := v_id;
  switch_key := v_switch;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION nuno_feed_on() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_open(uuid, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_visible(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_comment_row_visible(uuid, timestamptz, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_comment_count(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_public_worn_items(jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_create_post(uuid, uuid, text, text, text[], boolean, text, text, timestamptz)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_feed(uuid, text, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_feed_stories(uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_detail(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_user_posts(uuid, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_delete_post(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_hide_post(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_comments(uuid, uuid, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_add_comment(uuid, uuid, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_delete_comment(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_hide_comment(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_report_post(uuid, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_report_comment(uuid, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_escalate_next_report(timestamptz) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_create_post(uuid, uuid, text, text, text[], boolean, text, text, timestamptz)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_feed(uuid, text, timestamptz, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_feed_stories(uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_post_detail(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_user_posts(uuid, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_delete_post(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_hide_post(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_post_comments(uuid, uuid, timestamptz, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_add_comment(uuid, uuid, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_delete_comment(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_hide_comment(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_report_post(uuid, uuid, text, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_report_comment(uuid, uuid, text, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_escalate_next_report(timestamptz) TO nuno_api;
