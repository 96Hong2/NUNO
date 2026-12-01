-- 판 22: 「이대로 입히기」 입력으로 쓰는 트윈 기준 사진과 판 번호.
-- 판 번호 1 은 프리셋 기본 사진이다(user_id 가 빈 행 여섯, 키 preset/<프리셋>/1.jpg).
-- 사용자가 꾸민 정면 사진은 사용자와 프리셋마다 2 부터 1씩 오르는 번호를 받는다. 지운 번호는 다시 쓰지 않는다.
-- 작업 입력 목록의 twin {preset, version} 만으로 어느 사진인지 정해진다.
-- 표는 nuno_api 에 열지 않고 함수 셋만 준다. 새 번호는 판 7 처럼 users 행을 먼저 잠근 뒤 정한다.
-- 계정 삭제 확정이 users 를 지우면 사용자 행은 CASCADE 로 함께 지워진다. 파일은 u/<사용자>/ 접두어 삭제가 지운다.

CREATE TABLE twin_reference_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users (id) ON DELETE CASCADE,
  preset_key text NOT NULL CHECK (preset_key IN ('yuna', 'harin', 'serin', 'moa', 'lulu', 'noel')),
  version integer NOT NULL CHECK (version >= 1),
  front_image_key text NOT NULL,
  -- 사진 바이트의 해시. 프리셋 행은 비운다(파일은 운영자가 넣는다).
  sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- 사진에 영향을 주는 꾸민 값의 해시. 같은 값을 다시 올리면 새 행 없이 같은 번호를 준다.
  params_hash text CHECK (params_hash ~ '^[0-9a-f]{64}$'),
  -- 이미지 검사를 통과한 시각.
  checked_at timestamptz,
  created_at timestamptz NOT NULL,
  UNIQUE NULLS NOT DISTINCT (user_id, preset_key, version),
  CHECK (
    CASE
      WHEN user_id IS NULL THEN version = 1 AND sha256 IS NULL AND params_hash IS NULL
        AND front_image_key = 'preset/' || preset_key || '/1.jpg'
      ELSE version >= 2 AND sha256 IS NOT NULL AND params_hash IS NOT NULL AND checked_at IS NOT NULL
        AND left(front_image_key, length('u/' || user_id || '/twin/' || preset_key || '/'))
          = 'u/' || user_id || '/twin/' || preset_key || '/'
    END
  )
);

CREATE INDEX twin_reference_sets_user_created ON twin_reference_sets (user_id, created_at);

REVOKE ALL ON twin_reference_sets FROM PUBLIC;

INSERT INTO twin_reference_sets (user_id, preset_key, version, front_image_key, created_at)
SELECT NULL, p.key, 1, 'preset/' || p.key || '/1.jpg', now()
FROM unnest(ARRAY['yuna', 'harin', 'serin', 'moa', 'lulu', 'noel']) AS p (key);

-- 앱이 꾸민 정면 사진을 올리는 기능. 실제 이미지 검사 어댑터가 붙기 전까지 꺼 둔다.
-- 꺼져 있으면 앱은 사진을 올리지 않고 판 번호 1 로 접수한다.
INSERT INTO feature_switches (key, enabled, reason, updated_by)
VALUES ('twin_reference_upload', false, '실제 이미지 검사 어댑터 전', 'migration');

-- 사진을 받기 전에 라우트가 거절할지 정할 때 쓴다. 잠그지 않는다.
-- 계정 상태, 한국 날짜 오늘 더한 행 수, 그 프리셋의 마지막 행을 한 줄로 준다. 행이 없으면 마지막 행 칸이 빈다.
CREATE FUNCTION nuno_latest_twin_reference(p_user_id uuid, p_preset text, p_now timestamptz)
RETURNS TABLE (
  account_status text, today_count integer, version integer, params_hash text,
  front_image_key text, sha256 text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.status,
         (SELECT count(*)::integer FROM twin_reference_sets t
          WHERE t.user_id = p_user_id
            AND (t.created_at AT TIME ZONE 'Asia/Seoul')::date = (p_now AT TIME ZONE 'Asia/Seoul')::date),
         lr.version, lr.params_hash, lr.front_image_key, lr.sha256
  FROM users u
  LEFT JOIN LATERAL (
    SELECT t.version, t.params_hash, t.front_image_key, t.sha256
    FROM twin_reference_sets t
    WHERE t.user_id = p_user_id AND t.preset_key = p_preset
    ORDER BY t.version DESC LIMIT 1
  ) lr ON true
  WHERE u.id = p_user_id;
$$;

-- 검사를 통과해 저장한 사진으로 새 판을 더한다.
-- p_reuse 가 참이고 마지막 행의 params_hash 가 같으면 새 행 없이 그 번호를 준다(created 거짓).
-- key_in_use 는 결과와 상관없이 같은 키를 가리키는 행이 있는지다. 라우트는 거짓일 때만 방금 쓴 파일을 지운다.
CREATE FUNCTION nuno_add_twin_reference(
  p_user_id uuid, p_preset text, p_key text, p_sha256 text, p_params_hash text,
  p_now timestamptz, p_daily_limit integer, p_reuse boolean
) RETURNS TABLE (version integer, sha256 text, created boolean, key_in_use boolean, error_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_last twin_reference_sets%ROWTYPE;
  v_count integer;
  v_version integer;
  v_prefix text := 'u/' || p_user_id || '/twin/' || p_preset || '/';
BEGIN
  -- 같은 사용자의 동시 올리기가 같은 번호를 받거나 상한을 함께 넘지 않게 사용자 행을 먼저 잠근다.
  SELECT u.status INTO v_status FROM users u WHERE u.id = p_user_id FOR UPDATE;
  IF left(p_key, length(v_prefix)) <> v_prefix THEN
    RAISE EXCEPTION '트윈 사진 키가 그 사용자와 프리셋 아래가 아니다: %', p_key;
  END IF;
  IF v_status IS DISTINCT FROM 'active' THEN
    RETURN QUERY SELECT NULL::integer, NULL::text, false,
      EXISTS (SELECT 1 FROM twin_reference_sets t WHERE t.front_image_key = p_key), 'account_inactive'::text;
    RETURN;
  END IF;

  SELECT t.* INTO v_last FROM twin_reference_sets t
  WHERE t.user_id = p_user_id AND t.preset_key = p_preset
  ORDER BY t.version DESC LIMIT 1;
  IF p_reuse AND FOUND AND v_last.params_hash = p_params_hash THEN
    RETURN QUERY SELECT v_last.version, v_last.sha256, false,
      EXISTS (SELECT 1 FROM twin_reference_sets t WHERE t.front_image_key = p_key), NULL::text;
    RETURN;
  END IF;

  SELECT count(*) INTO v_count FROM twin_reference_sets t
  WHERE t.user_id = p_user_id
    AND (t.created_at AT TIME ZONE 'Asia/Seoul')::date = (p_now AT TIME ZONE 'Asia/Seoul')::date;
  IF v_count >= p_daily_limit THEN
    RETURN QUERY SELECT NULL::integer, NULL::text, false,
      EXISTS (SELECT 1 FROM twin_reference_sets t WHERE t.front_image_key = p_key),
      'twin_reference_daily_limit'::text;
    RETURN;
  END IF;

  -- 지운 번호를 다시 쓰지 않도록 마지막 번호에 1을 더한다. 사용자 번호는 2 부터다.
  v_version := coalesce(v_last.version, 1) + 1;
  INSERT INTO twin_reference_sets
    (user_id, preset_key, version, front_image_key, sha256, params_hash, checked_at, created_at)
  VALUES (p_user_id, p_preset, v_version, p_key, p_sha256, p_params_hash, p_now, p_now);
  RETURN QUERY SELECT v_version, p_sha256, true, true, NULL::text;
END;
$$;

-- 접수와 worker 가 판 번호로 사진 키와 해시를 얻는다. 1 이면 프리셋 기본 행, 2 이상이면 그 사용자의 행이다.
-- 남의 행과 없는 행은 빈 결과다.
CREATE FUNCTION nuno_twin_reference(p_user_id uuid, p_preset text, p_version integer)
RETURNS TABLE (front_image_key text, sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT t.front_image_key, t.sha256
  FROM twin_reference_sets t
  WHERE t.preset_key = p_preset AND t.version = p_version
    AND ((p_version = 1 AND t.user_id IS NULL) OR (p_version > 1 AND t.user_id = p_user_id));
$$;

-- 룩이 어느 트윈 판으로 만든 결과인지. 작업 입력 목록의 twin.version 을 옮겨 적는다.
-- 「다른 룩북에 추가」 로 만든 룩은 원래 룩의 값을 그대로 적는다.
ALTER TABLE looks ADD COLUMN twin_version integer CHECK (twin_version >= 1);

-- 입력 목록의 트윈 판 번호. 번호 칸이 없거나 양의 정수가 아니면 기본 판 1 이다.
-- 판 22 전의 앱은 늘 1 을 보냈다.
CREATE FUNCTION nuno_manifest_twin_version(p_manifest jsonb) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_manifest -> 'twin' -> 'version') = 'number'
      AND (p_manifest -> 'twin' ->> 'version') ~ '^[1-9][0-9]{0,8}$'
    THEN (p_manifest -> 'twin' ->> 'version')::integer
    ELSE 1
  END;
$$;

UPDATE looks l
SET twin_version = nuno_manifest_twin_version(j.input_manifest)
FROM generation_results r JOIN generation_jobs j ON j.id = r.job_id
WHERE r.id = l.result_id;

UPDATE looks SET twin_version = 1 WHERE twin_version IS NULL;

-- 판 12 동작에 더해, 새 룩에 작업 입력 목록의 트윈 판 번호를 적는다.
CREATE OR REPLACE FUNCTION nuno_keep_result(
  p_user_id uuid,
  p_job_id uuid,
  p_kept_key text,
  p_worn_items jsonb,
  p_now timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_result generation_results%ROWTYPE;
  v_manifest jsonb;
  v_look uuid;
BEGIN
  PERFORM 1 FROM users u WHERE u.id = p_user_id FOR UPDATE;
  SELECT r.* INTO v_result
  FROM generation_results r JOIN generation_jobs j ON j.id = r.job_id
  WHERE r.job_id = p_job_id AND r.user_id = p_user_id AND j.status = 'succeeded'
  FOR UPDATE OF r;
  IF NOT FOUND OR v_result.storage_state = 'deleted' OR v_result.hidden_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  IF v_result.storage_state = 'gen30' AND v_result.delete_due_at <= p_now THEN
    RETURN NULL;
  END IF;

  IF v_result.storage_state = 'gen30' THEN
    UPDATE generation_results
    SET storage_state = 'kept', r2_key = p_kept_key, delete_due_at = NULL
    WHERE id = v_result.id;
  END IF;

  SELECT j.input_manifest INTO v_manifest FROM generation_jobs j WHERE j.id = p_job_id;
  INSERT INTO looks (user_id, lookbook_id, result_id, worn_items, saved_at, twin_version)
  VALUES (p_user_id, NULL, v_result.id, coalesce(p_worn_items, '[]'::jsonb), p_now,
          nuno_manifest_twin_version(v_manifest))
  ON CONFLICT (user_id, lookbook_id, result_id) DO NOTHING
  RETURNING id INTO v_look;
  IF v_look IS NULL THEN
    SELECT l.id INTO v_look FROM looks l
    WHERE l.user_id = p_user_id AND l.lookbook_id IS NULL AND l.result_id = v_result.id;
  END IF;
  RETURN v_look;
END;
$$;

GRANT EXECUTE ON FUNCTION nuno_latest_twin_reference(uuid, text, timestamptz) TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_add_twin_reference(uuid, text, text, text, text, timestamptz, integer, boolean)
  TO nuno_api;
GRANT EXECUTE ON FUNCTION nuno_twin_reference(uuid, text, integer) TO nuno_api;
