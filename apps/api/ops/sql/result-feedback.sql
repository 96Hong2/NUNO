-- 최근 30일 「결과가 이상해요」 의견. 관리 계정으로 돌린다(psql -f).
-- note 는 사용자가 「기타」 에 적은 글이라 개인정보가 들어 있을 수 있다. 결과를 밖으로 옮기거나 공유하지 않는다.
-- 사용자 ID 는 내지 않는다. 결과 품질을 살피는 데는 결과 ID 와 사유, 글이면 된다.
SELECT
  f.result_id,
  f.reason,
  f.note,
  f.updated_at,
  g.storage_state
FROM result_feedback f
JOIN generation_results g ON g.id = f.result_id
WHERE f.updated_at > now() - interval '30 days'
ORDER BY f.updated_at DESC, f.result_id;
