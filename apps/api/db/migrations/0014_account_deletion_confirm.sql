-- 판 14: 계정 삭제 확정, 권리 처리 기록, Apple 토큰 철회 기록.
-- 확정은 예약 작업이 한 명씩 세 단계로 한다.
--   (1) nuno_deletion_start_next: 기한이 지난 삭제 대기 사용자 한 명을 골라 확정 시작 시각과 선점 기한을 적는다.
--       끝나지 않은 작업, 묶인 골드, 예약 상태 예산 시도가 있거나 다음 시도 시각이 미래면 고르지 않는다.
--   (2) worker 의 준비: 구매 목록 최종 대조, Apple 토큰 철회(nuno_deletion_credential, nuno_deletion_record_revoke),
--       파일 지우기. 실패하면 nuno_deletion_postpone 으로 다음 시도 시각을 뒤로 민다.
--   (3) nuno_deletion_confirm: 판 7 까지의 사용자 표를 차례로 지우고, 원장 연결을 끊고, 권리 처리 기록 한 줄을 넣고,
--       users 를 지운다. 판 8 뒤에 만든 표는 외래 키의 ON DELETE 동작(CASCADE, SET NULL)이 처리한다.
-- 잠금 순서는 판 5 그대로 사용자가 맨 먼저다. 함수 하나가 사용자 행 하나만 잠근다.

-- 확정 준비가 실패했거나 Apple 철회가 실패했을 때 다음 시도 시각. 이 시각 전에는 확정 시작 함수가 고르지 않는다.
ALTER TABLE users ADD COLUMN deletion_next_attempt_at timestamptz;

-- Apple 토큰 철회 기록. 철회에 성공하면 revoked_at, 실패하면 실패 횟수와 다음 철회 시각을 적는다.
ALTER TABLE apple_credentials
  ADD COLUMN revoked_at timestamptz,
  ADD COLUMN revoke_failures integer NOT NULL DEFAULT 0 CHECK (revoke_failures >= 0),
  ADD COLUMN next_revoke_at timestamptz;

-- 권리 처리 기록. 계정 삭제를 확정한 한 건마다 한 줄이다. 사용자 ID 와 사용자를 가리키는 값은 두지 않는다.
CREATE TABLE rights_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind = 'account_deletion'),
  requested_at timestamptz NOT NULL,
  completed_at timestamptz NOT NULL,
  apple_revoke text NOT NULL CHECK (apple_revoke IN ('revoked', 'failed', 'not_applicable')),
  retain_until timestamptz NOT NULL,
  CHECK (completed_at >= requested_at AND retain_until > completed_at)
);
CREATE INDEX rights_records_retain ON rights_records (retain_until);

REVOKE ALL ON rights_records FROM PUBLIC;

-- 판 2 동작에 더해, 다시 로그인해 새 토큰을 받으면 철회 기록을 비운다.
CREATE OR REPLACE FUNCTION nuno_store_apple_credential(p_user_id uuid, p_encrypted text, p_now timestamptz)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO apple_credentials (user_id, refresh_token_encrypted, created_at)
  VALUES (p_user_id, p_encrypted, p_now)
  ON CONFLICT (user_id) DO UPDATE
    SET refresh_token_encrypted = EXCLUDED.refresh_token_encrypted,
        created_at = EXCLUDED.created_at,
        revoked_at = NULL,
        revoke_failures = 0,
        next_revoke_at = NULL;
$$;

-- 확정을 시작할 수 있는 상태인가. 부르는 쪽이 users 행을 잠근 뒤 부른다.
CREATE FUNCTION nuno_deletion_blocked(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
      SELECT 1 FROM generation_jobs j
      WHERE j.user_id = p_user_id AND j.status IN ('queued', 'generating', 'checking')
    )
    OR EXISTS (SELECT 1 FROM gold_holds h WHERE h.user_id = p_user_id AND h.status = 'held')
    OR EXISTS (
      SELECT 1 FROM generation_attempts a JOIN generation_jobs j ON j.id = a.job_id
      WHERE j.user_id = p_user_id AND a.budget_status = 'reserved'
    );
$$;
REVOKE EXECUTE ON FUNCTION nuno_deletion_blocked(uuid) FROM PUBLIC;

-- (1) 확정 시작. 고를 사용자가 없으면 행이 없다.
-- 이 함수는 문장 하나로 불려 잠금이 곧 풀린다. 그래서 고른 사용자의 다음 시도 시각을 p_now + p_lease_seconds 로 적어
-- 선점 기한으로 쓴다. 그 시각까지는 다른 worker 가 같은 사용자를 고르지 않아 준비(Apple 철회 등)가 겹치지 않는다.
-- 준비가 실패하거나 철회가 실패하면 그 함수가 다음 시도 시각을 다시 적는다. 확정하면 사용자 행이 사라진다.
-- 확정 시작 시각은 처음 고를 때 한 번만 적는다. 이 값이 있으면 다시 로그인해도 삭제를 취소하지 않는다.
CREATE FUNCTION nuno_deletion_start_next(p_now timestamptz, p_lease_seconds integer)
RETURNS TABLE (user_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_user uuid;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds <= 0 THEN
    RAISE EXCEPTION '선점 기한은 0보다 큰 초다: %', p_lease_seconds;
  END IF;
  SELECT u.id INTO v_user
  FROM users u
  WHERE u.status = 'deletion_pending'
    AND u.deletion_due_at <= p_now
    AND (u.deletion_next_attempt_at IS NULL OR u.deletion_next_attempt_at <= p_now)
    AND NOT nuno_deletion_blocked(u.id)
  ORDER BY u.deletion_due_at, u.id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v_user IS NULL THEN
    RETURN;
  END IF;
  UPDATE users u
  SET deletion_started_at = coalesce(u.deletion_started_at, p_now),
      deletion_next_attempt_at = p_now + make_interval(secs => p_lease_seconds)
  WHERE u.id = v_user;
  RETURN QUERY SELECT v_user;
END;
$$;

-- 확정 대상이면 아직 철회하지 않은 Apple 토큰 암호문을 준다. 대상이 아니거나 철회할 토큰이 없으면 행이 없다.
CREATE FUNCTION nuno_deletion_credential(p_user_id uuid, p_now timestamptz)
RETURNS TABLE (refresh_token_encrypted text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.refresh_token_encrypted
  FROM apple_credentials c JOIN users u ON u.id = c.user_id
  WHERE c.user_id = p_user_id
    AND c.revoked_at IS NULL
    AND u.status = 'deletion_pending'
    AND u.deletion_started_at IS NOT NULL
    AND u.deletion_due_at <= p_now;
$$;

-- (2) Apple 철회 결과를 적는다. 실패하면 다음 철회 시각을 1분에서 두 배씩, 1시간까지 늘린다.
-- 신청 10일 전이면 확정을 그 시각까지 미룬다. 10일이 지났으면 give_up 이 true 이고 철회 없이 확정한다.
CREATE FUNCTION nuno_deletion_record_revoke(p_user_id uuid, p_revoked boolean, p_now timestamptz)
RETURNS TABLE (revoke_failures integer, next_revoke_at timestamptz, give_up boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  c_give_up_after constant interval := interval '10 days';
  v_requested timestamptz;
  v_failures integer;
  v_next timestamptz;
BEGIN
  SELECT u.deletion_requested_at INTO v_requested FROM users u
  WHERE u.id = p_user_id AND u.status = 'deletion_pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '삭제 대기 사용자가 아니다' USING ERRCODE = 'check_violation';
  END IF;

  IF p_revoked THEN
    UPDATE apple_credentials c SET revoked_at = p_now, next_revoke_at = NULL
    WHERE c.user_id = p_user_id;
    RETURN QUERY SELECT 0, NULL::timestamptz, false;
    RETURN;
  END IF;

  UPDATE apple_credentials c
  SET revoke_failures = c.revoke_failures + 1,
      next_revoke_at = p_now + least(
        make_interval(secs => 60 * power(2, least(c.revoke_failures, 10))),
        interval '1 hour'
      )
  WHERE c.user_id = p_user_id
  RETURNING c.revoke_failures, c.next_revoke_at INTO v_failures, v_next;

  IF v_requested + c_give_up_after <= p_now THEN
    RETURN QUERY SELECT v_failures, v_next, true;
    RETURN;
  END IF;
  UPDATE users u SET deletion_next_attempt_at = v_next WHERE u.id = p_user_id;
  RETURN QUERY SELECT v_failures, v_next, false;
END;
$$;

-- 준비가 실패했을 때 다음 시도 시각을 적는다. 확정을 시작한 삭제 대기 사용자만 바꾼다.
CREATE FUNCTION nuno_deletion_postpone(p_user_id uuid, p_until timestamptz)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE users u SET deletion_next_attempt_at = p_until
  WHERE u.id = p_user_id AND u.status = 'deletion_pending' AND u.deletion_started_at IS NOT NULL;
  RETURN FOUND;
END;
$$;

-- (3) 확정. 사용자 행을 잠그고 확정을 시작했고 기한이 지났는지, 끝나지 않은 일이 없는지 다시 본다.
-- Apple 자격이 있고 철회하지 않았으면 신청 10일이 지났을 때만 철회 실패로 확정한다.
-- 거절은 예외가 아니라 error_code 로 돌려준다. 성공하면 권리 처리 기록 ID 와 Apple 철회 결과를 준다.
CREATE FUNCTION nuno_deletion_confirm(p_user_id uuid, p_now timestamptz)
RETURNS TABLE (record_id uuid, apple_revoke text, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  c_give_up_after constant interval := interval '10 days';
  c_retain constant interval := interval '5 years';
  v_user users%ROWTYPE;
  v_credential apple_credentials%ROWTYPE;
  v_apple text;
  v_record uuid;
BEGIN
  SELECT * INTO v_user FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_user.status <> 'deletion_pending' OR v_user.deletion_started_at IS NULL
     OR v_user.deletion_due_at > p_now THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, 'not_due'::text;
    RETURN;
  END IF;
  IF nuno_deletion_blocked(p_user_id) THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, 'unfinished_work'::text;
    RETURN;
  END IF;

  SELECT * INTO v_credential FROM apple_credentials c WHERE c.user_id = p_user_id;
  IF NOT FOUND THEN
    v_apple := 'not_applicable';
  ELSIF v_credential.revoked_at IS NOT NULL THEN
    v_apple := 'revoked';
  ELSIF v_user.deletion_requested_at + c_give_up_after <= p_now THEN
    v_apple := 'failed';
  ELSE
    RETURN QUERY SELECT NULL::uuid, NULL::text, 'apple_revoke_pending'::text;
    RETURN;
  END IF;

  DELETE FROM looks l WHERE l.user_id = p_user_id;
  DELETE FROM lookbooks b WHERE b.user_id = p_user_id;
  DELETE FROM generation_results g WHERE g.user_id = p_user_id;
  DELETE FROM generation_attempts a USING generation_jobs j
  WHERE a.job_id = j.id AND j.user_id = p_user_id;
  DELETE FROM generation_jobs j WHERE j.user_id = p_user_id;
  DELETE FROM uploads up WHERE up.user_id = p_user_id;
  DELETE FROM consents c WHERE c.user_id = p_user_id;
  DELETE FROM devices d WHERE d.user_id = p_user_id;
  DELETE FROM dev_provider_modes m WHERE m.user_id = p_user_id;
  DELETE FROM auth_sessions s WHERE s.user_id = p_user_id;
  DELETE FROM auth_identities i WHERE i.user_id = p_user_id;
  DELETE FROM apple_credentials c WHERE c.user_id = p_user_id;

  PERFORM nuno_gold_detach_user(p_user_id, p_now);

  INSERT INTO rights_records (kind, requested_at, completed_at, apple_revoke, retain_until)
  VALUES ('account_deletion', v_user.deletion_requested_at, p_now, v_apple, p_now + c_retain)
  RETURNING id INTO v_record;

  DELETE FROM users u WHERE u.id = p_user_id;
  RETURN QUERY SELECT v_record, v_apple, NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_deletion_start_next(timestamptz, integer) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_deletion_credential(uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_deletion_record_revoke(uuid, boolean, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_deletion_postpone(uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_deletion_confirm(uuid, timestamptz) TO nuno_api;
