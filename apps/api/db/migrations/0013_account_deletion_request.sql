-- 판 13: 계정 삭제 신청과 취소, 골드 원장 연결 끊기.
-- 신청하면 그 자리에서 상태와 기한(7일 뒤)을 적고, 세션을 모두 철회하고, 푸시 기기를 지우고,
-- 접수 대기 작업을 account_deletion 으로 끝내 골드를 풀고, 보이는 결과를 deletion_pending 으로 숨긴다.
-- 기한 안에 다시 로그인하면 삭제를 취소한다. 기한이 지났거나 확정을 시작한 계정의 로그인은 account_deleted 다.
-- 확정(판 14)은 원장을 지우지 않고 사용자와의 연결만 끊는다. 연결 끊기는 nuno_gold_detach_user 한 함수만 한다.
-- 잠금 순서는 판 5 그대로 사용자가 맨 먼저다.

-- 확정을 시작한 시각. 이 값이 있으면 다시 로그인해도 삭제를 취소하지 않는다. 판 14 의 확정 시작 함수가 적는다.
ALTER TABLE users ADD COLUMN deletion_started_at timestamptz;

-- 연결을 끊은 사용자 골드 계정. 시스템 계정은 늘 user_id 와 detached_at 이 비어 있고,
-- 사용자 계정은 user_id 가 비면 detached_at 이 있다. 같은 종류의 끊긴 계정이 여럿 있어도 된다.
ALTER TABLE gold_accounts ADD COLUMN detached_at timestamptz;
ALTER TABLE gold_accounts DROP CONSTRAINT gold_accounts_check;
ALTER TABLE gold_accounts ADD CONSTRAINT gold_accounts_check CHECK (
  CASE
    WHEN kind IN ('promo_grant', 'promo_used', 'revenue', 'purchase_clearing', 'refund_clearing')
      THEN user_id IS NULL AND detached_at IS NULL
    ELSE (user_id IS NULL) = (detached_at IS NOT NULL)
  END
);
DROP INDEX gold_accounts_system_kind;
CREATE UNIQUE INDEX gold_accounts_system_kind ON gold_accounts (kind)
  WHERE user_id IS NULL AND detached_at IS NULL;

-- 원장 거래는 여전히 고치지 못한다. 연결 끊기 함수가 거래 지역 설정 nuno.detach_user 에 그 사용자를 적은 동안,
-- user_id 를 비우고 멱등 키를 <접두어>:detached:<거래 ID> 로 바꾸는 UPDATE 만 통과한다.
-- 이 설정은 실수 방지다. 권한 경계는 nuno_api 에 UPDATE 를 주지 않는 표 권한이다.
CREATE FUNCTION nuno_gold_tx_detach_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.user_id IS NOT NULL
     AND NEW.user_id IS NULL
     AND current_setting('nuno.detach_user', true) = OLD.user_id::text
     AND NEW.idempotency_key = split_part(OLD.idempotency_key, ':', 1) || ':detached:' || OLD.id
     AND to_jsonb(NEW) - 'user_id' - 'idempotency_key'
       = to_jsonb(OLD) - 'user_id' - 'idempotency_key'
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '골드 원장 표 % 는 고치거나 지우지 않는다. 바로잡을 때는 새 거래를 더한다', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER gold_transactions_append_only ON gold_transactions;
CREATE TRIGGER gold_transactions_append_only BEFORE DELETE ON gold_transactions
  FOR EACH ROW EXECUTE FUNCTION nuno_gold_reject_change();
CREATE TRIGGER gold_transactions_detach_only BEFORE UPDATE ON gold_transactions
  FOR EACH ROW EXECUTE FUNCTION nuno_gold_tx_detach_guard();

-- 그 사용자의 골드 계정, 묶음, 거래, 충전 영수증에서 user_id 를 비운다. 원장 줄의 수와 금액은 바뀌지 않는다.
-- 멱등 키에 남은 사용자 ID(trial:<사용자 ID> 등)는 거래 ID 로 바꾼다. 부르는 쪽이 users 행을 잠근 뒤 부른다.
CREATE FUNCTION nuno_gold_detach_user(p_user_id uuid, p_now timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('nuno.detach_user', p_user_id::text, true);
  UPDATE gold_transactions t
  SET user_id = NULL,
      idempotency_key = split_part(t.idempotency_key, ':', 1) || ':detached:' || t.id
  WHERE t.user_id = p_user_id;
  PERFORM set_config('nuno.detach_user', '', true);

  UPDATE gold_holds h SET user_id = NULL WHERE h.user_id = p_user_id;
  UPDATE iap_receipts r SET user_id = NULL, updated_at = p_now WHERE r.user_id = p_user_id;
  UPDATE gold_accounts a SET user_id = NULL, detached_at = p_now WHERE a.user_id = p_user_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION nuno_gold_detach_user(uuid, timestamptz) FROM PUBLIC;

-- 계정 삭제 신청. 쓰는 중인 계정(active)만 받는다. 거절은 예외가 아니라 error_code 로 돌려준다.
-- 공급사를 이미 부른 시도는 끝까지 간다. 선점만 하고 시도를 시작하지 않은 작업은 nuno_start_attempt 가 푼다.
CREATE FUNCTION nuno_request_account_deletion(p_user_id uuid, p_now timestamptz)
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

  RETURN QUERY SELECT p_now + c_grace, v_released, NULL::text;
END;
$$;

-- 로그인: 판 3 동작에 더해 계정 삭제 신청을 본다. 돌려주는 칸이 늘어 함수를 다시 만든다.
-- 삭제 대기 계정이 기한 전이고 확정을 시작하지 않았으면 삭제를 취소하고(active),
-- 신청 때 숨긴 결과만 다시 보인다. 신고로 숨긴 결과는 그대로다. 정지 계정은 그대로 둔다.
-- 기한이 지났거나 확정을 시작했으면 세션을 만들지 않고 account_deleted 가 true 다.
DROP FUNCTION nuno_sign_in(text, text, bytea, timestamptz, timestamptz);
CREATE FUNCTION nuno_sign_in(
  p_provider text,
  p_subject text,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_now timestamptz
) RETURNS TABLE (user_id uuid, created boolean, deletion_cancelled boolean, account_deleted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_user uuid;
  v_created boolean := false;
  v_cancelled boolean := false;
  v_status text;
  v_due timestamptz;
  v_started timestamptz;
BEGIN
  INSERT INTO auth_identities (provider, subject, user_id, created_at)
  VALUES (p_provider, p_subject, gen_random_uuid(), p_now)
  ON CONFLICT (provider, subject) DO NOTHING
  RETURNING auth_identities.user_id INTO v_user;

  IF v_user IS NOT NULL THEN
    INSERT INTO users (id, created_at) VALUES (v_user, p_now);
    v_created := true;
  ELSE
    -- 먼저 들어온 쪽이 커밋하기를 기다린 뒤라 그 행이 보인다.
    SELECT i.user_id INTO STRICT v_user
    FROM auth_identities i
    WHERE i.provider = p_provider AND i.subject = p_subject;
  END IF;

  SELECT u.status, u.deletion_due_at, u.deletion_started_at INTO v_status, v_due, v_started
  FROM users u WHERE u.id = v_user FOR UPDATE;

  IF v_status = 'deletion_pending' THEN
    IF v_due > p_now AND v_started IS NULL THEN
      UPDATE users u
      SET status = 'active', deletion_requested_at = NULL, deletion_due_at = NULL
      WHERE u.id = v_user;
      UPDATE generation_results g
      SET hidden_at = NULL, hidden_reason = NULL
      WHERE g.user_id = v_user AND g.hidden_reason = 'deletion_pending';
      v_cancelled := true;
    ELSE
      RETURN QUERY SELECT v_user, false, false, true;
      RETURN;
    END IF;
  END IF;

  PERFORM nuno_gold_open(v_user, p_now);

  INSERT INTO auth_sessions (user_id, token_hash, created_at, expires_at)
  VALUES (v_user, p_token_hash, p_now, p_expires_at);

  RETURN QUERY SELECT v_user, v_created, v_cancelled, false;
END;
$$;

-- 판 5 동작에 더해, 계정 삭제를 신청한 사용자의 작업은 account_deletion 으로 실패와 풀기다.
-- 다른 비활성 상태(정지)는 그대로 account_inactive 다.
CREATE OR REPLACE FUNCTION nuno_start_attempt(
  p_job_id uuid,
  p_lease_token uuid,
  p_provider text,
  p_model text,
  p_now timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_job generation_jobs%ROWTYPE;
  v_status text;
  v_config record;
  v_price numeric(10, 4);
  v_day date := (p_now AT TIME ZONE 'Asia/Seoul')::date;
  v_budget cost_daily%ROWTYPE;
  v_attempt uuid;
BEGIN
  v_job := nuno_job_lock_lease(p_job_id, p_lease_token, ARRAY['generating'], p_now);
  IF v_job.id IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT u.status INTO v_status FROM users u WHERE u.id = v_job.user_id;
  IF v_status = 'deletion_pending' THEN
    PERFORM nuno_job_release(p_job_id, 'account_deletion', p_now);
    RETURN NULL;
  END IF;
  IF v_status <> 'active' THEN
    PERFORM nuno_job_release(p_job_id, 'account_inactive', p_now);
    RETURN NULL;
  END IF;
  IF NOT nuno_has_transfer_consent(v_job.user_id) THEN
    PERFORM nuno_job_release(p_job_id, 'consent_withdrawn', p_now);
    RETURN NULL;
  END IF;

  SELECT * INTO v_config FROM nuno_current_provider_config();
  IF NOT FOUND OR v_job.provider_config_id IS DISTINCT FROM v_config.id THEN
    PERFORM nuno_job_release(p_job_id, 'provider_changed', p_now);
    RETURN NULL;
  END IF;
  IF v_job.consent_text_version IS DISTINCT FROM v_config.consent_text_version THEN
    PERFORM nuno_job_release(p_job_id, 'consent_outdated', p_now);
    RETURN NULL;
  END IF;

  SELECT c.price_usd INTO STRICT v_price FROM provider_configs c WHERE c.id = v_job.provider_config_id;
  v_budget := nuno_budget_lock(v_day, p_now);
  IF v_budget.budget_usd <= 0
     OR v_budget.reserved_usd + v_budget.settled_usd + v_price > v_budget.budget_usd THEN
    PERFORM nuno_job_release(p_job_id, 'budget_exhausted', p_now);
    RETURN NULL;
  END IF;
  UPDATE cost_daily c
  SET reserved_usd = c.reserved_usd + v_price, updated_at = p_now
  WHERE c.day = v_day AND c.budget_kind = 'total' AND c.provider = '';

  INSERT INTO generation_attempts (
    job_id, round, provider, model, status, budget_day, reserved_usd, budget_status, created_at
  )
  VALUES (
    p_job_id,
    (SELECT count(*) + 1 FROM generation_attempts a WHERE a.job_id = p_job_id),
    p_provider,
    p_model,
    'submitting',
    v_day,
    v_price,
    'reserved',
    p_now
  )
  RETURNING id INTO v_attempt;
  RETURN v_attempt;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_request_account_deletion(uuid, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_sign_in(text, text, bytea, timestamptz, timestamptz) TO nuno_api;
