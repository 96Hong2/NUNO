-- 판 9: 골드 충전 영수증과 결제 거래, 원장 거래 종류 최종 목록.
-- 영수증 하나는 스토어 거래 하나다. 영수증의 마지막 상태가 원장에 있어야 할 골드를 정하고, 함수가 차이만 거래로 적는다.
-- 그래서 같은 웹훅이 두 번 오거나, 「구매 내역 복원」 을 두 번 누르거나, 환불이 구매보다 먼저 와도 결과가 같다.
-- 잠금 순서는 판 3 그대로 사용자가 먼저, 그다음 영수증이다. 영수증에는 App User ID 와 웹훅 원문을 두지 않는다.
-- 샌드박스 영수증은 어느 서버에서나 무상 골드로 넣는다. 유상 골드, revenue, purchase_clearing 은 움직이지 않는다.

-- 결제용 시스템 계정 둘. 충전은 purchase_clearing 에서 paid_gold 로, 환불은 paid_gold 에서 refund_clearing 으로 간다.
ALTER TABLE gold_accounts DROP CONSTRAINT gold_accounts_kind_check;
ALTER TABLE gold_accounts ADD CONSTRAINT gold_accounts_kind_check CHECK (kind IN (
  'trial', 'free_gold', 'paid_gold', 'hold',
  'promo_grant', 'promo_used', 'revenue', 'purchase_clearing', 'refund_clearing'
));
ALTER TABLE gold_accounts DROP CONSTRAINT gold_accounts_check;
ALTER TABLE gold_accounts ADD CONSTRAINT gold_accounts_check CHECK (
  (user_id IS NULL) = (kind IN ('promo_grant', 'promo_used', 'revenue', 'purchase_clearing', 'refund_clearing'))
);
INSERT INTO gold_accounts (kind, created_at) VALUES ('purchase_clearing', now()), ('refund_clearing', now());

CREATE TABLE iap_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- 계정 삭제가 확정되면 비운다. 영수증과 원장은 5년 남긴다.
  user_id uuid REFERENCES users (id),
  store text NOT NULL CHECK (char_length(store) BETWEEN 1 AND 32),
  environment text NOT NULL CHECK (environment IN ('production', 'sandbox')),
  store_transaction_id text NOT NULL CHECK (char_length(store_transaction_id) BETWEEN 1 AND 128),
  product_id text NOT NULL CHECK (char_length(product_id) BETWEEN 1 AND 128),
  -- 서버 상품표의 골드 수. 모르는 상품이나 다른 스토어면 0 이고 상태는 ignored 다.
  gold_amount integer NOT NULL CHECK (gold_amount >= 0),
  status text NOT NULL CHECK (status IN ('granted', 'refunded', 'refund_reversed', 'ignored')),
  -- 상태가 바뀔 때마다 1 오른다. 원장 거래의 멱등 키에 들어가 같은 상태를 두 번 적지 않게 한다.
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  purchased_at timestamptz,
  -- 마지막으로 상태를 바꾼 웹훅 이벤트의 발생 시각. 늦게 도착한 옛 이벤트가 새 상태를 덮지 않게 한다.
  last_event_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (store, environment, store_transaction_id),
  CHECK ((status = 'ignored') = (gold_amount = 0))
);
CREATE INDEX iap_receipts_user ON iap_receipts (user_id);

REVOKE ALL ON iap_receipts FROM PUBLIC;

-- 원장 거래 종류 최종 목록. 옷장 칸 추가(closet_slot)와 고객지원 조정(adjustment)도 여기서 함께 연다.
ALTER TABLE gold_transactions ADD COLUMN receipt_id uuid REFERENCES iap_receipts (id);
ALTER TABLE gold_transactions DROP CONSTRAINT gold_transactions_kind_check;
ALTER TABLE gold_transactions ADD CONSTRAINT gold_transactions_kind_check CHECK (kind IN (
  'trial_grant', 'free_grant', 'hold', 'capture', 'release', 'closet_slot',
  'purchase', 'refund', 'refund_reversal', 'sandbox_grant', 'adjustment'
));
ALTER TABLE gold_transactions DROP CONSTRAINT gold_transactions_check;
ALTER TABLE gold_transactions ADD CONSTRAINT gold_transactions_hold_ref_check
  CHECK ((hold_id IS NOT NULL) = (kind IN ('hold', 'capture', 'release')));
ALTER TABLE gold_transactions ADD CONSTRAINT gold_transactions_receipt_ref_check
  CHECK ((receipt_id IS NOT NULL) = (kind IN ('purchase', 'refund', 'refund_reversal', 'sandbox_grant')));
CREATE INDEX gold_transactions_receipt ON gold_transactions (receipt_id) WHERE receipt_id IS NOT NULL;

-- 거래 하나에는 원장 줄이 둘 이상 있어야 한다. 줄 합 0 검사는 줄이 없는 거래를 보지 못한다.
CREATE FUNCTION nuno_gold_check_has_entries() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM gold_entries e WHERE e.transaction_id = NEW.id;
  IF v_count < 2 THEN
    RAISE EXCEPTION '골드 거래 % 의 원장 줄이 둘보다 적다(%)', NEW.id, v_count
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER gold_transactions_has_entries AFTER INSERT ON gold_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION nuno_gold_check_has_entries();

-- 개발과 e2e 의 가짜 구매 기록. 운영 서버는 RevenueCat 을 읽고 이 표를 쓰지 않는다(NUNO_DEV_ROUTES=1 일 때만).
-- visible_at 이 지나야 가짜 구매 목록에 보인다. 결제 뒤 확인이 늦는 경우를 화면 시험에서 만든다.
CREATE TABLE dev_fake_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  store_transaction_id text NOT NULL UNIQUE,
  product_id text NOT NULL,
  is_sandbox boolean NOT NULL,
  purchased_at timestamptz NOT NULL,
  visible_at timestamptz NOT NULL,
  refunded_at timestamptz
);
CREATE INDEX dev_fake_purchases_user ON dev_fake_purchases (user_id, visible_at);

REVOKE ALL ON dev_fake_purchases FROM PUBLIC;
GRANT SELECT ON dev_fake_purchases TO nuno_api;

-- 화면 시험의 「시험 결제」. 늘 샌드박스로 만든다. 거래 ID 는 서버가 짓는다.
CREATE FUNCTION nuno_dev_add_fake_purchase(
  p_user_id uuid, p_product_id text, p_delay_ms integer, p_refunded boolean, p_now timestamptz
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tx text := 'dev-' || gen_random_uuid();
BEGIN
  INSERT INTO dev_fake_purchases
    (user_id, store_transaction_id, product_id, is_sandbox, purchased_at, visible_at, refunded_at)
  VALUES (
    p_user_id, v_tx, p_product_id, true, p_now,
    p_now + make_interval(secs => greatest(p_delay_ms, 0) / 1000.0),
    CASE WHEN p_refunded THEN p_now END
  );
  RETURN v_tx;
END;
$$;

-- 영수증 하나의 원장을 그 영수증의 상태에 맞춘다. 부르는 쪽이 영수증 행(과 주인 사용자 행)을 잠근 뒤 부른다.
-- 있어야 할 골드는 granted, refund_reversed 면 gold_amount, 그 밖이면 0 이다. 이미 적은 몫과의 차이만 거래로 적는다.
-- 주인 연결이 끊긴 영수증(삭제 확정 뒤)은 처음 충전이 들어간 계정을 그대로 쓴다.
-- 샌드박스 골드 상한에 걸려 넣지 못하면 NULL 을 돌려준다. 부르는 쪽이 결과를 sandbox_limit 으로 알린다.
CREATE FUNCTION nuno_iap_settle(p_receipt_id uuid, p_now timestamptz)
RETURNS integer
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  -- 사용자 한 명이 샌드박스 결제로 받는 무상 골드 합의 상한.
  SANDBOX_GRANT_MAX_GOLD constant integer := 2000;
  v_r iap_receipts%ROWTYPE;
  v_sandbox boolean;
  v_account uuid;
  v_target integer;
  v_current integer;
  v_delta integer;
  v_granted_before boolean;
  v_kind text;
  v_other uuid;
  v_tx uuid;
  v_sandbox_total integer;
BEGIN
  SELECT * INTO STRICT v_r FROM iap_receipts r WHERE r.id = p_receipt_id;
  v_sandbox := v_r.environment = 'sandbox';

  SELECT e.account_id INTO v_account
  FROM gold_entries e
  JOIN gold_transactions t ON t.id = e.transaction_id
  JOIN gold_accounts a ON a.id = e.account_id
  WHERE t.receipt_id = v_r.id AND a.kind IN ('free_gold', 'paid_gold')
  LIMIT 1;
  IF v_account IS NULL THEN
    IF v_r.user_id IS NULL THEN
      RETURN 0;
    END IF;
    v_account := nuno_gold_account(v_r.user_id, CASE WHEN v_sandbox THEN 'free_gold' ELSE 'paid_gold' END);
  END IF;

  v_target := CASE WHEN v_r.status IN ('granted', 'refund_reversed') THEN v_r.gold_amount ELSE 0 END;
  SELECT coalesce(sum(e.amount), 0)::integer INTO v_current
  FROM gold_entries e JOIN gold_transactions t ON t.id = e.transaction_id
  WHERE t.receipt_id = v_r.id AND e.account_id = v_account;
  v_delta := v_target - v_current;
  IF v_delta = 0 THEN
    RETURN 0;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM gold_transactions t
    WHERE t.receipt_id = v_r.id AND t.kind IN ('purchase', 'sandbox_grant')
  ) INTO v_granted_before;

  IF v_delta > 0 AND v_sandbox AND NOT v_granted_before AND v_r.user_id IS NOT NULL THEN
    SELECT coalesce(sum(e.amount), 0)::integer INTO v_sandbox_total
    FROM gold_entries e JOIN gold_transactions t ON t.id = e.transaction_id
    WHERE t.kind = 'sandbox_grant' AND e.account_id = v_account;
    IF v_sandbox_total + v_delta > SANDBOX_GRANT_MAX_GOLD THEN
      RETURN NULL;
    END IF;
  END IF;

  IF v_delta < 0 THEN
    v_kind := 'refund';
    v_other := nuno_gold_system_account(CASE WHEN v_sandbox THEN 'promo_grant' ELSE 'refund_clearing' END);
  ELSIF v_granted_before THEN
    v_kind := 'refund_reversal';
    v_other := nuno_gold_system_account(CASE WHEN v_sandbox THEN 'promo_grant' ELSE 'refund_clearing' END);
  ELSE
    v_kind := CASE WHEN v_sandbox THEN 'sandbox_grant' ELSE 'purchase' END;
    v_other := nuno_gold_system_account(CASE WHEN v_sandbox THEN 'promo_grant' ELSE 'purchase_clearing' END);
  END IF;

  INSERT INTO gold_transactions (user_id, kind, idempotency_key, receipt_id, created_at)
  VALUES (v_r.user_id, v_kind, v_kind || ':' || v_r.id || ':' || v_r.version, v_r.id, p_now)
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_tx;
  IF v_tx IS NULL THEN
    RETURN 0;
  END IF;
  PERFORM nuno_gold_entry(v_tx, v_account, v_delta, p_now);
  PERFORM nuno_gold_entry(v_tx, v_other, -v_delta, p_now);
  RETURN v_delta;
END;
$$;

-- 구매 대조와 웹훅의 구매 이벤트. 세션 사용자의 RevenueCat 구매 목록에 있는 거래만 부른다.
-- 영수증이 이미 있고 주인이 이 사용자가 아니면(다른 계정, 연결을 끊은 계정) 골드를 넣지 않는다.
-- p_gold_amount 가 NULL 이면 모르는 상품이라 ignored 로 남긴다.
CREATE FUNCTION nuno_iap_grant(
  p_user_id uuid,
  p_store text,
  p_environment text,
  p_store_transaction_id text,
  p_product_id text,
  p_gold_amount integer,
  p_purchased_at timestamptz,
  p_now timestamptz
) RETURNS TABLE (receipt_id uuid, granted integer, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_r iap_receipts%ROWTYPE;
  v_ignored boolean := p_gold_amount IS NULL OR p_store <> 'app_store';
  v_granted integer;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF v_status IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 0, 'unknown_user'::text;
    RETURN;
  END IF;

  INSERT INTO iap_receipts (
    user_id, store, environment, store_transaction_id, product_id, gold_amount, status,
    purchased_at, created_at, updated_at
  ) VALUES (
    p_user_id, p_store, p_environment, p_store_transaction_id, p_product_id,
    CASE WHEN v_ignored THEN 0 ELSE p_gold_amount END,
    CASE WHEN v_ignored THEN 'ignored' ELSE 'granted' END,
    p_purchased_at, p_now, p_now
  )
  ON CONFLICT (store, environment, store_transaction_id) DO NOTHING;

  SELECT * INTO STRICT v_r FROM iap_receipts r
  WHERE r.store = p_store AND r.environment = p_environment
    AND r.store_transaction_id = p_store_transaction_id
  FOR UPDATE;

  IF v_r.user_id IS DISTINCT FROM p_user_id THEN
    RETURN QUERY SELECT v_r.id, 0, 'owned_by_other'::text;
    RETURN;
  END IF;
  IF v_r.status = 'ignored' THEN
    RETURN QUERY SELECT v_r.id, 0, 'ignored'::text;
    RETURN;
  END IF;
  v_granted := nuno_iap_settle(v_r.id, p_now);
  IF v_granted IS NULL THEN
    RETURN QUERY SELECT v_r.id, 0, 'sandbox_limit'::text;
    RETURN;
  END IF;
  RETURN QUERY SELECT v_r.id, v_granted, 'settled'::text;
END;
$$;

-- 웹훅의 환불과 환불 취소. 영수증 주인 계정에 적는다. 지금 RevenueCat 주인 계정에는 적지 않는다.
-- 영수증이 아직 없으면(환불이 구매보다 먼저 왔으면) p_user_id 의 영수증을 refunded 로 만들고 골드를 넣지 않는다.
-- 주인 연결이 끊긴 영수증이면 사용자 행 없이 영수증만 잠그고, 처음 충전이 들어간 계정에서 회수한다.
-- p_event_at 은 이벤트가 일어난 시각이다. 이미 적은 이벤트보다 이르면 상태를 바꾸지 않고 stale 이다.
-- 잠금 뒤 영수증 주인이 읽은 값과 다르면 40001 로 멈춘다. 부르는 쪽이 같은 요청을 다시 보낸다.
CREATE FUNCTION nuno_iap_refund(
  p_user_id uuid,
  p_store text,
  p_environment text,
  p_store_transaction_id text,
  p_product_id text,
  p_gold_amount integer,
  p_event text,
  p_event_at timestamptz,
  p_now timestamptz
) RETURNS TABLE (receipt_id uuid, granted integer, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_owner uuid;
  v_found boolean;
  v_r iap_receipts%ROWTYPE;
  v_next text;
BEGIN
  IF p_event NOT IN ('refund', 'refund_reversal') THEN
    RAISE EXCEPTION '환불 이벤트가 아니다(%)', p_event USING ERRCODE = 'check_violation';
  END IF;

  SELECT r.user_id, true INTO v_owner, v_found FROM iap_receipts r
  WHERE r.store = p_store AND r.environment = p_environment
    AND r.store_transaction_id = p_store_transaction_id;
  IF NOT coalesce(v_found, false) THEN
    v_owner := p_user_id;
  END IF;
  IF v_owner IS NOT NULL THEN
    PERFORM 1 FROM users u WHERE u.id = v_owner FOR UPDATE;
  END IF;

  IF NOT coalesce(v_found, false) THEN
    IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_user_id) THEN
      RETURN QUERY SELECT NULL::uuid, 0, 'unknown_receipt'::text;
      RETURN;
    END IF;
    INSERT INTO iap_receipts (
      user_id, store, environment, store_transaction_id, product_id, gold_amount, status,
      last_event_at, created_at, updated_at
    ) VALUES (
      p_user_id, p_store, p_environment, p_store_transaction_id, p_product_id,
      CASE WHEN p_gold_amount IS NULL OR p_store <> 'app_store' THEN 0 ELSE p_gold_amount END,
      CASE
        WHEN p_gold_amount IS NULL OR p_store <> 'app_store' THEN 'ignored'
        WHEN p_event = 'refund' THEN 'refunded'
        ELSE 'refund_reversed'
      END,
      p_event_at, p_now, p_now
    )
    ON CONFLICT (store, environment, store_transaction_id) DO NOTHING;
  END IF;

  SELECT * INTO STRICT v_r FROM iap_receipts r
  WHERE r.store = p_store AND r.environment = p_environment
    AND r.store_transaction_id = p_store_transaction_id
  FOR UPDATE;
  IF v_r.user_id IS NOT NULL AND v_r.user_id IS DISTINCT FROM v_owner THEN
    RAISE EXCEPTION '영수증 주인이 읽은 뒤 바뀌었다' USING ERRCODE = '40001';
  END IF;
  IF v_r.status = 'ignored' THEN
    RETURN QUERY SELECT v_r.id, 0, 'ignored'::text;
    RETURN;
  END IF;
  IF v_found AND v_r.last_event_at IS NOT NULL AND p_event_at <= v_r.last_event_at THEN
    RETURN QUERY SELECT v_r.id, coalesce(nuno_iap_settle(v_r.id, p_now), 0), 'stale'::text;
    RETURN;
  END IF;

  v_next := CASE
    WHEN p_event = 'refund' AND v_r.status IN ('granted', 'refund_reversed') THEN 'refunded'
    WHEN p_event = 'refund_reversal' AND v_r.status = 'refunded' THEN 'refund_reversed'
  END;
  IF v_next IS NOT NULL THEN
    UPDATE iap_receipts r
    SET status = v_next, version = r.version + 1, last_event_at = p_event_at, updated_at = p_now
    WHERE r.id = v_r.id;
  ELSIF v_found THEN
    UPDATE iap_receipts r SET last_event_at = p_event_at, updated_at = p_now WHERE r.id = v_r.id;
  END IF;
  RETURN QUERY SELECT v_r.id, coalesce(nuno_iap_settle(v_r.id, p_now), 0), 'settled'::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_iap_grant(uuid, text, text, text, text, integer, timestamptz, timestamptz)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_iap_refund(
  uuid, text, text, text, text, integer, text, timestamptz, timestamptz
)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_dev_add_fake_purchase(uuid, text, integer, boolean, timestamptz)
  TO nuno_api;
GRANT SELECT (receipt_id) ON gold_transactions TO nuno_api;
