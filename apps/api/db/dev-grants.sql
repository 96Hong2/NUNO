-- 개발 DB 와 시험 DB 에만 돌리는 GRANT. 판 21 이 거둔 시험 장치 권한을 nuno_api 에 다시 준다.
-- 판 옮기기 뒤에 `pnpm --filter api dev-grants`(DATABASE_ADMIN_URL)로 돌린다. 여러 번 돌려도 같다.
-- 출시용 DB 에는 돌리지 않는다. 개발 서버(RDS)는 시험 계정, 시험 골드, 가짜 공급사를 계속 쓴다.

GRANT EXECUTE ON FUNCTION nuno_dev_sign_in(text, bytea, timestamptz, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_grant_test_gold(uuid, integer, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_dev_set_provider_mode(uuid, text, integer, boolean) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_dev_add_fake_purchase(uuid, text, integer, boolean, timestamptz)
  TO nuno_api;
-- worker 가 사용자별 가짜 공급사 모드를 읽고, API 와 worker 가 가짜 구매 목록을 읽는다.
GRANT SELECT ON dev_provider_modes, dev_fake_purchases TO nuno_api;
-- 판 28: 시험 공급사 고르기와 고른 줄 읽기(설정 「생성 공급사」 시트).
GRANT EXECUTE ON FUNCTION nuno_dev_set_provider_choice(uuid, uuid) TO nuno_api;
GRANT SELECT ON dev_provider_choices TO nuno_api;
