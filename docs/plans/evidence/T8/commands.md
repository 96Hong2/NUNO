# T8 명령과 DB 판정 기록

[명령], [DB] DoD 의 판정 근거다. 시험은 실제 Postgres 18 에 붙는 DB 시험(`*.db.test.ts`)이고, 시각은 시험이 넘긴 `now` 다.

## 돌린 방법 (2026-12-01, 브랜치 app/t8-reports, 판 12)

1. 필수 검사: `COMPOSE_PROJECT_NAME=nuno-t8d NUNO_DB_PORT=54582 NUNO_TEST_DB_PORT=54583 NUNO_TEST_RESTORE_PORT=54584 pnpm test:db`
   - test-a(판을 옮긴 DB): 16파일 148건 통과. test-b(덤프 복원본): 16파일 148건 통과.
2. 판정 기록용: 같은 컨테이너에 빈 DB `nuno_evidence` 를 만들고 `db/setup.sql` 과 판 1~12 를 적용했다.
   그 DB 로 아래 네 파일만 `--reporter=verbose` 로 돌린 뒤, 관리 계정으로 표를 조회했다.

```
TEST_DATABASE_API_URL=postgres://nuno_api:…@localhost:54582/nuno_evidence \
TEST_DATABASE_ADMIN_URL=postgres://postgres:…@localhost:54582/nuno_evidence \
pnpm exec vitest run -c vitest.db.config.ts --reporter=verbose \
  apps/api/src/safety/reports.db.test.ts apps/api/src/purchase/purchase.db.test.ts \
  apps/api/src/purchase/webhook.db.test.ts apps/api/src/gold/closet-slots.db.test.ts
```

```
Test Files  4 passed (4)
Tests  53 passed (53)
```

## D5 신고 다섯 번에 reports 1행

시험 출력:

```
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > D5: 다른 계정의 결과에 서로 다른 신고 다섯 건을 동시에 보내면 201 하나와 409 already_reported 넷, reports 1행이다 74ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > D5: 같은 child_safety 신고 다섯 건도 1행이고, 결과를 숨기고 운영자 알림은 한 번 간다 38ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > D5: 같은 other 신고 다섯 건도 1행이고 결과는 그대로 보인다. 신고된 사람의 응답에 신고한 사람 ID 가 없다 31ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > 「앱 밖에서 봤어요」 는 본 곳의 주소를 함께 받고, 다른 사유의 주소와 틀린 본문은 400, 없는 결과는 404, 로그인하지 않으면 401 이다 18ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > 바로 숨긴 결과는 작업 조회, 룩북, 룩 목록에서 빠지고 저장과 복사가 404 다 22ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 받기 > nuno_api 는 신고와 운영 기록 표를 직접 읽거나 쓰지 못한다 3ms
```

같은 신고자와 같은 결과로 2행 이상인 신고는 없다:

```
$ SELECT r.reporter_id IS NOT NULL AS has_reporter, count(*) AS rows_per_reporter_and_result FROM reports r GROUP BY r.reporter_id, r.target_result_id HAVING count(*) > 1;
 has_reporter | rows_per_reporter_and_result 
--------------+------------------------------
(0 rows)
```

D5 시험 묶음(2028년 3월)의 사유별 행 수와 결과 숨김 상태. 바로 숨기는 사유(`child_safety`, `sexual`)의 결과만 `hidden_reason = report` 다.
`other` 한 줄이 숨김 상태인 것은 이미 숨긴 결과에 다른 사람이 보낸 신고다.

```
$ SELECT reason, count(*) AS reports FROM reports WHERE created_at < '2028-04-01' GROUP BY reason ORDER BY reason;
    reason    | reports 
--------------+---------
 child_safety |       1
 other        |       3
 seen_outside |       1
 sexual       |       1
(4 rows)

$ SELECT r.reason, g.hidden_reason FROM reports r JOIN generation_results g ON g.id = r.target_result_id WHERE r.created_at < '2028-04-01' ORDER BY r.created_at, r.reason;
    reason    | hidden_reason 
--------------+---------------
 other        | 
 child_safety | report
 other        | report
 other        | 
 seen_outside | 
 sexual       | report
(6 rows)
```

## D7 신고 밀림 24시간과 「공유 링크 만들기」

시험 출력:

```
✓ apps/api/src/safety/reports.db.test.ts > 신고 밀림 > D7: 접수 24시간 뒤 운영자 알림이 한 번 가고 「공유 링크 만들기」 가 꺼진다. 23시간 59분에는 그대로다 21ms
✓ apps/api/src/safety/reports.db.test.ts > 신고 밀림 > 처리한 신고는 24시간이 지나도 알리지 않는다 14ms
✓ apps/api/src/safety/reports.db.test.ts > 운영 명령 > D7: nuno_api 로 nuno_ops_set_switch 를 부르면 42501 이다 0ms
✓ apps/api/src/safety/reports.db.test.ts > 운영 명령 > 운영 명령으로 스위치를 바꾸면 운영 기록에 관리 계정 이름과 까닭이 남는다 696ms
```

D7 신고는 6월 1일 01:00 에 접수했고 24시간 뒤 알린 시각이 적혔다. 7월 신고는 처리 시각이 있어 알리지 않았다.

```
$ SELECT r.created_at, r.escalated_at, r.handled_at, r.reason FROM reports r WHERE r.created_at >= '2028-06-01' ORDER BY r.created_at;
       created_at       |      escalated_at      |       handled_at       |    reason     
------------------------+------------------------+------------------------+---------------
 2028-06-01 01:00:00+00 | 2028-06-02 01:00:00+00 |                        | impersonation
 2028-07-01 01:00:00+00 |                        | 2028-07-01 01:01:00+00 | other
(2 rows)
```

운영 기록. 6월 1일 01:00 줄은 D7 시험이 시작할 때 앞 시험(3월)의 미처리 신고를 먼저 알려 둔 기록이다. 시험은 그 뒤 스위치를 다시 켜고 시작한다.
6월 2일 01:00 줄이 D7 신고로 끈 기록이다. `view_share_link` 두 줄은 운영 명령 시험이 남긴 것이고 바꾼 사람이 관리 계정 `postgres` 다.

```
$ SELECT kind, switch_key, enabled, reason, actor, report_id IS NOT NULL AS has_report, created_at FROM moderation_events ORDER BY created_at;
      kind      |    switch_key     | enabled |                       reason                        |          actor           | has_report |          created_at           
----------------+-------------------+---------+-----------------------------------------------------+--------------------------+------------+-------------------------------
 switch_changed | view_share_link   | t       | 운영 명령 시험 c1790869-77f9-406c-aefd-d50ae158371a | postgres                 | f          | 2026-11-30 15:30:00.303761+00
 switch_changed | view_share_link   | f       | 운영 명령 시험 c1790869-77f9-406c-aefd-d50ae158371a | postgres                 | f          | 2026-11-30 15:30:00.452872+00
 switch_changed | create_share_link | f       | 신고 처리 지연                                      | worker:report_escalation | t          | 2028-06-01 01:00:00+00
 switch_changed | create_share_link | f       | 신고 처리 지연                                      | worker:report_escalation | t          | 2028-06-02 01:00:00+00
(4 rows)
```

시험이 끝난 뒤 스위치 값. `create_share_link` 는 꺼져 있고 바꾼 사람이 `worker:report_escalation` 이다.

```
$ SELECT key, enabled, updated_by, reason FROM feature_switches ORDER BY key;
        key        | enabled |        updated_by        |                       reason                        
-------------------+---------+--------------------------+-----------------------------------------------------
 charge_gold       | f       | migration                | 샌드박스 결제 확인 전
 create_share_link | f       | worker:report_escalation | 신고 처리 지연
 generate_look     | f       | migration                | 원가와 품질 시험 전
 view_share_link   | f       | postgres                 | 운영 명령 시험 c1790869-77f9-406c-aefd-d50ae158371a
(4 rows)
```

## D4 같은 웹훅 두 번에 골드 한 번, D15 웹훅 인증 401

```
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D4, D19: 같은 환불이 두 번 와도 한 번만 빼고, 기존 원장 행은 그대로이며 거래마다 줄 합이 0 이다 10ms
✓ apps/api/src/purchase/webhook.db.test.ts > 웹훅 인증 > D15: 인증 값이 없거나 틀린 요청은 401 이고 영수증과 원장 행이 늘지 않는다 34ms
✓ apps/api/src/purchase/webhook.db.test.ts > 웹훅 인증 > 인증 값을 설정하지 않은 서버는 503 webhook_not_configured 다 1ms
✓ apps/api/src/purchase/webhook.db.test.ts > 웹훅 이벤트 > D4: 같은 구매 웹훅이 두 번 와도 골드는 한 번, 환불 웹훅이 두 번 와도 한 번만 뺀다 11ms
```

## D19 원장 행 보존과 거래마다 줄 합 0, D20 남의 거래 ID 와 이벤트 순서, D22 샌드박스

```
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D22: 샌드박스 50골드는 무상 골드로만 들어가고 유상 잔액, revenue, purchase_clearing 은 그대로다 17ms
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D20: 다른 계정의 거래 ID 로 대조하면, B 의 목록에 없을 때 pending, 있을 때 owned_by_other 이고 골드가 들어가지 않는다 9ms
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D20: 환불이 구매보다 먼저 와도, 구매 뒤 환불이 와도 최종 유상 잔액이 같다 9ms
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D4, D19: 같은 환불이 두 번 와도 한 번만 빼고, 기존 원장 행은 그대로이며 거래마다 줄 합이 0 이다 10ms
✓ apps/api/src/purchase/purchase.db.test.ts > 구매 대조 > D20: 「환불, 구매, 환불 취소」 순서면 최종 유상 잔액이 상품 골드 수다 5ms
✓ apps/api/src/purchase/purchase.db.test.ts > 원장 줄 검사 > 원장 줄이 없거나 하나뿐인 거래는 커밋되지 않는다 7ms
✓ apps/api/src/purchase/purchase.db.test.ts > 원장 줄 검사 > 줄이 둘이어도 합이 0 이 아니면 줄 합 검사가 막는다 4ms
```

네 파일을 돌린 뒤 줄 합이 0 이 아닌 거래 수, 거래 종류별 수, 영수증 상태:

```
$ SELECT count(*) AS unbalanced_transactions FROM (SELECT transaction_id FROM gold_entries GROUP BY transaction_id HAVING sum(amount) <> 0) t;
 unbalanced_transactions 
-------------------------
                       0
(1 row)

$ SELECT kind, count(*) AS transactions FROM gold_transactions GROUP BY kind ORDER BY kind;
      kind       | transactions 
-----------------+--------------
 adjustment      |            2
 capture         |            7
 closet_slot     |            5
 free_grant      |            9
 hold            |            7
 purchase        |           16
 refund          |            8
 refund_reversal |            3
 sandbox_grant   |           24
 trial_grant     |           62
(10 rows)

$ SELECT status, environment, count(*) AS receipts FROM iap_receipts GROUP BY status, environment ORDER BY status, environment;
     status      | environment | receipts 
-----------------+-------------+----------
 granted         | production  |        8
 granted         | sandbox     |       24
 ignored         | production  |        2
 refund_reversed | production  |        3
 refund_reversed | sandbox     |        1
 refunded        | production  |        7
(6 rows)
```

## D21 하루 구매 대조

```
✓ apps/api/src/purchase/webhook.db.test.ts > 결제 시도와 하루 대조 > 「골드 충전」 스위치가 꺼지면 결제 시도는 503 switch_off, 켜지면 201 이다 6ms
✓ apps/api/src/purchase/webhook.db.test.ts > 결제 시도와 하루 대조 > 한 사용자의 결제 시도는 24시간에 20건까지이고, 넘으면 429 attempt_limit 이다 19ms
✓ apps/api/src/purchase/webhook.db.test.ts > 결제 시도와 하루 대조 > D21: 웹훅이 빠진 결제를 하루 대조가 한 번만 넣고, 24시간 안에는 다시 대조하지 않는다 11ms
✓ apps/api/src/purchase/webhook.db.test.ts > 결제 시도와 하루 대조 > 구매 목록 조회가 실패하면 그 바퀴를 멈추고, 그 사용자를 다음 바퀴에 다시 대조한다 14ms
✓ apps/api/src/purchase/webhook.db.test.ts > 결제 시도와 하루 대조 > 8일 지난 결제 시도는 하루 대조가 고르지 않는다 3ms
```

## D32 옷장 칸 추가 거래

```
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 가입한 계정의 옷장 칸은 100칸이고, 로그인하지 않으면 401 이다 39ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > D32: 「4골드 사용」 한 번이면 closet_slot 거래 1건이 생기고 그 거래의 원장 줄 합은 0이다 23ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 같은 요청 ID 를 다시 보내면 골드를 다시 쓰지 않고, 다른 계정이 같은 요청 ID 를 보내면 409 다 11ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 다른 두 계정이 같은 요청 ID 를 동시에 보내면 먼저 커밋한 쪽만 거래가 되고 늦은 쪽은 409 request_mismatch 다 315ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > D32: 잔액 4골드에서 서로 다른 요청 두 건을 동시에 보내면 하나만 성공한다 17ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 무료 장만 있으면 402 insufficient_gold 이고, 무료 장과 상한은 그대로다 7ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 무상 골드를 먼저 쓰고 모자란 몫은 유상 골드에서 뺀다. 무상 몫은 promo_used, 유상 몫은 revenue 로 간다 12ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 환불로 유상 잔액이 음수면 무상 골드가 넉넉해도 402 다 6ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > 정지된 계정은 account_inactive 로 막히고, 꼴이 틀린 요청 ID 는 400 이다 9ms
✓ apps/api/src/gold/closet-slots.db.test.ts > 옷장 칸 상한과 옷장 칸 추가 > nuno_api 는 함수 밖에서 원장에 closet_slot 거래를 넣지 못하고, 줄 없는 거래는 커밋 때 23514 로 막힌다 15ms
```
