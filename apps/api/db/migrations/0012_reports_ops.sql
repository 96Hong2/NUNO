-- 판 12: 신고, 결과 숨김, 기능 스위치 둘, 운영 기록과 운영자 역할.
-- 신고는 완성 룩 결과를 대상으로 받는다. 같은 사람이 같은 결과를 두 번 신고하지 못한다.
-- 「아동 안전이 걱정돼요」 와 「성적이거나 불쾌해요」 신고는 그 결과를 바로 숨긴다.
-- 운영자가 24시간 안에 처리하지 않은 신고가 있으면 예약 작업이 「공유 링크 만들기」 스위치를 끈다.
-- 스위치는 운영 명령(관리 계정 → SET ROLE nuno_ops)으로만 바꾸고, 바꾼 기록을 moderation_events 에 남긴다.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'nuno_ops') THEN
    RAISE EXCEPTION 'nuno_ops 역할이 없다. db/setup.sql 을 먼저 돌린다';
  END IF;
END;
$$;

-- 결과 숨김. 신고로 숨긴 결과와 계정 삭제 신청으로 숨긴 결과를 나눠 적는다.
-- 숨긴 결과는 룩북, 룩 상세, 작업 조회에서 빠지고 저장과 복사가 404 다.
ALTER TABLE generation_results
  ADD COLUMN hidden_at timestamptz,
  ADD COLUMN hidden_reason text CHECK (hidden_reason IN ('report', 'deletion_pending')),
  ADD CONSTRAINT generation_results_hidden_check CHECK ((hidden_at IS NULL) = (hidden_reason IS NULL));
GRANT SELECT (hidden_at) ON generation_results TO nuno_api;

-- 공유 링크 두 스위치. 공유 링크 화면(T9)이 생기기 전까지 꺼 둔다.
INSERT INTO feature_switches (key, enabled, reason, updated_by) VALUES
  ('create_share_link', false, '공유 링크 화면 출시 전', 'migration'),
  ('view_share_link', false, '공유 링크 화면 출시 전', 'migration');

-- 신고. 신고한 사람을 지우면 reporter_id 가 비고, 결과를 지우면 target_result_id 가 빈 채 신고 기록은 남는다.
-- 신고된 사람의 사용자 ID 는 두지 않는다. 대상 종류는 공유 링크(T9)를 더할 때 늘린다.
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES users (id) ON DELETE SET NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('generation_result')),
  target_result_id uuid REFERENCES generation_results (id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (reason IN ('child_safety', 'impersonation', 'identity_theft',
    'personal_info', 'seen_outside', 'sexual', 'rights_infringement', 'other')),
  -- 「앱 밖에서 봤어요」 에서만 받는 본 곳의 주소.
  seen_url text CHECK (seen_url IS NULL OR (reason = 'seen_outside'
    AND char_length(seen_url) BETWEEN 1 AND 2000)),
  created_at timestamptz NOT NULL,
  -- 운영자가 처리한 시각. 운영자가 관리 계정으로 적는다.
  handled_at timestamptz,
  -- 24시간 안에 처리하지 않아 예약 작업이 운영자에게 알린 시각.
  escalated_at timestamptz,
  UNIQUE (reporter_id, target_kind, target_result_id)
);
CREATE INDEX reports_open ON reports (created_at) WHERE handled_at IS NULL AND escalated_at IS NULL;
CREATE INDEX reports_target_result ON reports (target_result_id);

-- 운영 기록. 스위치를 바꾼 사람(관리 계정 이름이나 worker 단계 이름)과 까닭을 남긴다. 사용자 ID 는 두지 않는다.
CREATE TABLE moderation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('switch_changed')),
  switch_key text NOT NULL REFERENCES feature_switches (key),
  enabled boolean NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  actor text NOT NULL CHECK (char_length(actor) BETWEEN 1 AND 128),
  -- 신고 밀림으로 스위치를 껐을 때 그 신고.
  report_id uuid REFERENCES reports (id),
  created_at timestamptz NOT NULL
);

REVOKE ALL ON reports, moderation_events FROM PUBLIC;
GRANT SELECT ON reports, moderation_events, feature_switches TO nuno_ops;

-- 신고 한 건을 받는다. 같은 신고자의 요청은 사용자 행 잠금으로 줄을 세운다.
-- 확인 순서는 계정 상태 → 이미 신고함 → 대상 있음이다. 숨긴 결과도 신고 대상으로는 있는 것으로 본다.
-- 바로 숨기는 사유면 결과를 숨기고 outcome 이 hidden 이다. 계정 삭제 신청으로 숨긴 결과도 신고 숨김으로 바꿔,
-- 삭제를 취소해도 다시 보이지 않게 한다. 결과 주인의 사용자 행은 잠그지 않는다(두 사용자 행을 함께 잠그지 않게).
CREATE FUNCTION nuno_submit_report(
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
    outcome := 'hidden';
  ELSE
    outcome := 'created';
  END IF;
  RETURN NEXT;
END;
$$;

-- 24시간 넘게 처리하지 않은 신고 한 건에 알린 시각을 적고 「공유 링크 만들기」 를 끈다.
-- 스위치가 이미 꺼져 있으면 기록을 더하지 않는다. 밀린 신고가 없으면 행을 주지 않는다.
-- 예약 작업이 행이 없을 때까지 되풀이해 부르고, 받은 신고마다 운영자에게 알린다.
CREATE FUNCTION nuno_escalate_next_report(p_now timestamptz)
RETURNS TABLE (escalated_report uuid, turned_off boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT r.id INTO v_id
  FROM reports r
  WHERE r.handled_at IS NULL AND r.escalated_at IS NULL
    AND r.created_at <= p_now - interval '24 hours'
  ORDER BY r.created_at, r.id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE reports r SET escalated_at = p_now WHERE r.id = v_id;
  UPDATE feature_switches f
  SET enabled = false, reason = '신고 처리 지연', updated_by = 'worker:report_escalation',
      updated_at = p_now
  WHERE f.key = 'create_share_link' AND f.enabled;
  turned_off := FOUND;
  IF turned_off THEN
    INSERT INTO moderation_events (kind, switch_key, enabled, reason, actor, report_id, created_at)
    VALUES ('switch_changed', 'create_share_link', false, '신고 처리 지연',
      'worker:report_escalation', v_id, p_now);
  END IF;
  escalated_report := v_id;
  RETURN NEXT;
END;
$$;

-- 운영 명령의 스위치 바꾸기. 바꾼 사람은 실제로 접속한 관리 계정(session_user)이다.
-- 없는 키와 빈 까닭은 22023 으로 막는다. 값이 바뀌었으면 true 다. 기록은 바뀌지 않아도 남긴다.
CREATE FUNCTION nuno_ops_set_switch(p_key text, p_enabled boolean, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_reason text := btrim(coalesce(p_reason, ''));
  v_old boolean;
BEGIN
  IF char_length(v_reason) = 0 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION '까닭은 1자에서 500자까지 적는다' USING ERRCODE = '22023';
  END IF;
  SELECT f.enabled INTO v_old FROM feature_switches f WHERE f.key = p_key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '없는 스위치다: %', p_key USING ERRCODE = '22023';
  END IF;
  UPDATE feature_switches f
  SET enabled = p_enabled, reason = v_reason, updated_by = session_user, updated_at = now()
  WHERE f.key = p_key;
  INSERT INTO moderation_events (kind, switch_key, enabled, reason, actor, created_at)
  VALUES ('switch_changed', p_key, p_enabled, v_reason, session_user, now());
  RETURN v_old IS DISTINCT FROM p_enabled;
END;
$$;

-- 판 6 동작에 더해, 숨긴 결과는 저장하지 않고 NULL 이다.
CREATE OR REPLACE FUNCTION nuno_keep_result(
  p_user_id uuid,
  p_job_id uuid,
  p_kept_key text,
  p_worn_items jsonb,
  p_now timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_result generation_results%ROWTYPE;
  v_look uuid;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  SELECT r.* INTO v_result
  FROM generation_results r JOIN generation_jobs j ON j.id = r.job_id
  WHERE r.job_id = p_job_id AND r.user_id = p_user_id AND j.status = 'succeeded'
  FOR UPDATE OF r;
  IF NOT FOUND OR v_result.storage_state = 'deleted' OR v_result.hidden_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF v_result.storage_state = 'gen30' AND v_result.delete_due_at <= p_now THEN
    RETURN NULL;
  END IF;

  IF v_result.storage_state = 'gen30' THEN
    UPDATE generation_results
    SET storage_state = 'kept', r2_key = p_kept_key, delete_due_at = NULL
    WHERE id = v_result.id;
  END IF;

  INSERT INTO looks (user_id, lookbook_id, result_id, worn_items, saved_at)
  VALUES (p_user_id, NULL, v_result.id, coalesce(p_worn_items, '[]'::jsonb), p_now)
  ON CONFLICT (user_id, lookbook_id, result_id) DO NOTHING
  RETURNING id INTO v_look;
  IF v_look IS NULL THEN
    SELECT l.id INTO v_look FROM looks l
    WHERE l.user_id = p_user_id AND l.lookbook_id IS NULL AND l.result_id = v_result.id;
  END IF;
  RETURN v_look;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_submit_report(uuid, uuid, text, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_escalate_next_report(timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_ops_set_switch(text, boolean, text) TO nuno_ops;
