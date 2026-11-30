-- 판 10: 결제 시도 기록과 「골드 충전」 기능 스위치.
-- 앱은 결제 창을 열기 직전에 시도 한 건을 남긴다. 하루 대조 예약 작업은 7일 안에 결제 창을 연 사용자만 다시 대조한다.
-- 웹훅이 빠진 결제(서버가 꺼져 있던 동안의 결제 등)를 그렇게 찾는다.
-- 「골드 충전」 스위치는 결제 창을 여는 길만 막는다. 구매 대조, 웹훅, 「구매 내역 복원」 은 스위치와 상관없이 늘 연다.

INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('charge_gold', false, '샌드박스 결제 확인 전', 'migration');

CREATE TABLE purchase_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  product_id text NOT NULL CHECK (char_length(product_id) BETWEEN 1 AND 128),
  opened_at timestamptz NOT NULL,
  -- 이 시도의 사용자를 마지막으로 대조한 시각. 하루에 한 번만 다시 대조한다.
  reconciled_at timestamptz
);
CREATE INDEX purchase_attempts_open ON purchase_attempts (opened_at);
CREATE INDEX purchase_attempts_user ON purchase_attempts (user_id, opened_at);

REVOKE ALL ON purchase_attempts FROM PUBLIC;

-- 결제 창을 열기 직전의 시도 한 건. 「골드 충전」 스위치가 꺼져 있으면 switch_off 이고 남기지 않는다.
-- 한 사용자가 24시간에 남길 수 있는 시도는 20건까지다. 넘으면 attempt_limit 이고 남기지 않는다(표가 끝없이 커지지 않게).
CREATE FUNCTION nuno_open_purchase_attempt(p_user_id uuid, p_product_id text, p_now timestamptz)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_status text;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN 'account_inactive';
  END IF;
  IF (SELECT f.enabled FROM feature_switches f WHERE f.key = 'charge_gold') IS NOT TRUE THEN
    RETURN 'switch_off';
  END IF;
  IF (SELECT count(*) FROM purchase_attempts a
      WHERE a.user_id = p_user_id AND a.opened_at > p_now - interval '24 hours') >= 20 THEN
    RETURN 'attempt_limit';
  END IF;
  INSERT INTO purchase_attempts (user_id, product_id, opened_at) VALUES (p_user_id, p_product_id, p_now);
  RETURN NULL;
END;
$$;

-- 하루 대조 예약 작업이 다음으로 대조할 사용자 한 명. 7일 안에 결제 창을 열었고, 24시간 안에 대조하지 않은 사용자다.
-- 고른 사용자의 시도 행에 대조 시각을 먼저 적는다. 대조가 실패하면 worker 가 nuno_release_purchase_reconcile 로 되돌린다.
-- 여러 worker 가 같은 사용자를 고르지 않게 SKIP LOCKED 로 고른다. 대조 시각을 적을 때도 다른 worker 가 잡은 행은
-- 기다리지 않고 건너뛴다(같은 사용자의 행을 서로 다른 순서로 잡아 교착하지 않게). 사용자 행은 대조 함수가 잠근다.
CREATE FUNCTION nuno_next_purchase_reconcile(p_now timestamptz)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user uuid;
BEGIN
  SELECT a.user_id INTO v_user
  FROM purchase_attempts a
  WHERE a.opened_at > p_now - interval '7 days'
    AND (a.reconciled_at IS NULL OR a.reconciled_at <= p_now - interval '24 hours')
  ORDER BY a.opened_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v_user IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE purchase_attempts a SET reconciled_at = p_now
  WHERE a.id IN (
    SELECT b.id FROM purchase_attempts b
    WHERE b.user_id = v_user AND b.opened_at > p_now - interval '7 days'
    FOR UPDATE SKIP LOCKED
  );
  RETURN v_user;
END;
$$;

-- 대조에 실패한 사용자의 대조 시각을 되돌린다. 다음 바퀴가 그 사용자를 다시 고른다.
CREATE FUNCTION nuno_release_purchase_reconcile(p_user_id uuid, p_at timestamptz)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE purchase_attempts SET reconciled_at = NULL
  WHERE user_id = p_user_id AND reconciled_at = p_at;
$$;

GRANT EXECUTE ON FUNCTION nuno_open_purchase_attempt(uuid, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_next_purchase_reconcile(timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_release_purchase_reconcile(uuid, timestamptz) TO nuno_api;
