-- 판 41: 작업 조회가 그 작업의 트윈과 입은 옷을 함께 준다. 기기의 요청 기록이 없어도 결과 화면이 입은 옷을 보인다.
-- 판 33 처럼 nuno_api 에 입력 목록 칸을 열지 않고, 그 사용자의 작업 하나에서 보일 값만 돌려주는 함수를 준다.
-- 옷마다 ID, 이름, 분류, 옷장 칸(기본 제공 옷은 null), 고른 착용 방식만 준다. 올린 그림 ID, 해시, 무대 자리는 뺀다.
-- 꼴이 틀린 줄은 건너뛴다. 남의 작업이면 줄이 없다.

CREATE FUNCTION nuno_job_worn(p_user_id uuid, p_job_id uuid)
RETURNS TABLE (twin_preset text, worn_items jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
           WHEN j.input_manifest -> 'twin' ->> 'preset' IN ('yuna', 'harin', 'serin', 'moa', 'lulu', 'noel')
           THEN j.input_manifest -> 'twin' ->> 'preset'
         END,
         COALESCE(
           (SELECT jsonb_agg(
                     jsonb_build_object(
                       'id', i.item -> 'id',
                       'name', i.item -> 'name',
                       'category', i.item -> 'category',
                       'closet', CASE WHEN jsonb_typeof(i.item -> 'closet') = 'string' THEN i.item -> 'closet' END
                     )
                     || CASE WHEN jsonb_typeof(i.item -> 'wear') = 'string'
                             THEN jsonb_build_object('wear', i.item -> 'wear')
                             ELSE '{}'::jsonb END
                     ORDER BY i.n)
            FROM jsonb_array_elements(
                   CASE WHEN jsonb_typeof(j.input_manifest -> 'items') = 'array'
                        THEN j.input_manifest -> 'items' ELSE '[]'::jsonb END
                 ) WITH ORDINALITY AS i(item, n)
            WHERE jsonb_typeof(i.item -> 'id') = 'string'
              AND jsonb_typeof(i.item -> 'name') = 'string'
              AND jsonb_typeof(i.item -> 'category') = 'string'),
           '[]'::jsonb)
  FROM generation_jobs j
  WHERE j.id = p_job_id AND j.user_id = p_user_id;
$$;

REVOKE ALL ON FUNCTION nuno_job_worn(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_job_worn(uuid, uuid) TO nuno_api;
