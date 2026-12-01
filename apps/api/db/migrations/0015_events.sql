-- 판 15: 사용 이벤트(events).
-- 앱은 이벤트를 기기 표에 먼저 적고, 가입한 뒤 세션으로 올린다. 가입 전 이벤트는 서버에 오지 않는다.
-- 이벤트 ID 는 기기가 만든 값이다. 같은 ID 를 다시 받아도 행 하나만 둔다.
-- 사용자 외래 키는 ON DELETE CASCADE 다. 계정 삭제 확정이 users 를 지우면 이벤트도 함께 지워진다.
-- nuno_api 는 표를 읽거나 고치지 못하고, 아래 함수로 넣기만 한다. 집계는 관리 계정으로 한다.

CREATE TABLE events (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name IN (
    'birth_date_entered', 'twin_chosen', 'garment_added', 'garment_add_abandoned',
    'outfit_saved', 'first_outfit_saved', 'try_on_requested', 'app_opened'
  )),
  props jsonb NOT NULL CHECK (jsonb_typeof(props) = 'object'),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL
);
CREATE INDEX events_user_received ON events (user_id, received_at);

REVOKE ALL ON events FROM PUBLIC;

-- 이벤트 묶음을 넣는다. p_events 는 API 가 검사한 [{ id, name, props, occurredAt }] 배열이다.
-- 이미 있는 ID 는 넣지 않고 세지도 않는다. 받은 시각 기준 24시간 동안 새로 넣은 수가 p_daily_limit 을 넘으면
-- 묶음 전체를 넣지 않고 event_limit 이다. 같은 사용자의 묶음 둘이 겹치면 사용자 행 잠금으로 줄을 세운다.
CREATE FUNCTION nuno_record_events(
  p_user_id uuid,
  p_events jsonb,
  p_now timestamptz,
  p_daily_limit integer
)
RETURNS TABLE (accepted integer, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_recent integer;
  v_new integer;
BEGIN
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR NO KEY UPDATE;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN QUERY SELECT 0, 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT count(DISTINCT (e ->> 'id')::uuid) INTO v_new
  FROM jsonb_array_elements(p_events) e
  WHERE NOT EXISTS (SELECT 1 FROM events x WHERE x.id = (e ->> 'id')::uuid);
  SELECT count(*) INTO v_recent FROM events x
  WHERE x.user_id = p_user_id AND x.received_at > p_now - interval '24 hours';
  IF v_recent + v_new > p_daily_limit THEN
    RETURN QUERY SELECT 0, 'event_limit'::text;
    RETURN;
  END IF;

  INSERT INTO events (id, user_id, name, props, occurred_at, received_at)
  SELECT DISTINCT ON ((e ->> 'id')::uuid)
    (e ->> 'id')::uuid, p_user_id, e ->> 'name', e -> 'props', (e ->> 'occurredAt')::timestamptz, p_now
  FROM jsonb_array_elements(p_events) e
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT v_new, NULL::text;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_record_events(uuid, jsonb, timestamptz, integer) TO nuno_api;
