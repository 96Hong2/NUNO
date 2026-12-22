-- 판 41: 작업 조회가 그 작업의 입은 옷과 트윈을 함께 준다. 기기의 요청 기록이 없어도 결과 화면이 입은 옷을 보인다.
-- API 는 세션 사용자의 작업 행만 읽는다. 올린 그림 ID 와 해시는 응답에 넣지 않는다.
GRANT SELECT (input_manifest) ON generation_jobs TO nuno_api;
