-- 판 39: 차단한 사이의 댓글 숨기기, 댓글 줄의 「작성자 좋아요」, 결과로 내 게시물 찾기, 「추천」 좋아요 순.
-- 차단 줄이 생기면 두 사람이 서로의 게시물에 단 댓글을 숨김 칸(hidden_reason = 'block')으로 숨긴다.
-- 댓글을 읽는 함수는 모두 hidden_at 을 이미 보므로 목록, 수, 댓글 좋아요가 함께 따라온다.
-- 차단을 풀어도 숨긴 댓글은 되살리지 않는다(판 32 팔로우, 판 36 좋아요와 같다).

ALTER TABLE post_comments DROP CONSTRAINT post_comments_hidden_reason_check;
-- report: 바로 숨기는 사유의 신고, owner: 게시물 작성자의 「숨기기」, block: 댓글 작성자와 게시물 작성자 사이의 차단.
ALTER TABLE post_comments
  ADD CONSTRAINT post_comments_hidden_reason_check CHECK (hidden_reason IN ('report', 'owner', 'block'));

-- 차단 줄이 생기면 두 사람 사이의 보이는 댓글을 숨긴다. 이미 숨긴 줄은 사유를 그대로 둔다.
-- 댓글 가드와 같은 쌍 잠금을 쥔 뒤 새 스냅숏으로 고치므로 막 커밋된 댓글도 숨긴다.
CREATE FUNCTION nuno_blocks_hide_comments()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nuno_follow_pair_lock(NEW.blocker_id, NEW.blocked_id);
  UPDATE post_comments c
  SET hidden_at = NEW.created_at, hidden_reason = 'block'
  FROM posts p
  WHERE p.id = c.post_id
    AND c.hidden_at IS NULL
    AND ((c.user_id = NEW.blocker_id AND p.user_id = NEW.blocked_id)
      OR (c.user_id = NEW.blocked_id AND p.user_id = NEW.blocker_id));
  RETURN NULL;
END;
$$;

CREATE TRIGGER blocks_hide_comments
AFTER INSERT ON blocks
FOR EACH ROW EXECUTE FUNCTION nuno_blocks_hide_comments();

-- 판 적용 전부터 있던 차단 쌍의 댓글도 같은 조건으로 한 번 숨긴다. 숨김 시각은 그 차단 줄의 시각이다.
UPDATE post_comments c
SET hidden_at = b.created_at, hidden_reason = 'block'
FROM posts p, blocks b
WHERE p.id = c.post_id
  AND c.hidden_at IS NULL
  AND ((b.blocker_id = c.user_id AND b.blocked_id = p.user_id)
    OR (b.blocker_id = p.user_id AND b.blocked_id = c.user_id));

-- 새 댓글이 차단한 사이의 게시물에 들어오면 처음부터 숨긴 채 넣는다. nuno_add_comment 는 쌍 잠금 없이 열림을 보므로,
-- 차단 트리거와 같은 잠금을 여기서 쥐어 둘 가운데 늦게 온 쪽이 먼저 커밋된 쪽을 본다.
CREATE FUNCTION nuno_comments_block_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT p.user_id INTO v_author FROM posts p WHERE p.id = NEW.post_id;
  IF v_author IS NULL OR v_author = NEW.user_id OR NEW.hidden_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  PERFORM nuno_follow_pair_lock(NEW.user_id, v_author);
  IF EXISTS (
    SELECT 1 FROM blocks b
    WHERE (b.blocker_id = NEW.user_id AND b.blocked_id = v_author)
       OR (b.blocker_id = v_author AND b.blocked_id = NEW.user_id)
  ) THEN
    NEW.hidden_at := NEW.created_at;
    NEW.hidden_reason := 'block';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER comments_block_guard
BEFORE INSERT ON post_comments
FOR EACH ROW EXECUTE FUNCTION nuno_comments_block_guard();

-- 댓글 목록에 author_liked 를 더한다. 게시물 작성자가 남의 댓글에 좋아요를 눌렀을 때만 참이다.
DROP FUNCTION nuno_post_comments(uuid, uuid, timestamptz, uuid, integer);
CREATE FUNCTION nuno_post_comments(
  p_post_id uuid, p_viewer_id uuid, p_before_at timestamptz, p_before_id uuid, p_limit integer
) RETURNS TABLE (
  comment_id uuid,
  author_id uuid,
  nickname text,
  body text,
  created_at timestamptz,
  cursor_at text,
  is_post_author boolean,
  author_liked boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id, c.user_id, u.nickname, c.body, c.created_at, c.created_at::text, c.user_id = p.user_id,
    c.user_id <> p.user_id
      AND EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = p.user_id)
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

-- 룩북 크게 보기 「게시물 보기」. 그 결과로 올린 내 게시물 가운데 나에게 열린 가장 최근 것이다.
-- 신고로 숨긴 게시물과 피드 스위치가 꺼진 때는 NULL 이다.
CREATE FUNCTION nuno_my_result_post(p_user_id uuid, p_result_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT p.id FROM posts p
  WHERE p.user_id = p_user_id AND p.result_id = p_result_id AND nuno_post_visible(p.id, p_user_id)
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT 1;
$$;

-- 게시물 좋아요 수. 카드의 수(nuno_post_like_states)와 같이 활성 계정의 줄만 센다.
CREATE FUNCTION nuno_post_like_count(p_post_id uuid)
RETURNS integer
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT count(*)::int FROM post_likes l JOIN users u ON u.id = l.user_id
  WHERE l.post_id = p_post_id AND u.status = 'active';
$$;

-- 「추천」 의 게시물. 최근 30일 게시물을 좋아요 수 많은 순(같으면 최근 순)으로 놓고,
-- 30일보다 오래된 게시물은 그 뒤에 최근 순으로 붙인다. 반환 꼴은 판 35 와 같다.
CREATE OR REPLACE FUNCTION nuno_explore_posts(p_viewer_id uuid, p_now timestamptz, p_offset integer, p_limit integer)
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
    CASE WHEN p.created_at > p_now - interval '30 days' THEN nuno_post_like_count(p.id) ELSE 0 END DESC,
    p.created_at DESC,
    p.id DESC
  OFFSET p_offset
  LIMIT p_limit;
$$;

REVOKE EXECUTE ON FUNCTION nuno_blocks_hide_comments() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_comments_block_guard() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_comments(uuid, uuid, timestamptz, uuid, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_my_result_post(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_post_like_count(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_post_comments(uuid, uuid, timestamptz, uuid, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_my_result_post(uuid, uuid) TO nuno_api;
