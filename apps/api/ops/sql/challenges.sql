-- 챌린지 목록과 참여 수를 본다. 관리 계정으로 돌린다.
-- psql -f apps/api/ops/sql/challenges.sql
-- 참여한 사람 수와 꼬리표 게시물 수는 신고로 숨긴 게시물과 결과를 숨기거나 지운 게시물을 뺀 값이다.
-- 앱 카드의 수는 보는 사람마다 공개 범위와 차단을 더 걸어 세므로 이 수보다 작을 수 있다.
SELECT
  c.week_start,
  c.title,
  count(DISTINCT p.user_id) AS joined_users,
  count(p.id) AS tagged_posts,
  c.created_by,
  c.created_at,
  c.removed_at,
  c.removed_by,
  c.id
FROM challenges c
LEFT JOIN posts p ON p.challenge_id = c.id AND p.hidden_at IS NULL
  AND EXISTS (
    SELECT 1 FROM generation_results g
    WHERE g.user_id = p.user_id AND g.id = p.result_id AND g.hidden_at IS NULL AND g.storage_state <> 'deleted'
  )
GROUP BY c.id
ORDER BY c.week_start DESC, c.created_at DESC;
