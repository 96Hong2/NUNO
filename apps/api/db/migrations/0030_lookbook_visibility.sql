-- 판 30: 룩북 공개 범위, 「일부 공개」 룩, 대표 룩, 계정 공개 범위.
-- 공개 범위를 바꾸는 쓰기는 아래 SECURITY DEFINER 함수로만 한다. 범위를 바꾸면 공개가 아니게 된 대표 룩을 같은 트랜잭션에서 뺀다.
-- 쓰는 함수는 맨 먼저 그 사용자의 users 행을 FOR UPDATE 로 잠근다(판 3 의 잠금 순서).
-- lookbooks, looks 의 INSERT 와 UPDATE 권한을 칸 단위로 바꾼다. 앞으로 두 표에 칸을 더하는 판은 표 단위 권한을 받지 못하므로,
-- API 가 그 칸을 써야 하면 그 판에 칸 GRANT 를 직접 넣는다.
-- 남에게 보일 룩은 nuno_visible_lookbook_looks, nuno_visible_featured_looks 가 고른다. 스위치 lookbook_visibility 가 꺼지면 빈 결과다.

INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('lookbook_visibility', false, '2차 출시 기능', 'migration');

-- 새 룩북과 이미 있는 룩북은 비공개다.
ALTER TABLE lookbooks
  ADD COLUMN visibility text NOT NULL DEFAULT 'private'
  CONSTRAINT lookbooks_visibility_ok CHECK (visibility IN ('public', 'partial', 'private'));

-- 「일부 공개」 룩북에서 고른 줄. 룩북이 일부 공개가 아니게 되면 함수가 그 룩북 줄을 모두 끈다.
ALTER TABLE looks ADD COLUMN is_public boolean NOT NULL DEFAULT false;

-- 빈 값은 아직 정하지 않은 상태이고, 남에게 보일 룩을 고를 때 「나만 보기」 로 본다.
ALTER TABLE users
  ADD COLUMN profile_visibility text
  CONSTRAINT users_profile_visibility_ok CHECK (profile_visibility IN ('public', 'only_me'));

-- 대표 룩은 결과 단위다. 결과가 지워지면(계정 삭제 확정 포함) 줄도 지워진다.
-- 신고 숨김과 삭제 신청 숨김은 줄을 지우지 않고 읽을 때 거른다. 숨김이 풀리면 다시 보인다.
CREATE TABLE featured_looks (
  user_id uuid NOT NULL,
  result_id uuid NOT NULL,
  slot integer NOT NULL CHECK (slot >= 1),
  PRIMARY KEY (user_id, result_id),
  UNIQUE (user_id, slot),
  FOREIGN KEY (user_id, result_id) REFERENCES generation_results (user_id, id) ON DELETE CASCADE
);
REVOKE ALL ON featured_looks FROM PUBLIC;

-- 룩 줄 하나가 남에게 보이는지. 서버 룩북 줄이고, 전체 공개이거나 일부 공개에서 고른 줄이고, 결과가 지워지거나 숨겨지지 않았다.
CREATE FUNCTION nuno_look_row_public(p_look_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM looks l
    JOIN lookbooks b ON b.user_id = l.user_id AND b.id = l.lookbook_id
    JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
    WHERE l.id = p_look_id
      AND (b.visibility = 'public' OR (b.visibility = 'partial' AND l.is_public))
      AND g.storage_state <> 'deleted'
      AND g.hidden_at IS NULL
  );
$$;

-- 결과 하나는 그 결과의 줄 가운데 하나라도 공개이면 공개다.
CREATE FUNCTION nuno_result_public(p_user_id uuid, p_result_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM looks l
    WHERE l.user_id = p_user_id AND l.result_id = p_result_id AND nuno_look_row_public(l.id)
  );
$$;

-- 공개가 아니게 된 대표 룩을 뺀다. 숨김은 보지 않는다(숨긴 결과의 줄은 남겨 두고 읽을 때 거른다).
-- 쓰는 함수 안에서만 부른다. nuno_api 에는 주지 않는다.
CREATE FUNCTION nuno_prune_featured_looks(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM featured_looks f
  WHERE f.user_id = p_user_id
    AND NOT EXISTS (
      SELECT 1 FROM looks l
      JOIN lookbooks b ON b.user_id = l.user_id AND b.id = l.lookbook_id
      WHERE l.user_id = f.user_id AND l.result_id = f.result_id
        AND (b.visibility = 'public' OR (b.visibility = 'partial' AND l.is_public))
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE FUNCTION nuno_lookbook_visibility_on()
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'lookbook_visibility' AND f.enabled);
$$;

-- 룩북 공개 범위 저장. 일부 공개면 고른 줄만 켜고 나머지를 끈다. 일부 공개가 아니면 그 룩북 줄을 모두 끈다.
CREATE FUNCTION nuno_set_lookbook_visibility(
  p_user_id uuid, p_lookbook_id uuid, p_visibility text, p_look_ids uuid[]
) RETURNS TABLE (error_code text, public_count integer, unfeatured integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_count integer;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT nuno_lookbook_visibility_on() THEN
    RETURN QUERY SELECT 'switch_off'::text, 0, 0;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM lookbooks b WHERE b.user_id = p_user_id AND b.id = p_lookbook_id) THEN
    RETURN QUERY SELECT 'not_found'::text, 0, 0;
    RETURN;
  END IF;
  IF p_visibility IS NULL OR p_visibility NOT IN ('public', 'partial', 'private') THEN
    RETURN QUERY SELECT 'invalid_visibility'::text, 0, 0;
    RETURN;
  END IF;
  IF p_visibility = 'partial' THEN
    IF coalesce(cardinality(p_look_ids), 0) = 0 THEN
      RETURN QUERY SELECT 'no_looks_picked'::text, 0, 0;
      RETURN;
    END IF;
    IF EXISTS (
      SELECT 1 FROM unnest(p_look_ids) AS picked (id)
      WHERE NOT EXISTS (
        SELECT 1 FROM looks l
        WHERE l.id = picked.id AND l.user_id = p_user_id AND l.lookbook_id = p_lookbook_id
      )
    ) THEN
      RETURN QUERY SELECT 'invalid_look'::text, 0, 0;
      RETURN;
    END IF;
  END IF;

  UPDATE lookbooks b SET visibility = p_visibility
  WHERE b.user_id = p_user_id AND b.id = p_lookbook_id;
  UPDATE looks l SET is_public = (p_visibility = 'partial' AND l.id = ANY (p_look_ids))
  WHERE l.user_id = p_user_id AND l.lookbook_id = p_lookbook_id;
  SELECT count(*)::int INTO v_count FROM looks l
  WHERE l.user_id = p_user_id AND l.lookbook_id = p_lookbook_id AND nuno_look_row_public(l.id);
  RETURN QUERY SELECT NULL::text, v_count, nuno_prune_featured_looks(p_user_id);
END;
$$;

-- 크게 보기의 「이 룩 비공개」 칩. 일부 공개 룩북 줄에만 받는다.
CREATE FUNCTION nuno_set_look_public(p_user_id uuid, p_look_id uuid, p_on boolean)
RETURNS TABLE (error_code text, unfeatured integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_visibility text;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT nuno_lookbook_visibility_on() THEN
    RETURN QUERY SELECT 'switch_off'::text, 0;
    RETURN;
  END IF;
  SELECT b.visibility INTO v_visibility
  FROM looks l
  JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
  LEFT JOIN lookbooks b ON b.user_id = l.user_id AND b.id = l.lookbook_id
  WHERE l.user_id = p_user_id AND l.id = p_look_id
    AND g.storage_state <> 'deleted' AND g.hidden_at IS NULL;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'not_found'::text, 0;
    RETURN;
  END IF;
  IF v_visibility IS DISTINCT FROM 'partial' THEN
    RETURN QUERY SELECT 'not_partial'::text, 0;
    RETURN;
  END IF;
  UPDATE looks l SET is_public = p_on WHERE l.user_id = p_user_id AND l.id = p_look_id;
  RETURN QUERY SELECT NULL::text, nuno_prune_featured_looks(p_user_id);
END;
$$;

-- 「공개하기」. 「모든 룩」 줄이면 그 결과가 든 가장 먼저 저장한 룩북 줄을 쓴다. 이미 공개인 줄이 있으면 그 룩북을 준다.
-- 비공개 룩북이면 일부 공개로 바꾼다. 비공개 룩북에는 켜진 줄이 없으므로 그 줄 하나만 공개된다.
CREATE FUNCTION nuno_publish_look(p_user_id uuid, p_look_id uuid)
RETURNS TABLE (error_code text, lookbook_id uuid, lookbook_title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_result uuid;
  v_row uuid;
  v_book uuid;
  v_visibility text;
  v_title text;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT nuno_lookbook_visibility_on() THEN
    RETURN QUERY SELECT 'switch_off'::text, NULL::uuid, NULL::text;
    RETURN;
  END IF;
  SELECT l.result_id INTO v_result
  FROM looks l
  JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
  WHERE l.user_id = p_user_id AND l.id = p_look_id
    AND g.storage_state <> 'deleted' AND g.hidden_at IS NULL;
  IF v_result IS NULL THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::uuid, NULL::text;
    RETURN;
  END IF;

  SELECT l.lookbook_id INTO v_book FROM looks l
  WHERE l.user_id = p_user_id AND l.result_id = v_result AND nuno_look_row_public(l.id)
  ORDER BY l.saved_at, l.id LIMIT 1;
  IF v_book IS NULL THEN
    SELECT l.id, l.lookbook_id INTO v_row, v_book FROM looks l
    WHERE l.user_id = p_user_id AND l.lookbook_id IS NOT NULL
      AND (l.id = p_look_id OR l.result_id = v_result)
    ORDER BY (l.id = p_look_id) DESC, l.saved_at, l.id LIMIT 1;
    IF v_row IS NULL THEN
      RETURN QUERY SELECT 'not_in_lookbook'::text, NULL::uuid, NULL::text;
      RETURN;
    END IF;
    SELECT b.visibility INTO v_visibility FROM lookbooks b
    WHERE b.user_id = p_user_id AND b.id = v_book;
    IF v_visibility = 'private' THEN
      UPDATE lookbooks b SET visibility = 'partial' WHERE b.user_id = p_user_id AND b.id = v_book;
    END IF;
    UPDATE looks l SET is_public = true WHERE l.user_id = p_user_id AND l.id = v_row;
  END IF;
  SELECT b.title INTO v_title FROM lookbooks b WHERE b.user_id = p_user_id AND b.id = v_book;
  RETURN QUERY SELECT NULL::text, v_book, v_title;
END;
$$;

-- 「옮기기」. 옮긴 줄은 고른 룩북의 범위를 따르므로 is_public 을 끈다. 공개가 아니게 된 대표 룩을 뺀다.
-- 저장 시각은 그대로 둔다. 되돌리면 원래 룩북의 같은 자리로 돌아간다.
CREATE FUNCTION nuno_move_look(p_user_id uuid, p_look_id uuid, p_target uuid)
RETURNS TABLE (error_code text, from_lookbook_id uuid, was_public boolean, unfeatured integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_from uuid;
  v_result uuid;
  v_public boolean;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  SELECT l.lookbook_id, l.result_id, l.is_public INTO v_from, v_result, v_public
  FROM looks l
  JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
  WHERE l.user_id = p_user_id AND l.id = p_look_id
    AND g.storage_state <> 'deleted' AND g.hidden_at IS NULL;
  IF v_result IS NULL
    OR NOT EXISTS (SELECT 1 FROM lookbooks b WHERE b.user_id = p_user_id AND b.id = p_target) THEN
    RETURN QUERY SELECT 'not_found'::text, NULL::uuid, false, 0;
    RETURN;
  END IF;
  -- 「모든 룩」 줄을 옮기면 「모든 룩」 에서 빠지는 결과가 생긴다. 복사만 받는다.
  IF v_from IS NULL THEN
    RETURN QUERY SELECT 'all_looks_copy_only'::text, NULL::uuid, false, 0;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM looks l
    WHERE l.user_id = p_user_id AND l.lookbook_id = p_target AND l.result_id = v_result
  ) THEN
    RETURN QUERY SELECT 'already_in_lookbook'::text, NULL::uuid, false, 0;
    RETURN;
  END IF;
  UPDATE looks l SET lookbook_id = p_target, is_public = false
  WHERE l.user_id = p_user_id AND l.id = p_look_id;
  RETURN QUERY SELECT NULL::text, v_from, v_public, nuno_prune_featured_looks(p_user_id);
END;
$$;

-- 내 대표 룩을 순서대로. 숨기거나 지운 결과는 거르고 순서 번호를 1부터 다시 매긴다.
CREATE FUNCTION nuno_featured_looks(p_user_id uuid)
RETURNS TABLE (result_id uuid, slot integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.result_id, (row_number() OVER (ORDER BY f.slot))::int
  FROM featured_looks f
  JOIN generation_results g ON g.user_id = f.user_id AND g.id = f.result_id
  WHERE f.user_id = p_user_id AND g.storage_state <> 'deleted' AND g.hidden_at IS NULL
  ORDER BY f.slot;
$$;

-- 「선택 완료」. 고른 순서대로 통째로 저장한다. 상한은 API 가 넘긴다.
CREATE FUNCTION nuno_set_featured_looks(p_user_id uuid, p_result_ids uuid[], p_max integer)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT nuno_lookbook_visibility_on() THEN
    RETURN 'switch_off';
  END IF;
  IF coalesce(cardinality(p_result_ids), 0) > p_max THEN
    RETURN 'too_many_featured';
  END IF;
  IF (SELECT count(DISTINCT id) FROM unnest(p_result_ids) AS r (id)) <> coalesce(cardinality(p_result_ids), 0) THEN
    RETURN 'duplicate_look';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_result_ids) AS r (id) WHERE NOT nuno_result_public(p_user_id, r.id)
  ) THEN
    RETURN 'look_not_public';
  END IF;
  DELETE FROM featured_looks f WHERE f.user_id = p_user_id;
  INSERT INTO featured_looks (user_id, result_id, slot)
  SELECT p_user_id, r.id, r.n FROM unnest(p_result_ids) WITH ORDINALITY AS r (id, n);
  RETURN NULL;
END;
$$;

-- 계정 공개 범위. 빈 값은 아직 정하지 않은 상태다.
CREATE FUNCTION nuno_user_visibility(p_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT profile_visibility FROM users WHERE id = p_user_id;
$$;

-- 설정 「공개 범위」 시트에서 고른 값.
CREATE FUNCTION nuno_set_user_visibility(p_user_id uuid, p_visibility text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_visibility IS NULL OR p_visibility NOT IN ('public', 'only_me') THEN
    RAISE EXCEPTION '계정 공개 범위는 public, only_me 가운데 하나다' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '사용자가 없다' USING ERRCODE = 'P0002';
  END IF;
  IF NOT nuno_lookbook_visibility_on() THEN
    RETURN 'switch_off';
  END IF;
  UPDATE users SET profile_visibility = p_visibility WHERE id = p_user_id;
  RETURN NULL;
END;
$$;

-- 앱이 기기 생년월일로 정한 첫 값. 빈 값일 때만 쓴다. 다른 기기에서 사용자가 고른 값을 덮지 않는다.
-- 지금 저장된 값을 돌려준다.
CREATE FUNCTION nuno_init_user_visibility(p_user_id uuid, p_visibility text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_current text;
BEGIN
  IF p_visibility IS NULL OR p_visibility NOT IN ('public', 'only_me') THEN
    RAISE EXCEPTION '계정 공개 범위는 public, only_me 가운데 하나다' USING ERRCODE = '22023';
  END IF;
  SELECT u.profile_visibility INTO v_current FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '사용자가 없다' USING ERRCODE = 'P0002';
  END IF;
  IF v_current IS NULL AND nuno_lookbook_visibility_on() THEN
    UPDATE users SET profile_visibility = p_visibility WHERE id = p_user_id;
    v_current := p_visibility;
  END IF;
  RETURN v_current;
END;
$$;

-- 보는 사람에게 주인의 룩이 열리는지. 보는 사람이 빈 값(로그인 안 함)이면 차단은 보지 않는다.
CREATE FUNCTION nuno_profile_open(p_owner_id uuid, p_viewer_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT nuno_lookbook_visibility_on()
    AND EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = p_owner_id AND u.status = 'active' AND u.profile_visibility = 'public'
    )
    AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = p_viewer_id AND b.blocked_id = p_owner_id)
         OR (b.blocker_id = p_owner_id AND b.blocked_id = p_viewer_id)
    );
$$;

-- 남이 볼 룩북과 룩 줄. 책장 순서, 룩북 안에서는 최근 저장 순이다.
CREATE FUNCTION nuno_visible_lookbook_looks(p_owner_id uuid, p_viewer_id uuid)
RETURNS TABLE (
  lookbook_id uuid, lookbook_title text, look_id uuid, result_id uuid, r2_key text, saved_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b.id, b.title, l.id, l.result_id, g.r2_key, l.saved_at
  FROM looks l
  JOIN lookbooks b ON b.user_id = l.user_id AND b.id = l.lookbook_id
  JOIN generation_results g ON g.user_id = l.user_id AND g.id = l.result_id
  WHERE nuno_profile_open(p_owner_id, p_viewer_id)
    AND l.user_id = p_owner_id
    AND nuno_look_row_public(l.id)
  ORDER BY b.sort_order, b.created_at, b.id, l.saved_at DESC, l.id;
$$;

-- 남이 볼 대표 룩을 순서대로. 저장된 줄을 그대로 믿지 않고 결과마다 공개인지 다시 본다.
CREATE FUNCTION nuno_visible_featured_looks(p_owner_id uuid, p_viewer_id uuid)
RETURNS TABLE (result_id uuid, slot integer, r2_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.result_id, (row_number() OVER (ORDER BY f.slot))::int, g.r2_key
  FROM featured_looks f
  JOIN generation_results g ON g.user_id = f.user_id AND g.id = f.result_id
  WHERE nuno_profile_open(p_owner_id, p_viewer_id)
    AND f.user_id = p_owner_id
    AND nuno_result_public(p_owner_id, f.result_id)
  ORDER BY f.slot;
$$;

-- 칸 단위 권한. 공개 범위 칸은 위 함수로만 바뀐다.
REVOKE INSERT, UPDATE ON lookbooks, looks FROM nuno_api;
GRANT INSERT (id, user_id, title, sort_order, created_at, tags) ON lookbooks TO nuno_api;
GRANT UPDATE (title, tags, sort_order) ON lookbooks TO nuno_api;
GRANT INSERT (id, user_id, lookbook_id, result_id, is_favorite, worn_items, saved_at, twin_version)
  ON looks TO nuno_api;
GRANT UPDATE (is_favorite) ON looks TO nuno_api;

REVOKE EXECUTE ON FUNCTION nuno_look_row_public(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_result_public(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_prune_featured_looks(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_lookbook_visibility_on() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_lookbook_visibility(uuid, uuid, text, uuid[]) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_look_public(uuid, uuid, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_publish_look(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_move_look(uuid, uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_featured_looks(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_featured_looks(uuid, uuid[], integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_user_visibility(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_user_visibility(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_init_user_visibility(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_profile_open(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_visible_lookbook_looks(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_visible_featured_looks(uuid, uuid) FROM PUBLIC;

-- 룩 목록이 줄과 결과의 공개 여부를 낼 때 부른다. 호출자 권한으로 돌아 nuno_api 가 읽을 수 있는 칸만 본다.
GRANT EXECUTE ON FUNCTION nuno_look_row_public(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_result_public(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_lookbook_visibility(uuid, uuid, text, uuid[]) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_look_public(uuid, uuid, boolean) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_publish_look(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_move_look(uuid, uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_featured_looks(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_featured_looks(uuid, uuid[], integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_user_visibility(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_user_visibility(uuid, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_init_user_visibility(uuid, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_visible_lookbook_looks(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_visible_featured_looks(uuid, uuid) TO nuno_api;
