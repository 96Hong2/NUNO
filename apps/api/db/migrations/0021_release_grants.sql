-- 판 21: 출시용 DB 에 시험 장치를 두지 않는다.
-- 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 모드, 가짜 구매 기록 함수와 그 두 표를 nuno_api 가 쓰지 못하게 거둔다.
-- 개발 DB 와 시험 DB 는 판을 옮긴 뒤 db/dev-grants.sql 을 따로 돌려 다시 준다. 출시용 DB 에는 돌리지 않는다.
-- 표와 함수는 그대로 둔다. 계정 삭제 확정(판 14)이 dev_provider_modes 줄을 지우고, 판 파일은 고치지 않는다.

REVOKE EXECUTE ON FUNCTION nuno_grant_test_gold(uuid, integer, timestamptz) FROM nuno_api;
REVOKE EXECUTE ON FUNCTION nuno_dev_set_provider_mode(uuid, text, integer, boolean) FROM nuno_api;
REVOKE EXECUTE ON FUNCTION nuno_dev_add_fake_purchase(uuid, text, integer, boolean, timestamptz)
  FROM nuno_api;
-- 함수는 만들 때 PUBLIC 에도 EXECUTE 가 붙는다. PUBLIC 몫이 남으면 nuno_api 도 부를 수 있다.
REVOKE EXECUTE ON FUNCTION nuno_grant_test_gold(uuid, integer, timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_dev_set_provider_mode(uuid, text, integer, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nuno_dev_add_fake_purchase(uuid, text, integer, boolean, timestamptz)
  FROM PUBLIC;

REVOKE SELECT ON dev_provider_modes, dev_fake_purchases FROM nuno_api;

-- 시험 계정 로그인(provider 'dev')도 DB 권한으로 가른다.
-- 본문은 그대로 두고 이름만 nuno_sign_in_any 로 바꿔 nuno_api 가 직접 부르지 못하게 한다.
-- nuno_sign_in 은 'dev' 를 거절하는 얇은 함수가 되고, 'dev' 는 nuno_dev_sign_in 으로만 들어간다.
-- nuno_dev_sign_in 의 EXECUTE 는 db/dev-grants.sql 만 준다.
ALTER FUNCTION nuno_sign_in(text, text, bytea, timestamptz, timestamptz) RENAME TO nuno_sign_in_any;
REVOKE EXECUTE ON FUNCTION nuno_sign_in_any(text, text, bytea, timestamptz, timestamptz)
  FROM nuno_api, PUBLIC;

CREATE FUNCTION nuno_sign_in(
  p_provider text,
  p_subject text,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_now timestamptz
) RETURNS TABLE (user_id uuid, created boolean, deletion_cancelled boolean, account_deleted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_provider = 'dev' THEN
    RAISE EXCEPTION 'dev 신원은 nuno_dev_sign_in 으로만 로그인한다' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM nuno_sign_in_any(p_provider, p_subject, p_token_hash, p_expires_at, p_now);
END;
$$;
REVOKE EXECUTE ON FUNCTION nuno_sign_in(text, text, bytea, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_sign_in(text, text, bytea, timestamptz, timestamptz) TO nuno_api;

CREATE FUNCTION nuno_dev_sign_in(
  p_subject text,
  p_token_hash bytea,
  p_expires_at timestamptz,
  p_now timestamptz
) RETURNS TABLE (user_id uuid, created boolean, deletion_cancelled boolean, account_deleted boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT * FROM nuno_sign_in_any('dev', p_subject, p_token_hash, p_expires_at, p_now);
$$;
REVOKE EXECUTE ON FUNCTION nuno_dev_sign_in(text, bytea, timestamptz, timestamptz) FROM PUBLIC;
