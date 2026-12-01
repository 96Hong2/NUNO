-- 판 18: 공유 링크 행이 지워질 때 사본 키를 남긴다.
-- 룩이나 결과를 지우면 share_links 행이 CASCADE 로 함께 지워져, 사본 파일을 가리키는 행이 사라진다.
-- 지운 행의 사본 키를 share_copy_trash 에 남기고, worker 예약 단계가 파일을 지운 뒤 그 줄을 지운다.
-- 계정 삭제 확정 중인 사용자는 남기지 않는다. 확정 준비가 u/<사용자 ID>/ 접두어로 사본을 이미 지웠고,
-- 이 표에 사용자 ID 가 든 키를 남기지 않기 위해서다.

CREATE TABLE share_copy_trash (
  copy_r2_key text PRIMARY KEY CHECK (char_length(copy_r2_key) BETWEEN 1 AND 512),
  queued_at timestamptz NOT NULL
);
REVOKE ALL ON share_copy_trash FROM PUBLIC;

CREATE FUNCTION nuno_share_link_deleted() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.copy_deleted_at IS NULL AND NOT EXISTS (
    SELECT 1 FROM users u WHERE u.id = OLD.user_id AND u.deletion_started_at IS NOT NULL
  ) THEN
    INSERT INTO share_copy_trash (copy_r2_key, queued_at)
    VALUES (OLD.copy_r2_key, statement_timestamp())
    ON CONFLICT (copy_r2_key) DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION nuno_share_link_deleted() FROM PUBLIC;

CREATE TRIGGER share_links_keep_copy_key
  AFTER DELETE ON share_links
  FOR EACH ROW EXECUTE FUNCTION nuno_share_link_deleted();

-- 지울 사본 키를 먼저 남은 것부터 p_limit 개 준다.
CREATE FUNCTION nuno_share_copy_trash_next(p_limit integer)
RETURNS TABLE (copy_r2_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.copy_r2_key FROM share_copy_trash t
  ORDER BY t.queued_at, t.copy_r2_key
  LIMIT greatest(p_limit, 0);
$$;

-- 파일을 지운 키의 줄을 지운다. 없는 키여도 오류가 아니다.
CREATE FUNCTION nuno_share_copy_trash_done(p_key text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM share_copy_trash t WHERE t.copy_r2_key = p_key;
$$;

GRANT EXECUTE ON FUNCTION nuno_share_copy_trash_next(integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_share_copy_trash_done(text) TO nuno_api;
