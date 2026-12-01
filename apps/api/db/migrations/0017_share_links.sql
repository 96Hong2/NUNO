-- 판 17: 공유 링크, 링크로 신고와 차단, 신고 출처.
-- 링크는 저장한 룩(looks 행)에서만 만든다. 토큰과 사본 키는 API 가 만들어 넘기고, 사본은 행을 넣은 뒤 쓴다.
-- 받는 화면은 요청마다 「공유 링크 보기」 스위치, 공유 중지, 만료일, 주인 계정 상태, 결과 숨김, 사본 지움을 본다.
-- 공유 중지는 주인(owner), 바로 숨기는 신고(report), 계정 삭제 신청(deletion) 셋이 적는다.
-- 계정 정지는 중지를 적지 않고 주인 상태 확인으로 닫는다.
-- 표는 nuno_api 에 열지 않고 함수만 준다. 사용자 ID 는 API 가 세션에서 얻은 값만 넘긴다.

CREATE TABLE share_links (
  id uuid PRIMARY KEY,
  -- API 가 만든 24바이트 난수의 base64url. 「내 공유 링크」 에서 다시 복사하도록 그대로 둔다.
  token text NOT NULL UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  -- 계정 삭제 확정이 looks, generation_results, users 를 차례로 지우므로 셋 다 CASCADE 다.
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  look_id uuid NOT NULL REFERENCES looks (id) ON DELETE CASCADE,
  result_id uuid NOT NULL REFERENCES generation_results (id) ON DELETE CASCADE,
  -- 앱이 「링크를 만들까요?」 시트를 열 때 만든 값. 연타해도 링크는 하나다.
  client_request_id text NOT NULL CHECK (char_length(client_request_id) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('owner', 'report', 'deletion')),
  -- 받는 화면 HTML 을 연 횟수. 미리보기 봇과 그림 주소는 세지 않는다.
  open_count integer NOT NULL DEFAULT 0 CHECK (open_count >= 0),
  -- 「AI 생성」 을 얹은 사본의 키. 닫힌 링크의 사본은 예약 단계가 지우고 시각을 적는다.
  copy_r2_key text NOT NULL CHECK (char_length(copy_r2_key) BETWEEN 1 AND 512),
  copy_deleted_at timestamptz,
  UNIQUE (user_id, client_request_id),
  CHECK (expires_at > created_at),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX share_links_user ON share_links (user_id, created_at DESC);
CREATE INDEX share_links_result ON share_links (result_id);
CREATE INDEX share_links_look ON share_links (look_id);

REVOKE ALL ON share_links FROM PUBLIC;

-- 신고 출처. 웹 받는 화면 신고는 로그인이 없어 신고자가 비어 있다.
ALTER TABLE reports
  ADD COLUMN source text NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'web')),
  ADD CONSTRAINT reports_web_anonymous CHECK (source = 'app' OR reporter_id IS NULL);

-- 받는 화면이 열리는 링크 한 줄. 열기 판정과 토큰 신고가 같은 조건을 쓴다.
-- 스위치, 중지, 만료, 주인 계정 상태, 결과 숨김, 사본 지움 가운데 하나라도 걸리거나
-- 보는 사람이 주인을 차단했으면 비어 있다(모든 열이 NULL).
-- 정지한 주인의 사본은 예약 단계가 지우므로, 정지를 풀어도 사본을 지운 링크는 닫힌 채다.
CREATE FUNCTION nuno_open_share_link(p_token text, p_viewer_id uuid, p_now timestamptz)
RETURNS share_links
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT s.*
  FROM share_links s
  JOIN users u ON u.id = s.user_id
  JOIN generation_results g ON g.id = s.result_id
  WHERE s.token = p_token
    AND EXISTS (SELECT 1 FROM feature_switches f WHERE f.key = 'view_share_link' AND f.enabled)
    AND s.revoked_at IS NULL
    AND s.expires_at > p_now
    AND s.copy_deleted_at IS NULL
    AND u.status = 'active'
    AND g.hidden_at IS NULL
    AND g.storage_state = 'kept'
    AND NOT EXISTS (
      SELECT 1 FROM blocks b WHERE b.blocker_id = p_viewer_id AND b.blocked_id = s.user_id
    );
$$;
REVOKE EXECUTE ON FUNCTION nuno_open_share_link(text, uuid, timestamptz) FROM PUBLIC;

-- 링크 하나를 만든다. 거절은 예외가 아니라 error_code 로 돌려준다.
-- 확인 순서: 계정 상태 → 「공유 링크 만들기」 스위치 → 룩과 결과 → 신고로 숨긴 결과가 있는 계정 →
-- 같은 요청 ID → 만료일(1, 7, 30일). 같은 요청 ID 면 처음 만든 링크를 그대로 주고 reused 가 true 다.
-- result_key 는 새로 넣었을 때만 준다. API 는 이 값이 있을 때만 그 원본으로 p_copy_key 사본을 쓰므로,
-- 연타와 거절에서 행 없는 사본이 생기지 않는다. 토큰은 사본을 다 쓴 뒤에 앱에 준다.
-- 결과 행을 FOR SHARE 로 잠가, 그 결과를 숨기는 신고와 줄을 세운다.
-- 신고가 먼저면 not_found 이고, 만들기가 먼저면 신고의 링크 중지가 새 링크를 본다.
CREATE FUNCTION nuno_create_share_link(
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
  IF p_expires_in_days IS NULL OR p_expires_in_days NOT IN (1, 7, 30) THEN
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

-- 사본 쓰기에 실패한 링크를 지운다. 토큰을 앱에 주기 전이라 아무도 열지 않은 링크다.
-- 열리지 않았고(open_count 0) 닫히지 않은 내 링크만 지운다. 그 사이 신고로 닫혔으면 행을 두고
-- 사본 지우기 예약 단계가 맡는다. 같은 요청 ID 로 다시 부르면 새 링크를 만든다.
CREATE FUNCTION nuno_discard_share_link(p_user_id uuid, p_link_id uuid)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM share_links s
  WHERE s.id = p_link_id AND s.user_id = p_user_id AND s.revoked_at IS NULL AND s.open_count = 0;
  IF FOUND THEN
    RETURN 'discarded';
  END IF;
  RETURN 'not_found';
END;
$$;

-- 내 공유 링크. 최근에 만든 링크가 위다. 닫힌 링크와 만료된 링크도 함께 준다.
-- result_key 는 카드 그림용 원본 키이고, 결과를 숨겼으면 비어 있다.
CREATE FUNCTION nuno_list_share_links(p_user_id uuid)
RETURNS TABLE (
  link_id uuid,
  token text,
  look_id uuid,
  created_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  open_count integer,
  result_key text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT s.id, s.token, s.look_id, s.created_at, s.expires_at, s.revoked_at, s.revoke_reason,
    s.open_count, CASE WHEN g.hidden_at IS NULL THEN g.r2_key END
  FROM share_links s JOIN generation_results g ON g.id = s.result_id
  WHERE s.user_id = p_user_id
  ORDER BY s.created_at DESC, s.id;
$$;

-- 「공유 중지」. 내 링크가 아니면 not_found, 이미 닫혔으면 already_closed 이고 처음 까닭을 그대로 둔다.
CREATE FUNCTION nuno_revoke_share_link(p_user_id uuid, p_link_id uuid, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_revoked timestamptz;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  SELECT s.revoked_at INTO v_revoked FROM share_links s
  WHERE s.id = p_link_id AND s.user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_revoked IS NOT NULL THEN
    RETURN 'already_closed';
  END IF;
  UPDATE share_links s SET revoked_at = p_now, revoke_reason = 'owner' WHERE s.id = p_link_id;
  RETURN 'revoked';
END;
$$;

-- 받는 화면 열기 판정. nuno_open_share_link 가 비면 행이 없다.
-- 걸린 까닭은 돌려주지 않는다. 주인, 룩, 결과의 ID 도 돌려주지 않는다.
-- 입은 옷은 문자열 name 과 category 만 고른다. p_count 가 true 면 조회 수를 1 올린다.
CREATE FUNCTION nuno_view_share_link(
  p_token text,
  p_viewer_id uuid,
  p_count boolean,
  p_now timestamptz
) RETURNS TABLE (worn_items jsonb, created_at timestamptz, expires_at timestamptz, copy_r2_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_link share_links%ROWTYPE;
  v_worn jsonb;
BEGIN
  v_link := nuno_open_share_link(p_token, p_viewer_id, p_now);
  IF v_link.id IS NULL THEN
    RETURN;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', left(e ->> 'name', 100),
      'category', CASE WHEN jsonb_typeof(e -> 'category') = 'string'
        THEN left(e ->> 'category', 40) END
    ) ORDER BY t.ord), '[]'::jsonb)
  INTO v_worn
  FROM looks l,
    jsonb_array_elements(CASE WHEN jsonb_typeof(l.worn_items) = 'array'
      THEN l.worn_items ELSE '[]'::jsonb END) WITH ORDINALITY AS t(e, ord)
  WHERE l.id = v_link.look_id
    AND jsonb_typeof(e) = 'object' AND jsonb_typeof(e -> 'name') = 'string';

  IF p_count THEN
    UPDATE share_links s SET open_count = s.open_count + 1 WHERE s.id = v_link.id;
  END IF;
  RETURN QUERY SELECT v_worn, v_link.created_at, v_link.expires_at, v_link.copy_r2_key;
END;
$$;

-- 링크 주인을 차단한다. 자기 링크면 self, 없는 토큰이면 not_found 다. 이미 차단했어도 blocked 다.
-- 상대 사용자 ID 는 돌려주지 않는다.
CREATE FUNCTION nuno_block(p_user_id uuid, p_token text, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_owner uuid;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  SELECT s.user_id INTO v_owner FROM share_links s WHERE s.token = p_token;
  IF v_owner IS NULL THEN
    RETURN 'not_found';
  END IF;
  IF v_owner = p_user_id THEN
    RETURN 'self';
  END IF;
  INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (p_user_id, v_owner, p_now)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
  RETURN 'blocked';
END;
$$;

-- 판 12 동작에 더해, 바로 숨기는 사유면 그 결과의 열린 공유 링크를 모두 report 로 중지한다.
-- 다른 사유는 사람이 확인할 때까지 링크를 그대로 둔다.
CREATE OR REPLACE FUNCTION nuno_submit_report(
  p_user_id uuid,
  p_result_id uuid,
  p_reason text,
  p_seen_url text,
  p_now timestamptz
) RETURNS TABLE (report_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
  v_id uuid;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    outcome := 'account_inactive';
    RETURN NEXT;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM reports r
    WHERE r.reporter_id = p_user_id AND r.target_kind = 'generation_result'
      AND r.target_result_id = p_result_id
  ) THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM generation_results g WHERE g.id = p_result_id) THEN
    outcome := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO reports (reporter_id, target_kind, target_result_id, reason, seen_url, created_at)
  VALUES (p_user_id, 'generation_result', p_result_id, p_reason, p_seen_url, p_now)
  ON CONFLICT (reporter_id, target_kind, target_result_id) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    outcome := 'already_reported';
    RETURN NEXT;
    RETURN;
  END IF;

  report_id := v_id;
  IF p_reason IN ('child_safety', 'sexual') THEN
    UPDATE generation_results g
    SET hidden_at = coalesce(g.hidden_at, p_now), hidden_reason = 'report'
    WHERE g.id = p_result_id;
    UPDATE share_links s SET revoked_at = p_now, revoke_reason = 'report'
    WHERE s.result_id = p_result_id AND s.revoked_at IS NULL;
    outcome := 'hidden';
  ELSE
    outcome := 'created';
  END IF;
  RETURN NEXT;
END;
$$;

-- 공유 링크 받는 화면의 신고. 받는 화면이 열리는 링크만 받고, 닫힌 토큰은 not_found 다.
-- 앱 신고는 신고자를 보는 사람으로 보므로, 주인을 차단한 사람의 신고도 not_found 다.
-- p_user_id 가 있으면 앱 신고로 nuno_submit_report 를 그대로 부른다.
-- 같은 룩을 다른 링크로 다시 신고해도 결과 기준이라 already_reported 다.
-- p_user_id 가 비면 웹 신고다. 사유와 관계없이 숨기지 않고 사람이 확인한다.
-- 같은 결과에 처리하지 않은 웹 신고가 이미 있으면 새 행을 넣지 않고 duplicate 다.
CREATE FUNCTION nuno_report_share_link(
  p_user_id uuid,
  p_token text,
  p_reason text,
  p_seen_url text,
  p_now timestamptz
) RETURNS TABLE (report_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_result uuid;
  v_id uuid;
BEGIN
  v_result := (nuno_open_share_link(p_token, p_user_id, p_now)).result_id;
  IF v_result IS NULL THEN
    outcome := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_user_id IS NOT NULL THEN
    RETURN QUERY SELECT * FROM nuno_submit_report(p_user_id, v_result, p_reason, p_seen_url, p_now);
    RETURN;
  END IF;

  -- 같은 결과의 웹 신고를 줄 세운다. 이 잠금 하나만 잡으므로 사용자 행 잠금 순서와 엇갈리지 않는다.
  PERFORM 1 FROM generation_results g WHERE g.id = v_result FOR UPDATE;
  SELECT r.id INTO v_id FROM reports r
  WHERE r.source = 'web' AND r.target_kind = 'generation_result'
    AND r.target_result_id = v_result AND r.handled_at IS NULL
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    report_id := v_id;
    outcome := 'duplicate';
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO reports (reporter_id, target_kind, target_result_id, reason, seen_url, created_at, source)
  VALUES (NULL, 'generation_result', v_result, p_reason, p_seen_url, p_now, 'web')
  RETURNING id INTO v_id;
  report_id := v_id;
  outcome := 'created';
  RETURN NEXT;
END;
$$;

-- 판 13 동작에 더해, 그 사용자의 열린 공유 링크를 모두 deletion 으로 중지한다.
-- 기한 안에 다시 로그인해 삭제를 취소해도 중지는 풀지 않는다.
CREATE OR REPLACE FUNCTION nuno_request_account_deletion(p_user_id uuid, p_now timestamptz)
RETURNS TABLE (deletion_due_at timestamptz, released_jobs integer, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  c_grace constant interval := interval '7 days';
  v_status text;
  v_job uuid;
  v_released integer := 0;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN QUERY SELECT NULL::timestamptz, 0, 'account_inactive'::text;
    RETURN;
  END IF;

  UPDATE users u
  SET status = 'deletion_pending',
      deletion_requested_at = p_now,
      deletion_due_at = p_now + c_grace,
      deletion_started_at = NULL
  WHERE u.id = p_user_id;

  UPDATE auth_sessions s SET revoked_at = p_now WHERE s.user_id = p_user_id AND s.revoked_at IS NULL;
  DELETE FROM devices d WHERE d.user_id = p_user_id;

  FOR v_job IN
    SELECT j.id FROM generation_jobs j
    WHERE j.user_id = p_user_id AND j.status = 'queued'
    ORDER BY j.created_at, j.id
    FOR UPDATE
  LOOP
    PERFORM nuno_job_release(v_job, 'account_deletion', p_now);
    v_released := v_released + 1;
  END LOOP;

  UPDATE generation_results g
  SET hidden_at = p_now, hidden_reason = 'deletion_pending'
  WHERE g.user_id = p_user_id AND g.hidden_at IS NULL;

  UPDATE share_links s SET revoked_at = p_now, revoke_reason = 'deletion'
  WHERE s.user_id = p_user_id AND s.revoked_at IS NULL;

  RETURN QUERY SELECT p_now + c_grace, v_released, NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_create_share_link(uuid, uuid, uuid, text, text, integer, text, timestamptz)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_discard_share_link(uuid, uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_list_share_links(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_revoke_share_link(uuid, uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_view_share_link(text, uuid, boolean, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_block(uuid, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_report_share_link(uuid, text, text, text, timestamptz) TO nuno_api;
