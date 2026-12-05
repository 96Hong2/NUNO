-- 판 27: 닉네임을 서버에 저장하고 다른 사용자와 겹치지 않게 한다.
-- 대소문자와 앞뒤 공백만 다른 닉네임은 같은 닉네임으로 본다. 고유 색인이 동시 저장을 하나로 줄인다.
-- 이미 같은 닉네임이 둘 있는 DB 에서는 색인을 만들지 못해 이 판이 실패한다. 판은 중복을 비우지 않는다.
-- nuno_api 에는 표 권한을 주지 않고 아래 세 함수의 실행 권한만 준다.
CREATE UNIQUE INDEX users_nickname_unique ON users (lower(btrim(nickname)))
  WHERE nickname IS NOT NULL;

-- 「중복 확인」. 다른 사용자가 쓰고 있으면 false 다. 자기 닉네임은 쓸 수 있다.
CREATE FUNCTION nuno_nickname_available(p_user_id uuid, p_nickname text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM users
    WHERE nickname IS NOT NULL
      AND lower(btrim(nickname)) = lower(btrim(p_nickname))
      AND id <> p_user_id
  );
$$;

-- 닉네임 저장. 사용자 행을 먼저 잠근다. 그 순간 다른 사용자가 먼저 가져갔으면 false 다.
-- 앞뒤 공백을 뺀 값이 1~20자가 아니면 22023 으로 거절한다(API 가 먼저 400 으로 거른다).
CREATE FUNCTION nuno_set_nickname(p_user_id uuid, p_nickname text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_nickname text := btrim(p_nickname);
BEGIN
  IF v_nickname IS NULL OR char_length(v_nickname) NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION '닉네임은 앞뒤 공백을 빼고 1~20자다' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '사용자가 없다' USING ERRCODE = 'P0002';
  END IF;
  BEGIN
    UPDATE users SET nickname = v_nickname WHERE id = p_user_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN false;
  END;
  RETURN true;
END;
$$;

-- 내 정보의 닉네임. 아직 정하지 않았으면 NULL 이다.
CREATE FUNCTION nuno_user_nickname(p_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT nickname FROM users WHERE id = p_user_id;
$$;

REVOKE EXECUTE ON FUNCTION nuno_nickname_available(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_set_nickname(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_user_nickname(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_nickname_available(uuid, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_set_nickname(uuid, text) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_user_nickname(uuid) TO nuno_api;
