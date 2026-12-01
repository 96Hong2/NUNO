-- 판 19: 웹 신고를 사유별로 남긴다.
-- 판 17 은 같은 결과에 처리하지 않은 웹 신고가 있으면 사유가 달라도 새 행을 넣지 않았다.
-- 그래서 「기타」 뒤에 온 「아동 안전」 같은 사유가 기록되지 않았다.
-- 같은 결과, 같은 사유의 처리하지 않은 웹 신고가 있을 때만 새 행을 넣지 않고 duplicate 다.
-- 앱 신고, 열기 판정, 잠금 순서는 판 17 그대로다. 권한은 CREATE OR REPLACE 가 그대로 둔다.
CREATE OR REPLACE FUNCTION nuno_report_share_link(
  p_user_id uuid,
  p_token text,
  p_reason text,
  p_seen_url text,
  p_now timestamptz
) RETURNS TABLE (report_id uuid, outcome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_result uuid;
  v_id uuid;
BEGIN
  v_result := (nuno_open_share_link(p_token, p_user_id, p_now)).result_id;
  IF v_result IS NULL THEN
    outcome := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_user_id IS NOT NULL THEN
    RETURN QUERY SELECT * FROM nuno_submit_report(p_user_id, v_result, p_reason, p_seen_url, p_now);
    RETURN;
  END IF;

  -- 같은 결과의 웹 신고를 줄 세운다. 이 잠금 하나만 잡으므로 사용자 행 잠금 순서와 엇갈리지 않는다.
  PERFORM 1 FROM generation_results g WHERE g.id = v_result FOR UPDATE;
  SELECT r.id INTO v_id FROM reports r
  WHERE r.source = 'web' AND r.target_kind = 'generation_result'
    AND r.target_result_id = v_result AND r.reason = p_reason AND r.handled_at IS NULL
  LIMIT 1;
  IF v_id IS NOT NULL THEN
    report_id := v_id;
    outcome := 'duplicate';
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO reports (reporter_id, target_kind, target_result_id, reason, seen_url, created_at, source)
  VALUES (NULL, 'generation_result', v_result, p_reason, p_seen_url, p_now, 'web')
  RETURNING id INTO v_id;
  report_id := v_id;
  outcome := 'created';
  RETURN NEXT;
END;
$$;
