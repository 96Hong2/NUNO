-- 판 35: 하단 탭 「탐색」(추천, 코디, 유저)과 탐색 검색의 읽기 함수.
-- 표는 더하지 않는다. 게시물은 판 34, 사용자는 판 32, 공개 룩은 판 30 의 열림 판정을 그대로 부른다.
-- 피드 스위치(nuno_feed_on)가 꺼지면 모든 함수가 빈 결과다. 신고 밀림이 feed_posts 를 끄면 탐색도 함께 닫힌다.
-- nuno_api 는 아래 함수만 부른다. 표 권한은 판 34 와 같이 없다.

-- 탐색 목록에 게시물 한 줄이 나올지. 판 34 nuno_post_visible(스위치, 게시물과 결과 숨김, 결과 지움, 작성자 열림)에
-- 보는 사람이 「이 게시물 숨기기」 를 누른 게시물 빼기를 더한다. 탐색 함수는 모두 이것 하나로 거른다.
CREATE FUNCTION nuno_post_listable(p_post_id uuid, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT nuno_post_visible(p_post_id, p_viewer_id)
    AND NOT EXISTS (SELECT 1 FROM hidden_posts h WHERE h.user_id = p_viewer_id AND h.post_id = p_post_id);
$$;

-- 「인기」 점수: 작성자를 뺀, 보는 사람에게 보이는 댓글을 단 서로 다른 사람 수.
-- 작성자가 자기 글에 댓글을 여러 번 달거나 한 사람이 여러 번 달아도 오르지 않는다.
CREATE FUNCTION nuno_post_commenters(p_post_id uuid, p_author_id uuid, p_viewer_id uuid)
RETURNS integer
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT count(DISTINCT c.user_id)::int FROM post_comments c
  WHERE c.post_id = p_post_id
    AND c.user_id <> p_author_id
    AND nuno_comment_row_visible(c.user_id, c.hidden_at, p_viewer_id);
$$;

-- 「이번 주 주목받는 유저」. 나에게 열린 게시물이 있는 남만 낸다. 그림은 그 사람의 나에게 열린 가장 최근 게시물이다.
-- 순서: 최근 7일 받은 팔로우 수(팔로우한 사람 줄이 나에게 보이는 것만), 최근 7일 열린 게시물 수, 가장 최근 게시물.
CREATE FUNCTION nuno_explore_creators(p_viewer_id uuid, p_now timestamptz, p_limit integer)
RETURNS TABLE (user_id uuid, nickname text, r2_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH latest AS (
    SELECT DISTINCT ON (p.user_id) p.user_id, g.r2_key, p.created_at
    FROM posts p
    JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
    WHERE p.user_id <> p_viewer_id AND nuno_post_listable(p.id, p_viewer_id)
    ORDER BY p.user_id, p.created_at DESC, p.id DESC
  )
  SELECT l.user_id, u.nickname, l.r2_key
  FROM latest l
  JOIN users u ON u.id = l.user_id
  ORDER BY
    (SELECT count(*) FROM follows f
     WHERE f.followee_id = l.user_id
       AND f.created_at > p_now - interval '7 days'
       AND nuno_social_row_visible(f.follower_id, p_viewer_id)) DESC,
    (SELECT count(*) FROM posts p
     WHERE p.user_id = l.user_id
       AND p.created_at > p_now - interval '7 days'
       AND nuno_post_listable(p.id, p_viewer_id)) DESC,
    l.created_at DESC,
    l.user_id
  LIMIT p_limit;
$$;

-- 「추천」 의 게시물. 나에게 열린 남의 게시물이다. 최근 30일 게시물을 「인기」 점수 많은 순(같으면 최근 순)으로 놓고,
-- 30일보다 오래된 게시물은 그 뒤에 최근 순으로 붙인다. 순위 목록이라 커서 대신 건너뛸 줄 수를 받는다.
CREATE FUNCTION nuno_explore_posts(p_viewer_id uuid, p_now timestamptz, p_offset integer, p_limit integer)
RETURNS TABLE (
  post_id uuid,
  author_id uuid,
  nickname text,
  title text,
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
    g.r2_key,
    p.created_at,
    nuno_post_comment_count(p.id, p_viewer_id),
    p.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = p.user_id)
  FROM posts p
  JOIN users u ON u.id = p.user_id
  JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
  WHERE p.user_id <> p_viewer_id AND nuno_post_listable(p.id, p_viewer_id)
  ORDER BY
    (p.created_at > p_now - interval '30 days') DESC,
    CASE WHEN p.created_at > p_now - interval '30 days'
      THEN nuno_post_commenters(p.id, p.user_id, p_viewer_id) ELSE 0 END DESC,
    p.created_at DESC,
    p.id DESC
  OFFSET p_offset
  LIMIT p_limit;
$$;

-- 「추천」 의 트윈 룩. 나에게 열린 프로필의 공개 룩북 룩이고 내 룩은 뺀다. 같은 결과는 가장 최근 저장 줄 하나만 낸다.
-- 최근 저장 순이다. worn_names 는 카드 제목을 만들 입은 옷 이름이다.
CREATE FUNCTION nuno_explore_looks(p_viewer_id uuid, p_offset integer, p_limit integer)
RETURNS TABLE (owner_id uuid, nickname text, result_id uuid, r2_key text, worn_names text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.user_id, u.nickname, s.result_id, s.r2_key,
    coalesce(ARRAY(SELECT e ->> 'name' FROM jsonb_array_elements(nuno_public_worn_items(s.worn_items)) e), '{}')
  FROM (
    SELECT DISTINCT ON (l.user_id, l.result_id) l.user_id, l.result_id, l.worn_items, l.saved_at, g.r2_key
    FROM looks l
    JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
    WHERE nuno_feed_on()
      AND l.user_id <> p_viewer_id
      AND nuno_social_open(l.user_id, p_viewer_id)
      AND nuno_look_row_public(l.id)
    ORDER BY l.user_id, l.result_id, l.saved_at DESC, l.id
  ) s
  JOIN users u ON u.id = s.user_id
  ORDER BY s.saved_at DESC, s.result_id
  OFFSET p_offset
  LIMIT p_limit;
$$;

-- 탐색 「코디」 칸과 탐색 검색 「코디」. 나에게 열린 게시물 모두(내 게시물 포함), 최근 순이고 커서는 (만든 시각, ID) 다.
-- p_query 는 제목, 글, 태그, 작성자 닉네임 가운데 하나라도 대소문자를 가리지 않는 부분 일치다.
-- p_tags 는 태그 가운데 하나라도 대소문자를 가리지 않고 같으면 맞는다. total 은 커서와 상관없는 맞는 게시물 전체 수다.
CREATE FUNCTION nuno_find_posts(
  p_viewer_id uuid, p_query text, p_tags text[], p_before_at timestamptz, p_before_id uuid, p_limit integer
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
  viewer_follows boolean,
  total integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH matched AS (
    SELECT p.id, p.user_id, u.nickname, p.title, p.result_id, p.created_at, p.sponsored
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE nuno_post_listable(p.id, p_viewer_id)
      AND (
        coalesce(p_query, '') = ''
        OR strpos(lower(p.title), lower(p_query)) > 0
        OR strpos(lower(p.body), lower(p_query)) > 0
        OR strpos(lower(coalesce(u.nickname, '')), lower(p_query)) > 0
        OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE strpos(lower(t), lower(p_query)) > 0)
      )
      AND (
        coalesce(cardinality(p_tags), 0) = 0
        OR EXISTS (
          SELECT 1 FROM unnest(p.tags) t, unnest(p_tags) w WHERE lower(t) = lower(w)
        )
      )
  )
  SELECT
    m.id,
    m.user_id,
    m.nickname,
    m.title,
    g.r2_key,
    m.created_at,
    m.created_at::text,
    nuno_post_comment_count(m.id, p_viewer_id),
    m.sponsored,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = m.user_id),
    (SELECT count(*)::int FROM matched)
  FROM matched m
  JOIN generation_results g ON g.user_id = m.user_id AND g.id = m.result_id
  WHERE p_before_at IS NULL OR (m.created_at, m.id) < (p_before_at, p_before_id)
  ORDER BY m.created_at DESC, m.id DESC
  LIMIT p_limit;
$$;

-- 탐색 「유저」 칸, 탐색 검색 「유저」 와 제안 줄. 나에게 보이는 남만 낸다(전체 공개, 활성, 차단 없음, 스위치 켜짐).
-- p_query: 닉네임이나 공개 해시태그 가운데 하나라도 대소문자를 가리지 않는 부분 일치.
-- p_tag: 공개 해시태그에 그 태그가 있는 사람. p_similar: 그 해시태그(보는 사람 기기의 「내 해시태그」)와 겹치는 사람.
-- 순서는 겹치는 수(p_similar 를 줄 때만), 팔로워 수, 닉네임 순이다. 팔로워 수는 남의 프로필 수와 같은 조건으로 센다.
-- total 은 p_limit 으로 자르기 전 맞는 사람 전체 수다.
CREATE FUNCTION nuno_find_users(
  p_viewer_id uuid, p_query text, p_tag text, p_similar text[], p_limit integer
) RETURNS TABLE (
  user_id uuid,
  nickname text,
  follower_count integer,
  style_tags text[],
  viewer_follows boolean,
  shared_count integer,
  latest_post_id uuid,
  latest_r2_key text,
  total integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    x.id,
    x.nickname,
    x.follower_count,
    x.public_style_tags,
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = x.id),
    x.shared_count,
    lp.id,
    lp.r2_key,
    (count(*) OVER ())::int
  FROM (
    SELECT
      u.id,
      u.nickname,
      u.public_style_tags,
      (SELECT count(*)::int FROM follows f
       WHERE f.followee_id = u.id AND nuno_social_row_visible(f.follower_id, p_viewer_id)) AS follower_count,
      (SELECT count(*)::int FROM unnest(u.public_style_tags) t
       WHERE t = ANY (coalesce(p_similar, '{}'))) AS shared_count
    FROM users u
    WHERE nuno_feed_on()
      AND u.id <> p_viewer_id
      AND nuno_social_row_visible(u.id, p_viewer_id)
      AND (
        coalesce(p_query, '') = ''
        OR strpos(lower(coalesce(u.nickname, '')), lower(p_query)) > 0
        OR EXISTS (SELECT 1 FROM unnest(u.public_style_tags) t WHERE strpos(lower(t), lower(p_query)) > 0)
      )
      AND (p_tag IS NULL OR p_tag = ANY (u.public_style_tags))
  ) x
  LEFT JOIN LATERAL (
    SELECT p.id, g.r2_key
    FROM posts p
    JOIN generation_results g ON g.user_id = p.user_id AND g.id = p.result_id
    WHERE p.user_id = x.id AND nuno_post_listable(p.id, p_viewer_id)
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT 1
  ) lp ON true
  WHERE p_similar IS NULL OR x.shared_count > 0
  ORDER BY
    CASE WHEN p_similar IS NULL THEN 0 ELSE x.shared_count END DESC,
    x.follower_count DESC,
    x.nickname,
    x.id
  LIMIT p_limit;
$$;

-- 탐색 검색 「요즘 많이 쓰는 태그」. 최근 7일 나에게 열린 게시물의 태그 가운데 후보(앱 해시태그 목록)에 드는 것만,
-- 그 태그를 쓴 서로 다른 작성자 수로 센다. p_min_authors 명보다 적은 태그는 내지 않는다. 같으면 후보 순서다.
-- 태그 글자는 후보의 글자로 낸다(대소문자를 가리지 않고 맞춘다).
CREATE FUNCTION nuno_trending_tags(
  p_viewer_id uuid, p_now timestamptz, p_candidates text[], p_min_authors integer, p_limit integer
) RETURNS TABLE (tag text, authors integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.tag, count(DISTINCT p.user_id)::int
  FROM posts p
  CROSS JOIN LATERAL unnest(p.tags) t
  JOIN unnest(p_candidates) WITH ORDINALITY AS c (tag, ord) ON lower(c.tag) = lower(t)
  WHERE p.created_at > p_now - interval '7 days' AND nuno_post_listable(p.id, p_viewer_id)
  GROUP BY c.tag, c.ord
  HAVING count(DISTINCT p.user_id) >= p_min_authors
  ORDER BY count(DISTINCT p.user_id) DESC, c.ord
  LIMIT p_limit;
$$;

REVOKE EXECUTE ON FUNCTION nuno_post_listable(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_commenters(uuid, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_explore_creators(uuid, timestamptz, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_explore_posts(uuid, timestamptz, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_explore_looks(uuid, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_find_posts(uuid, text, text[], timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_find_users(uuid, text, text, text[], integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_trending_tags(uuid, timestamptz, text[], integer, integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_explore_creators(uuid, timestamptz, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_explore_posts(uuid, timestamptz, integer, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_explore_looks(uuid, integer, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_find_posts(uuid, text, text[], timestamptz, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_find_users(uuid, text, text, text[], integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_trending_tags(uuid, timestamptz, text[], integer, integer) TO nuno_api;
