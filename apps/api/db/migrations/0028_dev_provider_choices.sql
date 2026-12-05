-- 판 28: 개발 시험에서 사용자마다 생성 공급사를 바꿔 가며 만들어 보는 「시험 공급사」 선택.
-- 공급사마다 설정 줄을 하나씩 두고(test_selectable), 사용자가 고른 줄을 그 사용자의 지금 줄로 쓴다.
-- 접수는 고른 줄의 ID 와 판을 작업에 적고, 시도 시작은 부르기 전마다 그 사용자의 지금 줄과 비교한다.
-- 접수 뒤 고른 공급사를 바꾸면 작업은 provider_changed 로 끝난다. 줄을 고치지 않고 새 줄을 넣으므로 판 4 트리거 규칙을 지킨다.
-- 고르는 함수와 고른 표는 시험 장치다. nuno_api 권한은 db/dev-grants.sql 만 준다. 출시 DB 에는 고른 줄이 없어
-- 사용자의 지금 줄은 늘 nuno_current_provider_config() 와 같다.

ALTER TABLE provider_configs
  ADD COLUMN test_selectable boolean NOT NULL DEFAULT false;

CREATE TABLE dev_provider_choices (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  provider_config_id uuid NOT NULL REFERENCES provider_configs (id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON dev_provider_choices FROM PUBLIC;

-- 그 사용자의 지금 공급사 설정 줄. 시험 공급사를 골랐고 그 줄이 시험용으로 열려 있으면 그 줄, 아니면 전체의 지금 줄이다.
CREATE FUNCTION nuno_user_provider_config(p_user_id uuid)
RETURNS TABLE (
  id uuid,
  consent_text_version integer,
  retention_days integer,
  provider text,
  country text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT x.id, x.consent_text_version, x.retention_days, x.provider, x.country
  FROM (
    SELECT 0 AS rank, c.id, c.consent_text_version, c.retention_days, c.provider, c.country
    FROM dev_provider_choices d JOIN provider_configs c ON c.id = d.provider_config_id
    WHERE d.user_id = p_user_id AND c.test_selectable
    UNION ALL
    SELECT 1, g.id, g.consent_text_version, g.retention_days, g.provider, g.country
    FROM nuno_current_provider_config() g
  ) x
  ORDER BY x.rank
  LIMIT 1;
$$;

-- 시험 공급사 고르기. 빈 값이면 고른 것을 지워 전체의 지금 줄로 돌아간다. 시험용이 아닌 줄이면 false.
CREATE FUNCTION nuno_dev_set_provider_choice(p_user_id uuid, p_config_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_config_id IS NULL THEN
    DELETE FROM dev_provider_choices WHERE user_id = p_user_id;
    RETURN true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM provider_configs c WHERE c.id = p_config_id AND c.test_selectable) THEN
    RETURN false;
  END IF;
  INSERT INTO dev_provider_choices (user_id, provider_config_id, updated_at)
  VALUES (p_user_id, p_config_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET provider_config_id = EXCLUDED.provider_config_id, updated_at = EXCLUDED.updated_at;
  RETURN true;
END;
$$;

-- 판 4 접수에서 지금 줄을 그 사용자의 지금 줄로 바꾼다. 나머지는 같다.
CREATE OR REPLACE FUNCTION nuno_submit_job(
  p_user_id uuid,
  p_idempotency_key text,
  p_request_hash text,
  p_manifest jsonb,
  p_consent_version integer,
  p_now timestamptz,
  p_pay_with text DEFAULT NULL
) RETURNS TABLE (job_id uuid, status text, payment_kind text, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  c_price constant integer := 4;
  c_trial_daily constant integer := 4;
  v_user_status text;
  v_existing generation_jobs%ROWTYPE;
  v_consent integer;
  v_config record;
  v_enabled boolean;
  v_trial uuid;
  v_free uuid;
  v_paid uuid;
  v_free_balance integer;
  v_paid_balance integer;
  v_take_free integer := 0;
  v_take_paid integer := 0;
  v_payment text;
  v_job uuid;
  v_hold uuid;
  v_tx uuid;
BEGIN
  SELECT u.status INTO v_user_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT * INTO v_existing FROM generation_jobs j
  WHERE j.user_id = p_user_id AND j.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.request_hash = p_request_hash THEN
      RETURN QUERY SELECT v_existing.id, v_existing.status, v_existing.payment_kind, NULL::text;
    ELSE
      RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'request_mismatch'::text;
    END IF;
    RETURN;
  END IF;

  IF v_user_status <> 'active' THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT c.text_version INTO v_consent FROM consents c
  WHERE c.user_id = p_user_id AND c.kind = 'generation_transfer' AND c.withdrawn_at IS NULL
  ORDER BY c.agreed_at DESC
  LIMIT 1;
  IF v_consent IS DISTINCT FROM p_consent_version THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'consent_required'::text;
    RETURN;
  END IF;

  SELECT * INTO v_config FROM nuno_user_provider_config(p_user_id);
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'provider_unavailable'::text;
    RETURN;
  END IF;
  IF v_config.consent_text_version IS DISTINCT FROM p_consent_version THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'consent_text_outdated'::text;
    RETURN;
  END IF;

  SELECT f.enabled INTO v_enabled FROM feature_switches f WHERE f.key = 'generate_look';
  IF v_enabled IS NOT TRUE THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'switch_off'::text;
    RETURN;
  END IF;

  v_trial := nuno_gold_account(p_user_id, 'trial');
  IF p_pay_with = 'trial' AND nuno_gold_balance(v_trial) < c_price THEN
    -- 화면은 무료 장을 보여 줬지만 그사이 무료 장이 없어졌다. 묻지 않고 골드를 쓰지 않는다.
    RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'payment_changed'::text;
    RETURN;
  END IF;
  IF p_pay_with IS DISTINCT FROM 'gold' AND nuno_gold_balance(v_trial) >= c_price THEN
    -- 무료 한도는 한국 날짜로 센다. 실패해 돌려받은 작업도 센다.
    IF (
      SELECT count(*) FROM generation_jobs j
      WHERE j.user_id = p_user_id
        AND j.payment_kind = 'trial'
        AND (j.created_at AT TIME ZONE 'Asia/Seoul')::date = (p_now AT TIME ZONE 'Asia/Seoul')::date
    ) >= c_trial_daily THEN
      RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'trial_daily_limit'::text;
      RETURN;
    END IF;
    v_payment := 'trial';
  ELSE
    v_free := nuno_gold_account(p_user_id, 'free_gold');
    v_paid := nuno_gold_account(p_user_id, 'paid_gold');
    v_free_balance := nuno_gold_balance(v_free);
    v_paid_balance := nuno_gold_balance(v_paid);
    -- 환불로 유상 잔액이 음수인 동안은 무상 골드가 있어도 받지 않는다.
    IF v_paid_balance < 0 OR v_free_balance + v_paid_balance < c_price THEN
      RETURN QUERY SELECT NULL::uuid, NULL::text, NULL::text, 'insufficient_gold'::text;
      RETURN;
    END IF;
    v_take_free := least(greatest(v_free_balance, 0), c_price);
    v_take_paid := c_price - v_take_free;
    v_payment := 'gold';
  END IF;

  INSERT INTO generation_jobs (
    user_id, idempotency_key, request_hash, input_manifest, payment_kind, price_gold, status,
    consent_text_version, provider_config_id, created_at
  )
  VALUES (
    p_user_id, p_idempotency_key, p_request_hash, p_manifest, v_payment, c_price, 'queued',
    v_config.consent_text_version, v_config.id, p_now
  )
  RETURNING id INTO v_job;

  INSERT INTO gold_holds (user_id, ref_kind, ref_id, amount, status, created_at)
  VALUES (p_user_id, 'generation_job', v_job, c_price, 'held', p_now)
  RETURNING id INTO v_hold;

  v_tx := nuno_gold_transaction(p_user_id, 'hold', 'hold:job:' || v_job, v_hold, NULL, p_now);
  IF v_payment = 'trial' THEN
    PERFORM nuno_gold_entry(v_tx, v_trial, -c_price, p_now);
  ELSE
    IF v_take_free > 0 THEN
      PERFORM nuno_gold_entry(v_tx, v_free, -v_take_free, p_now);
    END IF;
    IF v_take_paid > 0 THEN
      PERFORM nuno_gold_entry(v_tx, v_paid, -v_take_paid, p_now);
    END IF;
  END IF;
  PERFORM nuno_gold_entry(v_tx, nuno_gold_account(p_user_id, 'hold'), c_price, p_now);

  RETURN QUERY SELECT v_job, 'queued'::text, v_payment, NULL::text;
END;
$$;

-- 판 13 시도 시작에서 지금 줄을 그 작업 사용자의 지금 줄로 바꾼다. 나머지는 같다.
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

  SELECT * INTO v_config FROM nuno_user_provider_config(v_job.user_id);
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

GRANT EXECUTE ON FUNCTION nuno_user_provider_config(uuid) TO nuno_api;
REVOKE EXECUTE ON FUNCTION nuno_dev_set_provider_choice(uuid, uuid) FROM PUBLIC;
