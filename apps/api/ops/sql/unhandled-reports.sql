-- 운영자가 아직 처리하지 않은 신고. 관리 계정으로 돌린다(psql -f).
-- 접수 시각이 오래된 순이다. 24시간이 지나면 예약 작업이 알린 시각(escalated_at)을 적고 「공유 링크 만들기」 를 끈다.
-- 처리한 신고는 관리 계정으로 handled_at 을 적는다: UPDATE reports SET handled_at = now() WHERE id = '<신고 ID>';
SELECT
  r.id AS report_id,
  r.reason,
  r.seen_url,
  r.created_at,
  r.escalated_at,
  now() - r.created_at AS waiting,
  r.target_result_id,
  g.hidden_reason,
  g.storage_state
FROM reports r
LEFT JOIN generation_results g ON g.id = r.target_result_id
WHERE r.handled_at IS NULL
ORDER BY r.created_at, r.id;
