-- 운영자가 아직 처리하지 않은 신고. 관리 계정으로 돌린다(psql -f).
-- 접수 시각이 오래된 순이다. 24시간이 지나면 예약 작업이 알린 시각(escalated_at)을 적고 스위치를 끈다.
-- 결과 신고는 「공유 링크 만들기」(create_share_link), 게시물과 댓글 신고는 피드(feed_posts)를 끈다.
-- 처리한 신고는 관리 계정으로 handled_at 을 적는다: UPDATE reports SET handled_at = now() WHERE id = '<신고 ID>';
SELECT
  r.id AS report_id,
  r.target_kind,
  r.reason,
  r.seen_url,
  r.created_at,
  r.escalated_at,
  now() - r.created_at AS waiting,
  r.target_result_id,
  r.target_post_id,
  r.target_comment_id,
  coalesce(g.hidden_reason, pg.hidden_reason) AS hidden_reason,
  coalesce(g.storage_state, pg.storage_state) AS storage_state,
  p.hidden_reason AS post_hidden_reason,
  c.hidden_reason AS comment_hidden_reason,
  c.body AS comment_body
FROM reports r
LEFT JOIN generation_results g ON g.id = r.target_result_id
LEFT JOIN posts p ON p.id = r.target_post_id
LEFT JOIN generation_results pg ON pg.user_id = p.user_id AND pg.id = p.result_id
LEFT JOIN post_comments c ON c.id = r.target_comment_id
WHERE r.handled_at IS NULL
ORDER BY r.created_at, r.id;
