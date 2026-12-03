-- 판 24: 공유 링크 만료를 없앤다.
-- 새 링크는 만료 시각 없이 만들고, 이 판을 적용할 때 아직 열려 있는 링크의 만료 시각도 지운다.
-- 이미 만료됐거나 닫힌 링크는 그대로 둔다. 공유 중지, 신고, 계정 삭제 신청, 주인 정지로 닫는 것은 그대로다.
-- 같은 룩에 열린 링크가 있으면 다시 공유해도 새로 만들지 않고 그 링크를 준다.
-- 판 19 의 사본 지우기 조건(`expires_at <= p_now`)은 만료 시각이 비면 걸리지 않아 고치지 않는다.

ALTER TABLE share_links ALTER COLUMN expires_at DROP NOT NULL;

UPDATE share_links
SET expires_at = NULL
WHERE revoked_at IS NULL AND copy_deleted_at IS NULL AND expires_at > now();

-- 판 17 과 같고, 만료 시각이 비어 있으면 만료로 보지 않는다.
CREATE OR REPLACE FUNCTION nuno_open_share_link(p_token text, p_viewer_id uuid, p_now timestamptz)
RETURNS share_links
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT s.*
  FROM share_links s
  JOIN users u ON u.id = s.user_id
  JOIN generation_results g ON g.id = s.result_id
  WHERE s.token = p_token
    AND EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'view_share_link' AND f.enabled)
    AND s.revoked_at IS NULL
    AND (s.expires_at IS NULL OR s.expires_at > p_now)
    AND s.copy_deleted_at IS NULL
    AND u.status = 'active'
    AND g.hidden_at IS NULL
    AND g.storage_state = 'kept'
    AND NOT EXISTS (
      SELECT 1 FROM blocks b WHERE b.blocker_id = p_viewer_id AND b.blocked_id = s.user_id
    );
$$;

-- 판 17 과 서명이 같다. 일수가 비어 있으면 만료 없는 링크를 만든다.
-- 일수를 주면 지금처럼 1, 7, 30 만 받는다. 앱은 일수를 보내지 않고 API 는 늘 비워 넘긴다.
CREATE OR REPLACE FUNCTION nuno_create_share_link(
  p_user_id uuid,
  p_look_id uuid,
  p_link_id uuid,
  p_token text,
  p_client_request_id text,
  p_expires_in_days integer,
  p_copy_key text,
  p_now timestamptz
) RETURNS TABLE (
  link_id uuid,
  token text,
  created_at timestamptz,
  expires_at timestamptz,
  copy_r2_key text,
  result_key text,
  reused boolean,
  error_code text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_link share_links%ROWTYPE;
  v_result uuid;
  v_key text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::text,
      NULL::text, false, 'account_inactive'::text;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'create_share_link' AND f.enabled) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::text,
      NULL::text, false, 'switch_off'::text;
    RETURN;
  END IF;

  SELECT g.id, g.r2_key INTO v_result, v_key
  FROM looks l JOIN generation_results g ON g.id = l.result_id
  WHERE l.id = p_look_id AND l.user_id = p_user_id
    AND g.storage_state = 'kept' AND g.hidden_at IS NULL
  FOR SHARE OF g;
  IF v_result IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::text,
      NULL::text, false, 'not_found'::text;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM generation_results g WHERE g.user_id = p_user_id AND g.hidden_reason = 'report'
  ) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::text,
      NULL::text, false, 'report_blocked'::text;
    RETURN;
  END IF;

  SELECT s.* INTO v_link FROM share_links s
  WHERE s.user_id = p_user_id AND s.client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN QUERY SELECT v_link.id, v_link.token, v_link.created_at, v_link.expires_at,
      v_link.copy_r2_key, NULL::text, true, NULL::text;
    RETURN;
  END IF;
  -- 같은 룩에 열린 링크가 있으면 요청 ID 가 달라도 그 링크를 준다. 사본도 새로 쓰지 않는다.
  -- 공유를 중지했거나 닫힌 링크만 있으면 새로 만든다. 일수를 준 호출(API 는 쓰지 않는다)은 늘 새로 만든다.
  -- 같은 사용자의 호출은 위 users 행 잠금으로 줄을 서므로 열린 링크가 둘 생기지 않는다.
  IF p_expires_in_days IS NULL THEN
    SELECT s.* INTO v_link FROM share_links s
    WHERE s.user_id = p_user_id AND s.look_id = p_look_id
      AND s.revoked_at IS NULL AND s.copy_deleted_at IS NULL
      AND (s.expires_at IS NULL OR s.expires_at > p_now)
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT 1;
    IF FOUND THEN
      RETURN QUERY SELECT v_link.id, v_link.token, v_link.created_at, v_link.expires_at,
        v_link.copy_r2_key, NULL::text, true, NULL::text;
      RETURN;
    END IF;
  END IF;
  IF p_expires_in_days IS NOT NULL AND p_expires_in_days NOT IN (1, 7, 30) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz, NULL::text,
      NULL::text, false, 'invalid_expiry'::text;
    RETURN;
  END IF;

  INSERT INTO share_links (
    id, token, user_id, look_id, result_id, client_request_id, created_at, expires_at, copy_r2_key
  )
  VALUES (
    p_link_id, p_token, p_user_id, p_look_id, v_result, p_client_request_id, p_now,
    p_now + make_interval(days => p_expires_in_days), p_copy_key
  )
  RETURNING * INTO v_link;
  RETURN QUERY SELECT v_link.id, v_link.token, v_link.created_at, v_link.expires_at,
    v_link.copy_r2_key, v_key, false, NULL::text;
END;
$$;
