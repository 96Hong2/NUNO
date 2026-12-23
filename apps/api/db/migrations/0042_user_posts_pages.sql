-- 판 42: 남의 프로필 「전체」 탭을 커서로 이어 받는다. 전에는 첫 쪽 뒤의 게시물을 볼 길이 없었다.
-- 열림 조건은 판 34 의 세 인자 함수와 같다. 그 함수는 이 판을 먼저 적용한 서버에서 옛 API 가 부르므로 남긴다.
-- total 은 커서와 상관없이 보는 사람에게 열린 전체 수다.

CREATE FUNCTION nuno_user_posts(
  p_owner_id uuid, p_viewer_id uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  post_id uuid,
  title text,
  r2_key text,
  created_at timestamptz,
  comment_count integer,
  sponsored boolean,
  cursor_at text,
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
    o.created_at::text, (SELECT count(*)::int FROM open_posts)
  FROM open_posts o
  WHERE p_before_at IS NULL OR (o.created_at, o.id) < (p_before_at, p_before_id)
  ORDER BY o.created_at DESC, o.id DESC
  LIMIT p_limit;
$$;

REVOKE EXECUTE ON FUNCTION nuno_user_posts(uuid, uuid, timestamptz, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_user_posts(uuid, uuid, timestamptz, uuid, integer) TO nuno_api;
