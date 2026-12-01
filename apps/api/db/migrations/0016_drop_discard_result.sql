-- 「나가기」 는 서버를 부르지 않는다. 저장하지 않은 결과는 30일 정리만 지운다.
-- 쓰지 않게 된 결과 버리기 함수를 지운다. 주소 POST /v1/generation-jobs/:id/discard 도 함께 지웠다.
DROP FUNCTION nuno_discard_result(uuid, uuid, timestamptz);
