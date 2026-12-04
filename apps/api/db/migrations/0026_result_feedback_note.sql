-- 판 26: 「결과가 이상해요」 에서 「기타」 를 고르면 사용자가 적은 글을 의견과 함께 남긴다.
-- 글은 사유 other 일 때만 두고 1~200자다. 앞뒤 공백 정리와 빈 글을 null 로 바꾸기는 API 가 한다.
-- 글에 개인정보가 들어갈 수 있어 표는 그대로 nuno_api 에 열지 않는다. 운영자 조회는 nuno_ops 의 SELECT 다.
-- 결과에 CASCADE 인 외래 키도 그대로라, 계정 삭제 확정이 결과를 지우면 글도 함께 지워진다.

ALTER TABLE result_feedback
  ADD COLUMN note text
  CONSTRAINT result_feedback_note_ok
    CHECK (note IS NULL OR (reason = 'other' AND char_length(note) BETWEEN 1 AND 200));

-- 쓰기 함수는 글까지 받는 꼴 하나만 둔다. 같은 결과에 다시 보내면 사유와 글을 함께 바꾼다.
DROP FUNCTION nuno_submit_result_feedback(uuid, uuid, text, timestamptz);

CREATE FUNCTION nuno_submit_result_feedback(
  p_user_id uuid,
  p_result_id uuid,
  p_reason text,
  p_note text,
  p_now timestamptz
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p_user_id AND u.status = 'active') THEN
    RETURN 'account_inactive';
  END IF;
  PERFORM 1 FROM generation_results g
  WHERE g.id = p_result_id AND g.user_id = p_user_id
    AND g.storage_state <> 'deleted' AND g.hidden_at IS NULL
  FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  INSERT INTO result_feedback (user_id, result_id, reason, note, created_at, updated_at)
  VALUES (p_user_id, p_result_id, p_reason, p_note, p_now, p_now)
  ON CONFLICT (user_id, result_id)
  DO UPDATE SET reason = EXCLUDED.reason, note = EXCLUDED.note, updated_at = EXCLUDED.updated_at;
  RETURN 'saved';
END;
$$;

REVOKE ALL ON FUNCTION nuno_submit_result_feedback(uuid, uuid, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_submit_result_feedback(uuid, uuid, text, text, timestamptz)
  TO nuno_api;
