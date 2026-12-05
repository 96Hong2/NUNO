-- 판 33: 완성 룩을 만든 트윈의 프리셋 키. 피팅룸 「룩북」 칸의 「홈 화면 룩」 카드가 트윈 이름을 보이는 데 쓴다.
-- 트윈 키는 생성 작업 입력 목록(generation_jobs.input_manifest)의 twin.preset 에만 있다.
-- nuno_api 에 입력 목록 칸을 열지 않고, 그 사용자의 결과 하나의 프리셋 키만 돌려주는 함수를 준다.
-- 프리셋 여섯은 판 22 의 twin_reference_sets.preset_key CHECK 와 같다. 여섯이 아니거나 남의 결과면 빈 값이다.

CREATE FUNCTION nuno_result_twin_preset(p_user_id uuid, p_result_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
           WHEN j.input_manifest -> 'twin' ->> 'preset' IN ('yuna', 'harin', 'serin', 'moa', 'lulu', 'noel')
           THEN j.input_manifest -> 'twin' ->> 'preset'
         END
  FROM generation_results r
  JOIN generation_jobs j ON j.id = r.job_id AND j.user_id = r.user_id
  WHERE r.id = p_result_id AND r.user_id = p_user_id;
$$;

REVOKE ALL ON FUNCTION nuno_result_twin_preset(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION nuno_result_twin_preset(uuid, uuid) TO nuno_api;
