-- 판 11: 옷장 칸 추가.
-- 옷장 칸 상한의 정본은 골드 원장이다. 상한은 기본 100칸에 그 사용자의 closet_slot 거래 한 건마다 20칸을 더한 수다.
-- 기기에 상한을 두지 않는다. 기기를 바꾸거나 앱을 지워도 산 칸이 남는다.
-- 원장 거래 종류(closet_slot)와 줄 수 제약 트리거는 판 9 가 이미 열었다. 이 판은 함수 둘만 더한다.

-- 그 사용자의 옷장 칸 상한. 연결을 끊은 원장 줄은 user_id 가 비어 세지 않는다.
CREATE FUNCTION nuno_closet_slot_limit(p_user_id uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT 100 + 20 * count(*)::integer
  FROM gold_transactions t
  WHERE t.user_id = p_user_id AND t.kind = 'closet_slot';
$$;

-- 「옷장 칸 추가」 한 번. 묶기 없이 거래 하나로 확정한다.
-- 무상 골드를 먼저, 모자란 몫을 유상 골드에서 뺀다. 무상 몫은 promo_used, 유상 몫은 revenue 로 간다.
-- 무료 장(trial)으로는 사지 못한다. 거절은 예외가 아니라 error_code 로 돌려준다.
-- 같은 요청 ID 를 다시 보내면 거래를 더하지 않고 지금 상한을 준다. 남의 요청 ID 면 request_mismatch 다.
CREATE FUNCTION nuno_buy_closet_slots(p_user_id uuid, p_request_id text, p_now timestamptz)
RETURNS TABLE (slot_limit integer, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  c_price constant integer := 4;
  v_user_status text;
  v_key text := 'closet_slot:' || p_request_id;
  v_owner uuid;
  v_free uuid;
  v_paid uuid;
  v_free_balance integer;
  v_paid_balance integer;
  v_take_free integer;
  v_take_paid integer;
  v_tx uuid;
BEGIN
  SELECT u.status INTO v_user_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF NOT FOUND OR v_user_status <> 'active' THEN
    RETURN QUERY SELECT NULL::integer, 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT t.user_id INTO v_owner FROM gold_transactions t WHERE t.idempotency_key = v_key;
  IF FOUND THEN
    IF v_owner IS DISTINCT FROM p_user_id THEN
      RETURN QUERY SELECT NULL::integer, 'request_mismatch'::text;
    ELSE
      RETURN QUERY SELECT nuno_closet_slot_limit(p_user_id), NULL::text;
    END IF;
    RETURN;
  END IF;

  v_free := nuno_gold_account(p_user_id, 'free_gold');
  v_paid := nuno_gold_account(p_user_id, 'paid_gold');
  v_free_balance := nuno_gold_balance(v_free);
  v_paid_balance := nuno_gold_balance(v_paid);
  -- 환불로 유상 잔액이 음수인 동안은 무상 골드가 있어도 받지 않는다. 완성 룩 접수와 같은 규칙이다.
  IF v_paid_balance < 0 OR v_free_balance + v_paid_balance < c_price THEN
    RETURN QUERY SELECT NULL::integer, 'insufficient_gold'::text;
    RETURN;
  END IF;
  v_take_free := least(greatest(v_free_balance, 0), c_price);
  v_take_paid := c_price - v_take_free;

  v_tx := nuno_gold_transaction(p_user_id, 'closet_slot', v_key, NULL, NULL, p_now);
  IF v_tx IS NULL THEN
    -- 다른 계정이 같은 요청 ID 를 먼저 커밋했다. 사용자 잠금은 계정마다라 위 조회로는 보지 못한다.
    SELECT t.user_id INTO v_owner FROM gold_transactions t WHERE t.idempotency_key = v_key;
    IF v_owner IS DISTINCT FROM p_user_id THEN
      RETURN QUERY SELECT NULL::integer, 'request_mismatch'::text;
    ELSE
      RETURN QUERY SELECT nuno_closet_slot_limit(p_user_id), NULL::text;
    END IF;
    RETURN;
  END IF;
  IF v_take_free > 0 THEN
    PERFORM nuno_gold_entry(v_tx, v_free, -v_take_free, p_now);
    PERFORM nuno_gold_entry(v_tx, nuno_gold_system_account('promo_used'), v_take_free, p_now);
  END IF;
  IF v_take_paid > 0 THEN
    PERFORM nuno_gold_entry(v_tx, v_paid, -v_take_paid, p_now);
    PERFORM nuno_gold_entry(v_tx, nuno_gold_system_account('revenue'), v_take_paid, p_now);
  END IF;

  RETURN QUERY SELECT nuno_closet_slot_limit(p_user_id), NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_closet_slot_limit(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_buy_closet_slots(uuid, text, timestamptz) TO nuno_api;
