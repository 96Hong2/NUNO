-- 스토어 거래 ID 로 충전 영수증과 그 충전이 들어간 골드 계정의 잔액을 본다. 관리 계정으로 돌린다.
-- psql -v tx='<스토어 거래 ID>' -f apps/api/ops/sql/receipt-by-transaction.sql
-- 계정 삭제 확정 전과 뒤 모두 같은 줄이 나온다. 확정 뒤에는 user_id 가 비고 account_detached_at 이 채워진다.
-- 유상 충전은 paid_gold, 샌드박스 충전은 free_gold 계정이다. 잔액이 음수면 환불로 회수한 골드가 남은 골드보다 많다.
-- 환불 신청에 답할 때는 account_balance 를 넘지 않게 안내한다. 빠진 환불은 adjustment 거래로 바로잡는다.
SELECT
  r.id AS receipt_id,
  r.store,
  r.environment,
  r.store_transaction_id,
  r.product_id,
  r.gold_amount,
  r.status,
  r.version,
  r.purchased_at,
  r.updated_at,
  r.user_id,
  a.id AS account_id,
  a.kind AS account_kind,
  a.detached_at AS account_detached_at,
  (SELECT coalesce(sum(e.amount), 0) FROM gold_entries e WHERE e.account_id = a.id) AS account_balance,
  (SELECT coalesce(sum(e.amount), 0)
   FROM gold_entries e JOIN gold_transactions t ON t.id = e.transaction_id
   WHERE t.receipt_id = r.id AND e.account_id = a.id) AS receipt_gold_now
FROM iap_receipts r
LEFT JOIN LATERAL (
  SELECT DISTINCT acc.id, acc.kind, acc.detached_at
  FROM gold_transactions t
  JOIN gold_entries e ON e.transaction_id = t.id
  JOIN gold_accounts acc ON acc.id = e.account_id
  WHERE t.receipt_id = r.id AND acc.kind IN ('paid_gold', 'free_gold')
) a ON true
WHERE r.store_transaction_id = :'tx'
ORDER BY r.environment, a.kind;
