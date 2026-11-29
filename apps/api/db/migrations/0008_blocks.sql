-- 판 8: 사용자 차단.
-- 차단을 만드는 화면(공유 받는 화면)은 T9 에서 생긴다. 이 판은 「설정」 의 「차단 목록」 과 「차단 풀기」 만 연다.
-- 표는 nuno_api 에 열지 않고 함수 둘만 준다. 사용자 ID 는 API 가 세션에서 얻은 값만 넘긴다.
-- 계정을 지우면 차단한 쪽과 차단당한 쪽 행이 함께 지워진다(ON DELETE CASCADE).

CREATE TABLE blocks (
  blocker_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX blocks_blocked ON blocks (blocked_id);

REVOKE ALL ON blocks FROM PUBLIC;

-- 내가 차단한 사람. 최근에 차단한 사람이 위다. 이름은 서버 이름(users.nickname)이고 비어 있을 수 있다.
CREATE FUNCTION nuno_list_blocks(p_user_id uuid)
RETURNS TABLE (blocked_id uuid, nickname text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT b.blocked_id, u.nickname, b.created_at
  FROM blocks b JOIN users u ON u.id = b.blocked_id
  WHERE b.blocker_id = p_user_id
  ORDER BY b.created_at DESC, b.blocked_id;
$$;

-- 내 차단 한 줄을 푼다. 없는 줄이면 false 이고, 남의 차단은 건드리지 못한다.
CREATE FUNCTION nuno_unblock(p_user_id uuid, p_blocked_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM blocks b WHERE b.blocker_id = p_user_id AND b.blocked_id = p_blocked_id;
  RETURN FOUND;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_list_blocks(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_unblock(uuid, uuid) TO nuno_api;
