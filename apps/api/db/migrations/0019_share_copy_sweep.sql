-- 판 19: 닫힌 공유 링크의 사본 지우기.
-- 공유 중지, 신고, 삭제 신청(revoked_at), 만료일 지남(expires_at), 주인 계정 정지(users.status)로
-- 닫힌 링크 가운데 사본이 남은 것을 worker 예약 단계가 찾아 파일을 지우고 copy_deleted_at 을 적는다.
-- 예약 단계가 1분마다 돌아 닫힌 뒤 하루 안에 지운다. 사본을 지운 링크는 nuno_open_share_link 가 닫는다.
-- 행이 지워진 링크의 사본은 판 18 share_copy_trash 가 맡는다.

CREATE INDEX share_links_copy_left ON share_links (expires_at) WHERE copy_deleted_at IS NULL;

-- 닫혔는데 사본이 남은 링크를 오래된 것부터 p_limit 개 준다.
-- 만든 지 10분이 안 된 링크는 고르지 않는다. 만들기 주소가 사본을 쓰기 전에 닫힌 링크를 가져가면
-- 없는 파일을 지우고 시각을 적어, 뒤에 쓴 사본을 지울 줄이 남지 않기 때문이다.
CREATE FUNCTION nuno_share_copies_due(p_now timestamptz, p_limit integer)
RETURNS TABLE (link_id uuid, copy_r2_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.copy_r2_key
  FROM share_links s
  JOIN users u ON u.id = s.user_id
  WHERE s.copy_deleted_at IS NULL
    AND s.created_at <= p_now - interval '10 minutes'
    AND (s.revoked_at IS NOT NULL OR s.expires_at <= p_now OR u.status <> 'active')
  ORDER BY least(s.revoked_at, s.expires_at), s.id
  LIMIT greatest(p_limit, 0);
$$;

-- 사본 파일을 지운 링크에 시각을 적는다. 이미 적었으면 그대로 둔다.
CREATE FUNCTION nuno_share_copy_deleted(p_link_id uuid, p_now timestamptz)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE share_links s SET copy_deleted_at = p_now
  WHERE s.id = p_link_id AND s.copy_deleted_at IS NULL;
$$;

REVOKE EXECUTE ON FUNCTION nuno_share_copies_due(timestamptz, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_share_copy_deleted(uuid, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_share_copies_due(timestamptz, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_share_copy_deleted(uuid, timestamptz) TO nuno_api;
