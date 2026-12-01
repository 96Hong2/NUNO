-- 판 23: 완성 룩 결과 화면 「결과가 이상해요」 의견.
-- 신고와 달리 결과를 숨기지 않고 운영자 알림도 없다. 결과 품질을 살피는 기록이다.
-- 결과와 사용자당 한 줄이다. 같은 결과에 다시 보내면 줄을 더하지 않고 사유와 시각만 바꾼다.
-- 외래 키는 판 17 공유 링크처럼 결과에 CASCADE 다. 계정 삭제 확정이 결과를 지우면 의견도 지워진다.
-- 표는 nuno_api 에 열지 않고 쓰기 함수 하나만 준다. 운영자 조회는 nuno_ops 의 SELECT 다.

CREATE TABLE result_feedback (
  user_id uuid NOT NULL,
  result_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('wrong_garment', 'body_face', 'other')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, result_id),
  FOREIGN KEY (user_id, result_id) REFERENCES generation_results (user_id, id) ON DELETE CASCADE
);
CREATE INDEX result_feedback_result ON result_feedback (result_id);

REVOKE ALL ON result_feedback FROM PUBLIC;
GRANT SELECT ON result_feedback TO nuno_ops;

-- 의견 한 줄을 넣거나 사유를 바꾼다. saved, not_found, account_inactive 가운데 하나를 준다.
-- 남의 결과, 없는 결과, 지운 결과, 숨긴 결과는 not_found 다. 결과는 숨기지 않는다.
-- 결과 행에 KEY SHARE 잠금을 걸어, 확인과 넣기 사이에 결과가 지워지지 않게 한다.
CREATE FUNCTION nuno_submit_result_feedback(
  p_user_id uuid,
  p_result_id uuid,
  p_reason text,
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

  INSERT INTO result_feedback (user_id, result_id, reason, created_at, updated_at)
  VALUES (p_user_id, p_result_id, p_reason, p_now, p_now)
  ON CONFLICT (user_id, result_id)
  DO UPDATE SET reason = EXCLUDED.reason, updated_at = EXCLUDED.updated_at;
  RETURN 'saved';
END;
$$;

REVOKE ALL ON FUNCTION nuno_submit_result_feedback(uuid, uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_submit_result_feedback(uuid, uuid, text, timestamptz) TO nuno_api;
