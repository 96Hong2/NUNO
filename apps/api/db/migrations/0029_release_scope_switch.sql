-- 판 29: 출시 범위 스위치. 켜면 앱이 2차 출시 화면을 보이고, 끄면 1차 출시 화면만 보인다.
-- 화면만 가리는 스위치다. 2차 기능의 서버 검사는 그 기능의 스위치가 따로 맡는다.
-- 출시 DB 는 꺼진 채 시작한다. 켜고 끄기는 운영 명령(nuno_ops_set_switch)으로 한다.
-- 0001 의 nuno_api 칸 단위 SELECT 와 0012 의 nuno_ops 표 단위 SELECT 가 새 행에도 그대로 걸린다.
INSERT INTO feature_switches (key, enabled, reason, updated_by) VALUES
  ('release_scope_2', false, '2차 출시 전', 'migration');
