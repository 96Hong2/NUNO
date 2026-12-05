-- 판 32: 남의 프로필, 팔로우, 공개 프로필 값, 프로필 차단.
-- 남의 프로필이 열리는 조건은 nuno_social_open 한 곳이다. 판 30 의 nuno_profile_open 에 스위치 profile_follow 를 더했다.
-- 쓰는 함수는 맨 먼저 자기 users 행만 잠근다. 상대 행은 잠그지 않는다.
-- 팔로우와 차단이 동시에 들어와도 차단된 사이에 팔로우 줄이 남지 않게, 둘 다 두 사용자 쌍 키로 advisory 잠금을 건다.
-- nuno_api 는 follows 표와 users 의 공개 프로필 칸에 권한이 없다. 아래 함수로만 닿는다.

INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('profile_follow', false, '2차 출시 기능', 'migration');

-- 두 외래 키 모두 CASCADE 라 계정 삭제 확정(users 행 지우기)이 두 방향 줄을 함께 지운다.
CREATE TABLE follows (
  follower_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  followee_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (follower_id, followee_id),
  CONSTRAINT follows_not_self CHECK (follower_id <> followee_id)
);
CREATE INDEX follows_followee ON follows (followee_id, created_at DESC);
REVOKE ALL ON follows FROM PUBLIC;

-- 기기 「프로필 편집」 값의 사본. 남의 프로필에만 쓴다. 꼴 검사는 API 가 앱과 같은 규칙으로 하고, 여기서는 상한만 막는다.
ALTER TABLE users
  ADD COLUMN public_bio text CONSTRAINT users_public_bio_len CHECK (char_length(public_bio) <= 40),
  ADD COLUMN public_links text[] NOT NULL DEFAULT '{}'
    CONSTRAINT users_public_links_max CHECK (cardinality(public_links) <= 5),
  ADD COLUMN public_style_tags text[] NOT NULL DEFAULT '{}'
    CONSTRAINT users_public_style_tags_max CHECK (cardinality(public_style_tags) <= 5);

CREATE FUNCTION nuno_profile_follow_on()
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'profile_follow' AND f.enabled);
$$;

-- 보는 사람에게 주인의 프로필이 열리는지. 나만 보기, 빈 값, 정지, 삭제 신청, 차단, 두 스위치 꺼짐은 닫힘이다.
CREATE FUNCTION nuno_social_open(p_owner_id uuid, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT nuno_profile_follow_on() AND nuno_profile_open(p_owner_id, p_viewer_id);
$$;

-- 팔로워, 팔로잉 목록과 수에 그 사용자 줄이 보이는지. 보는 사람 자신은 늘 보인다.
-- 나만 보기 계정은 남의 목록과 수에 나오지 않는다. 그래서 낯선 사람이 19세 미만 기본값 계정을 찾을 길이 없다.
CREATE FUNCTION nuno_social_row_visible(p_user_id uuid, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT p_user_id = p_viewer_id OR (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = p_user_id AND u.status = 'active' AND u.profile_visibility = 'public'
    )
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = p_viewer_id AND b.blocked_id = p_user_id)
         OR (b.blocker_id = p_user_id AND b.blocked_id = p_viewer_id)
    )
  );
$$;

-- 두 사용자 사이 팔로우와 차단을 한 줄로 세운다. 트랜잭션이 끝나면 풀린다.
CREATE FUNCTION nuno_follow_pair_lock(p_a uuid, p_b uuid)
RETURNS void
LANGUAGE sql SET search_path = public, pg_temp AS $$
  SELECT pg_advisory_xact_lock(hashtextextended(
    least(p_a::text, p_b::text) || ':' || greatest(p_a::text, p_b::text), 32));
$$;

-- 차단 줄이 생기면 두 사람 사이 팔로우를 두 방향 모두 지운다. 차단을 풀어도 되살리지 않는다.
-- 잠금을 쥔 팔로우가 끝난 뒤 새 스냅숏으로 지우므로, 막 커밋된 팔로우 줄도 지운다.
CREATE FUNCTION nuno_blocks_drop_follows()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM nuno_follow_pair_lock(NEW.blocker_id, NEW.blocked_id);
  DELETE FROM follows f
  WHERE (f.follower_id = NEW.blocker_id AND f.followee_id = NEW.blocked_id)
     OR (f.follower_id = NEW.blocked_id AND f.followee_id = NEW.blocker_id);
  RETURN NULL;
END;
$$;

CREATE TRIGGER blocks_drop_follows
AFTER INSERT ON blocks
FOR EACH ROW EXECUTE FUNCTION nuno_blocks_drop_follows();

-- 「팔로우」. 열린 프로필에만 한다. 잠금을 쥔 뒤 열림(차단 포함)을 본다.
CREATE FUNCTION nuno_follow(p_user_id uuid, p_target_id uuid, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF NOT nuno_profile_follow_on() THEN
    RETURN 'switch_off';
  END IF;
  IF p_user_id = p_target_id THEN
    RETURN 'self';
  END IF;
  PERFORM nuno_follow_pair_lock(p_user_id, p_target_id);
  IF NOT nuno_social_open(p_target_id, p_user_id) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO follows (follower_id, followee_id, created_at) VALUES (p_user_id, p_target_id, p_now)
  ON CONFLICT (follower_id, followee_id) DO NOTHING;
  IF FOUND THEN
    RETURN 'followed';
  END IF;
  RETURN 'already';
END;
$$;

-- 「팔로잉」 을 눌러 끊기. 닫힌 프로필이어도 내 줄은 지운다.
CREATE FUNCTION nuno_unfollow(p_user_id uuid, p_target_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  DELETE FROM follows f WHERE f.follower_id = p_user_id AND f.followee_id = p_target_id;
  RETURN FOUND;
END;
$$;

-- 남의 프로필 머리. 열리지 않으면 행이 없다. 수는 목록과 같은 조건으로 센다.
CREATE FUNCTION nuno_social_profile(p_owner_id uuid, p_viewer_id uuid)
RETURNS TABLE (
  nickname text,
  bio text,
  links text[],
  style_tags text[],
  follower_count integer,
  following_count integer,
  viewer_follows boolean,
  follows_viewer boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    u.nickname,
    u.public_bio,
    u.public_links,
    u.public_style_tags,
    (SELECT count(*)::int FROM follows f
     WHERE f.followee_id = u.id AND nuno_social_row_visible(f.follower_id, p_viewer_id)),
    (SELECT count(*)::int FROM follows f
     WHERE f.follower_id = u.id AND nuno_social_row_visible(f.followee_id, p_viewer_id)),
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = p_viewer_id AND f.followee_id = u.id),
    EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.followee_id = p_viewer_id)
  FROM users u
  WHERE u.id = p_owner_id AND nuno_social_open(p_owner_id, p_viewer_id);
$$;

-- 팔로워(followers), 팔로잉(following) 목록. 최근 팔로우 순이다. 이름 찾기는 대소문자를 가리지 않는 부분 일치다.
-- 줄마다 낸 「팔로워 수」 도 프로필 수와 같은 조건으로 센다. 주인 프로필이 닫혀 있으면 빈 결과다.
CREATE FUNCTION nuno_follow_list(
  p_owner_id uuid, p_viewer_id uuid, p_kind text, p_query text, p_limit integer
) RETURNS TABLE (
  user_id uuid,
  nickname text,
  follower_count integer,
  viewer_follows boolean,
  follows_viewer boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT
    u.id,
    u.nickname,
    (SELECT count(*)::int FROM follows x
     WHERE x.followee_id = u.id AND nuno_social_row_visible(x.follower_id, p_viewer_id)),
    EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = p_viewer_id AND x.followee_id = u.id),
    EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = u.id AND x.followee_id = p_viewer_id)
  FROM follows f
  JOIN users u ON u.id = CASE WHEN p_kind = 'followers' THEN f.follower_id ELSE f.followee_id END
  WHERE nuno_social_open(p_owner_id, p_viewer_id)
    AND p_kind IN ('followers', 'following')
    AND CASE WHEN p_kind = 'followers' THEN f.followee_id ELSE f.follower_id END = p_owner_id
    AND nuno_social_row_visible(u.id, p_viewer_id)
    AND (coalesce(p_query, '') = '' OR strpos(lower(coalesce(u.nickname, '')), lower(p_query)) > 0)
  ORDER BY f.created_at DESC, u.id
  LIMIT p_limit;
$$;

-- 남에게 보일 룩 줄마다 다듬은 입은 옷. 견본 옷(`s:`)만 ID 를 남기고, 주인이 직접 넣은 옷은 ID 없이 direct 로 낸다.
-- 줄 순서는 저장 순이다. 대표 룩은 같은 결과의 첫 줄을 쓴다.
CREATE FUNCTION nuno_visible_worn_items(p_owner_id uuid, p_viewer_id uuid)
RETURNS TABLE (look_id uuid, result_id uuid, worn_items jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT v.look_id, v.result_id, coalesce((
    SELECT jsonb_agg(jsonb_build_object(
        'id', CASE WHEN e ->> 'id' LIKE 's:%' THEN left(e ->> 'id', 100) END,
        'name', left(e ->> 'name', 100),
        'category', CASE WHEN jsonb_typeof(e -> 'category') = 'string'
          THEN left(e ->> 'category', 40) END,
        'direct', NOT coalesce(e ->> 'id', '') LIKE 's:%'
      ) ORDER BY t.ord)
    FROM looks l,
      jsonb_array_elements(CASE WHEN jsonb_typeof(l.worn_items) = 'array'
        THEN l.worn_items ELSE '[]'::jsonb END) WITH ORDINALITY AS t (e, ord)
    WHERE l.id = v.look_id
      AND jsonb_typeof(e) = 'object' AND jsonb_typeof(e -> 'name') = 'string'
  ), '[]'::jsonb)
  FROM nuno_visible_lookbook_looks(p_owner_id, p_viewer_id) v
  ORDER BY v.saved_at, v.look_id;
$$;

-- 「프로필 편집」, 「내 해시태그」 저장 뒤 올리는 공개 프로필 값. 꼴은 API 가 먼저 본다.
CREATE FUNCTION nuno_set_public_profile(
  p_user_id uuid, p_bio text, p_links text[], p_style_tags text[]
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '사용자가 없다' USING ERRCODE = 'P0002';
  END IF;
  IF NOT nuno_profile_follow_on() THEN
    RETURN 'switch_off';
  END IF;
  IF char_length(coalesce(p_bio, '')) > 40
    OR coalesce(cardinality(p_links), 0) > 5
    OR coalesce(cardinality(p_style_tags), 0) > 5
    OR EXISTS (SELECT 1 FROM unnest(p_links) AS k (link) WHERE k.link IS NULL OR char_length(k.link) > 200)
    OR EXISTS (SELECT 1 FROM unnest(p_style_tags) AS k (tag) WHERE k.tag IS NULL OR char_length(k.tag) > 20) THEN
    RETURN 'invalid';
  END IF;
  UPDATE users
  SET public_bio = nullif(p_bio, ''),
      public_links = coalesce(p_links, '{}'),
      public_style_tags = coalesce(p_style_tags, '{}')
  WHERE id = p_user_id;
  RETURN 'ok';
END;
$$;

-- 받는 화면의 만든 사람. 링크가 열려 있고 주인 프로필이 보는 사람에게 열려 있을 때만 행을 준다.
-- 보는 사람이 주인이면 주지 않는다.
CREATE FUNCTION nuno_share_link_owner(p_token text, p_viewer_id uuid, p_now timestamptz)
RETURNS TABLE (user_id uuid, nickname text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.nickname
  FROM users u
  WHERE u.id = (nuno_open_share_link(p_token, p_viewer_id, p_now)).user_id
    AND u.id IS DISTINCT FROM p_viewer_id
    AND nuno_social_open(u.id, p_viewer_id);
$$;

-- 남의 프로필 「이 사용자 차단」. 자기 자신이면 self, 없는 사용자면 not_found, 이미 차단했어도 blocked 다.
-- 열리지 않은 프로필도 차단할 수 있다(이미 본 화면에서 누를 수 있어야 한다).
CREATE FUNCTION nuno_block_user(p_user_id uuid, p_target_id uuid, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF NOT nuno_profile_follow_on() THEN
    RETURN 'switch_off';
  END IF;
  IF p_user_id = p_target_id THEN
    RETURN 'self';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_target_id) THEN
    RETURN 'not_found';
  END IF;
  INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (p_user_id, p_target_id, p_now)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
  RETURN 'blocked';
END;
$$;

REVOKE EXECUTE ON FUNCTION nuno_profile_follow_on() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_social_open(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_social_row_visible(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_follow_pair_lock(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_blocks_drop_follows() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_follow(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_unfollow(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_social_profile(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_follow_list(uuid, uuid, text, text, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_visible_worn_items(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_public_profile(uuid, text, text[], text[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_share_link_owner(text, uuid, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_block_user(uuid, uuid, timestamptz) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION nuno_follow(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_unfollow(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_social_profile(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_follow_list(uuid, uuid, text, text, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_visible_worn_items(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_public_profile(uuid, text, text[], text[]) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_share_link_owner(text, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_block_user(uuid, uuid, timestamptz) TO nuno_api;
