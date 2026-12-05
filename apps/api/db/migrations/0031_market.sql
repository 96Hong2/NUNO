-- 판 31: 트윈 마켓. NUNO 가 만든 꾸미기 상품(헤어, 메이크업)을 골드로 산다.
-- 상품과 값의 정본은 market_items 다. 앱은 서버가 준 값만 보이고, 값을 바꿀 때는 새 판을 더한다.
-- 헤어 상품 하나는 그 스타일을 트윈 여섯 모두에 쓰는 권리다. 산 상품은 market_ownerships 에 한 줄씩 남는다.
-- nuno_api 는 두 표에 권한이 없고, 목록 함수와 구매 함수만 부른다.

-- 2차 출시 기능이라 출시 DB 는 꺼진 채 시작한다. 개발 DB 와 시험 DB 는 scripts/e2e-api.mjs 가 켠다.
INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('twin_market', false, '2차 출시 전', 'migration');

CREATE TABLE market_items (
  id text PRIMARY KEY CHECK (id = kind || ':' || code),
  kind text NOT NULL CHECK (kind IN ('hair', 'makeup')),
  code text NOT NULL CHECK (code ~ '^[a-z0-9-]{1,40}$'),
  price_gold integer NOT NULL CHECK (price_gold > 0),
  on_sale boolean NOT NULL DEFAULT true,
  sort integer NOT NULL,
  UNIQUE (kind, code)
);

CREATE TABLE market_ownerships (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  item_id text NOT NULL REFERENCES market_items (id),
  -- 원장 거래는 계정 삭제 뒤에도 남는다(사용자 연결만 끊긴다). 보유 줄은 사용자와 함께 지워진다.
  transaction_id uuid NOT NULL REFERENCES gold_transactions (id),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, item_id)
);
CREATE INDEX market_ownerships_transaction ON market_ownerships (transaction_id);

REVOKE ALL ON market_items, market_ownerships FROM PUBLIC;

-- 헤어 여덟은 앱 TWIN_HAIRS, 메이크업 다섯은 TWIN_MAKEUPS 의 코드와 순서 그대로다.
INSERT INTO market_items (id, kind, code, price_gold, sort) VALUES
  ('hair:side-braid', 'hair', 'side-braid', 20, 1),
  ('hair:wave-bang', 'hair', 'wave-bang', 20, 2),
  ('hair:wine-halfup', 'hair', 'wine-halfup', 20, 3),
  ('hair:long-seethrough', 'hair', 'long-seethrough', 20, 4),
  ('hair:hime-bang', 'hair', 'hime-bang', 20, 5),
  ('hair:layered', 'hair', 'layered', 20, 6),
  ('hair:ribbon-bun', 'hair', 'ribbon-bun', 20, 7),
  ('hair:messy-bun', 'hair', 'messy-bun', 20, 8),
  ('makeup:natural', 'makeup', 'natural', 10, 11),
  ('makeup:pink-blush', 'makeup', 'pink-blush', 10, 12),
  ('makeup:glossy-rose', 'makeup', 'glossy-rose', 10, 13),
  ('makeup:wine-mood', 'makeup', 'wine-mood', 10, 14),
  ('makeup:purple-point', 'makeup', 'purple-point', 10, 15);

-- 고객지원 조정(adjustment)과 섞이지 않게 마켓 구매는 거래 종류를 따로 둔다.
ALTER TABLE gold_transactions DROP CONSTRAINT gold_transactions_kind_check;
ALTER TABLE gold_transactions ADD CONSTRAINT gold_transactions_kind_check CHECK (kind IN (
  'trial_grant', 'free_grant', 'hold', 'capture', 'release', 'closet_slot',
  'purchase', 'refund', 'refund_reversal', 'sandbox_grant', 'adjustment', 'market_purchase'
));

-- 판매 중인 상품과 그 사용자의 보유 여부. 사용자가 비면(가입 전) 모두 보유 아님이다.
CREATE FUNCTION nuno_market_items(p_user_id uuid)
RETURNS TABLE (id text, kind text, code text, price_gold integer, owned boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT i.id, i.kind, i.code, i.price_gold,
    p_user_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM market_ownerships o WHERE o.user_id = p_user_id AND o.item_id = i.id
    )
  FROM market_items i
  WHERE i.on_sale
  ORDER BY i.sort;
$$;

-- 그 사용자가 가진 상품 ID. 판매를 내린 상품도 들어간다.
CREATE FUNCTION nuno_market_owned(p_user_id uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(array_agg(o.item_id ORDER BY o.item_id), '{}')
  FROM market_ownerships o WHERE o.user_id = p_user_id;
$$;

-- 장바구니 결제 한 번. 묶기 없이 거래 하나로 확정한다(판 11 「옷장 칸 추가」 와 같은 꼴).
-- 무상 골드를 먼저, 모자란 몫을 유상 골드에서 뺀다. 무상 몫은 promo_used, 유상 몫은 revenue 로 간다.
-- 무료 장(trial)으로는 사지 못한다. 거절은 예외가 아니라 error_code 로 돌려준다.
-- p_expected_total 은 앱이 보인 합계다. 지금 값의 합과 다르면 차감하지 않고 price_changed 다.
-- 같은 요청 ID 를 다시 보내면 거래를 더하지 않고 지금 보유를 준다. 남의 요청 ID 면 request_mismatch 다.
CREATE FUNCTION nuno_buy_market_items(
  p_user_id uuid,
  p_request_id text,
  p_item_ids text[],
  p_expected_total integer,
  p_now timestamptz
) RETURNS TABLE (owned text[], spent integer, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user_status text;
  v_key text := 'market:' || p_request_id;
  v_owner uuid;
  v_count integer := coalesce(cardinality(p_item_ids), 0);
  v_found integer;
  v_total integer;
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
    RETURN QUERY SELECT NULL::text[], NULL::integer, 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT t.user_id INTO v_owner FROM gold_transactions t WHERE t.idempotency_key = v_key;
  IF FOUND THEN
    IF v_owner IS DISTINCT FROM p_user_id THEN
      RETURN QUERY SELECT NULL::text[], NULL::integer, 'request_mismatch'::text;
    ELSE
      RETURN QUERY SELECT nuno_market_owned(p_user_id), 0, NULL::text;
    END IF;
    RETURN;
  END IF;

  IF (SELECT f.enabled FROM feature_switches f WHERE f.key = 'twin_market') IS NOT TRUE THEN
    RETURN QUERY SELECT NULL::text[], NULL::integer, 'switch_off'::text;
    RETURN;
  END IF;

  -- 비었거나, 겹치거나, 판매 중이 아닌 ID 가 있으면 받지 않는다. 판매 중인 상품만 세므로 겹침이 없으면 수도 넘지 않는다.
  SELECT count(*)::integer, coalesce(sum(i.price_gold), 0)::integer INTO v_found, v_total
  FROM market_items i WHERE i.on_sale AND i.id = ANY (p_item_ids);
  IF v_count = 0
    OR v_count <> (SELECT count(DISTINCT x) FROM unnest(p_item_ids) x)
    OR v_found <> v_count THEN
    RETURN QUERY SELECT NULL::text[], NULL::integer, 'invalid_items'::text;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM market_ownerships o WHERE o.user_id = p_user_id AND o.item_id = ANY (p_item_ids)
  ) THEN
    RETURN QUERY SELECT nuno_market_owned(p_user_id), NULL::integer, 'already_owned'::text;
    RETURN;
  END IF;

  IF p_expected_total IS DISTINCT FROM v_total THEN
    RETURN QUERY SELECT NULL::text[], NULL::integer, 'price_changed'::text;
    RETURN;
  END IF;

  v_free := nuno_gold_account(p_user_id, 'free_gold');
  v_paid := nuno_gold_account(p_user_id, 'paid_gold');
  v_free_balance := nuno_gold_balance(v_free);
  v_paid_balance := nuno_gold_balance(v_paid);
  -- 환불로 유상 잔액이 음수인 동안은 무상 골드가 있어도 받지 않는다. 옷장 칸 추가와 같은 규칙이다.
  IF v_paid_balance < 0 OR v_free_balance + v_paid_balance < v_total THEN
    RETURN QUERY SELECT NULL::text[], NULL::integer, 'insufficient_gold'::text;
    RETURN;
  END IF;
  v_take_free := least(greatest(v_free_balance, 0), v_total);
  v_take_paid := v_total - v_take_free;

  v_tx := nuno_gold_transaction(p_user_id, 'market_purchase', v_key, NULL, NULL, p_now);
  IF v_tx IS NULL THEN
    -- 다른 계정이 같은 요청 ID 를 먼저 커밋했다. 사용자 잠금은 계정마다라 위 조회로는 보지 못한다.
    SELECT t.user_id INTO v_owner FROM gold_transactions t WHERE t.idempotency_key = v_key;
    IF v_owner IS DISTINCT FROM p_user_id THEN
      RETURN QUERY SELECT NULL::text[], NULL::integer, 'request_mismatch'::text;
    ELSE
      RETURN QUERY SELECT nuno_market_owned(p_user_id), 0, NULL::text;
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
  INSERT INTO market_ownerships (user_id, item_id, transaction_id, created_at)
  SELECT p_user_id, x, v_tx, p_now FROM unnest(p_item_ids) x;

  RETURN QUERY SELECT nuno_market_owned(p_user_id), v_total, NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_market_items(uuid) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_buy_market_items(uuid, text, text[], integer, timestamptz) TO nuno_api;
