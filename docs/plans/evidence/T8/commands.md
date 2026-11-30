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

## 계정 삭제 서버: 돌린 방법 (2026-12-01, 브랜치 app/t8-account-deletion, 판 13 과 14)

1. 필수 검사(판 13 커밋 뒤와 판 14 커밋 뒤에 각각 돌림):
   - `pnpm verify:fast`: 판 13 뒤 단위 시험 32파일 149건, 판 14 뒤 33파일 151건 통과.
   - `COMPOSE_PROJECT_NAME=nuno-t8h NUNO_DB_PORT=54612 NUNO_TEST_DB_PORT=54613 NUNO_TEST_RESTORE_PORT=54614 pnpm test:db`:
     판 13 뒤 test-a, test-b 모두 17파일 154건, 판 14 뒤 모두 17파일 162건 통과.
   - `COMPOSE_PROJECT_NAME=nuno-t8h NUNO_DB_PORT=54612 NUNO_E2E_API_PORT=9053 NUNO_E2E_PORT=9054 pnpm e2e`: 두 번 모두 65건 통과.
   - 코드 리뷰 반영 커밋 뒤(main b1aae33 위): verify:fast 35파일 163건, test:db test-a 와 test-b 모두 18파일 169건, e2e 69건 통과.
     e2e 첫 실행은 첫 시험 도중 e2e 용 API 와 worker 프로세스가 로그 없이 내려가 연결 거부로 깨졌고, 다시 돌려 69건이 통과했다.
2. 판정 기록용: 로컬 Postgres(54612)에 빈 DB `nuno_evidence` 를 만들고 `db/setup.sql` 과 판 1~14 를 적용했다.
   그 DB 로 `deletion.db.test.ts` 만 `--reporter=verbose` 로 돌린 뒤, D17 시나리오 SQL 을 관리 계정으로 돌리고 표를 조회했다.

```
TEST_DATABASE_API_URL=postgres://nuno_api:…@localhost:54612/nuno_evidence \
TEST_DATABASE_ADMIN_URL=postgres://postgres:…@localhost:54612/nuno_evidence \
pnpm exec vitest run -c vitest.db.config.ts --reporter=verbose apps/api/src/account/deletion.db.test.ts
```

```
Test Files  1 passed (1)
Tests  14 passed (14)
```

코드 리뷰 반영 뒤 같은 파일은 15건이다(선점 기한 시험 하나를 더함). 아래 셋째 시험과 선점 기한 줄만 새 출력으로 바꿨다.
조회 결과(권리 처리 기록 수 등)는 처음 판정 DB 의 값이다.

## D9 계정 삭제 신청과 대기 작업 풀기

```
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 신청 > D9: 대기 작업이 있는 계정이 신청하면 작업이 account_deletion 실패로 바뀌고 묶인 골드가 원래 계정으로 풀린다. 기기와 세션도 없다 54ms
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 신청 > D9: 선점만 한 작업은 다음 시도 직전에 account_deletion 으로 풀리고, 공급사를 이미 부른 시도는 끝까지 간다 24ms
```

첫 시험의 단언: 신청 응답 `{ deletionDueAt: 신청 시각 + 7일, releasedJobs: 1 }`, 작업 `failed` / `account_deletion` / 묶음 `released`,
무상 골드 16 → 20, `hold` 잔액 0, `devices` 0행, 철회되지 않은 `auth_sessions` 0행, 같은 토큰의 `/v1/me` 와 다시 신청은 401.
둘째 시험: 선점만 한 작업은 `nuno_start_attempt` 가 NULL 을 주고 `account_deletion` 으로 풀린다. 시도를 시작한 작업은 신청 뒤에도
`generating` 이고 시도 마침과 실패 처리가 그대로 된다.

## D10, D18 7일 뒤 확정, 파일 지우기 실패 뒤 다음 바퀴

```
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 확정 > D10, D18: 6일 23시간에는 남고, 7일에 파일 지우기가 한 번 실패해도 다음 바퀴에 행과 세 접두어 파일이 없어진다. 철회는 한 번, 권리 처리 기록은 한 줄이다 66ms
```

시험 차례(신청 시각을 r 로 둔다): r + 6일 23시간에는 사용자 행이 남고 확정 시작 시각과 철회 호출이 없다.
r + 7일 첫 바퀴는 철회 1회 성공(`revoked_at` 기록) 뒤 그 사용자의 파일 지우기만 한 번 실패하는 시험 저장소에서 실패하고,
다음 시도 시각이 r + 7일 + `DELETION_RETRY_MS` 로 미뤄진다. 그 1초 전에는 고르지 않는다. 그 시각의 둘째 바퀴에서
`users` 행이 없고, 로컬 결과 저장소의 `u/`, `gen30/`, `job-in/` 아래 그 사용자 파일이 각각 1, 1, 1 개에서 0, 0, 0 개다.
철회 호출은 그대로 1회, `rights_records` 에 그 신청 시각의 줄이 하나(`revoked`, 보관 기한 5년)다.
D18: 확정 뒤 그 사용자의 `auth_identities`, `auth_sessions`, `apple_credentials` 0행, 그 subject 의 신원 0행.

판정 DB 의 권리 처리 기록(시험이 확정한 12건과 아래 D17 시나리오 2번):

```
$ SELECT apple_revoke, count(*) AS records, bool_and(retain_until = completed_at + interval '5 years') AS five_years FROM rights_records GROUP BY apple_revoke ORDER BY apple_revoke;
  apple_revoke  | records | five_years 
----------------+---------+------------
 failed         |       1 | t
 not_applicable |       8 | t
 revoked        |       5 | t
(3 rows)

$ SELECT count(*) AS apple_credentials_of_missing_users FROM apple_credentials c WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = c.user_id);
 apple_credentials_of_missing_users 
------------------------------------
                                  0
(1 row)
```

선점 기한(코드 리뷰 반영, 판정 DB 를 새로 만들어 이 파일만 다시 돌린 출력):

```
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 확정 > D10: 확정 시작 함수는 고른 사용자에 선점 기한을 적어, 같은 시각에 다시 부르면 그 사용자를 고르지 않는다 9ms
```

확정 시작 함수는 고른 사용자의 다음 시도 시각을 그 시각 + `DELETION_RETRY_MS` 로 적는다. 같은 시각과 그 1초 전 시각에 다시 불러도
그 사용자를 고르지 않는다. 기한이 지난 뒤 예약 작업이 다시 골라 확정한다. worker 둘이 같은 사용자를 준비하며 Apple 철회를 두 번 부르지 않는다.

R2 접두어 지우기(1,000개 넘는 접두어)와 Apple 철회 실호출은 「iOS 와 사람 확인 대기」 다.

## D16 Apple 토큰 철회 실패와 다시 부르기

```
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 확정 > D16: Apple 토큰 철회가 실패하면 자격 행이 남고 확정을 미룬다. 다음 철회 시각 뒤 예약 작업이 철회를 다시 부른다 13ms
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 확정 > D16: 신청 10일 직전까지는 철회 실패로 미루고, 10일이 지나 실패하면 철회 없이 확정하고 기록 ID 로 운영자에게 알린다 12ms
✓ apps/api/src/account/deletion.db.test.ts > 계정 삭제 확정 > 끝나지 않은 작업, 예약 상태 예산 시도, held 묶음이 남아 있으면 기한이 지나도 확정을 시작하지 않는다 21ms
```

첫 시험: 철회 시험 짝을 늘 실패로 두면 r + 7일에 철회 1회, `apple_credentials` 행이 남고 `revoke_failures` 1,
`next_revoke_at` 과 사용자 다음 시도 시각이 +1분이다. 30초 뒤에는 다시 부르지 않고(1회), +1분에 2회째(`revoke_failures` 2,
다음 철회 +2분), 성공으로 바꾼 뒤 3회째에 확정되어 기록이 `revoked` 다.
둘째 시험: 신청 10일 1초 전의 실패는 미룬다. 10일이 지난 실패는 철회 없이 확정하고 기록이 `failed`, 운영자 알림 한 건
(`apple_revoke_failed`, ref 는 그 권리 처리 기록 ID, 알림 글에 사용자 ID 없음)이다.
셋째 시험: 세 단계로 확정 시작을 막는 조건을 하나씩 판정한다. (1) 작업이 생성 중이고 묶음이 `held` 이고 시도가 `reserved` 다.
(2) 예약 작업이 선점 기한 지난 작업을 풀어 작업은 `failed`, 묶음은 `released` 이고 `reserved` 시도만 남는다.
(3) 예산을 정산해 `reserved` 시도가 0건인 뒤, 관리자로 그 끝난 작업의 묶음 한 줄만 `held` 로 되돌린다.
세 단계 모두 기한이 지나도 확정 시작 시각을 적지 않는다. 묶음을 `released` 로 돌린 뒤에야 확정된다.
`nuno_deletion_blocked` 에서 `held` 조건만 지운 판정 DB 로 돌리면 이 시험이 실패한다(셋째 단계에서 사용자 행이 지워져 실패).

## D17 확정 뒤 원장 행 수와 금액 합계, 보존한 표의 사용자 ID 0건

```
✓ apps/api/src/account/deletion.db.test.ts > 원장 연결 끊기 > D17: 연결을 끊어도 원장의 거래 수, 줄 수, 움직인 골드 합이 그대로이고 사용자 ID 가 원장 표에서 사라진다 51ms
✓ apps/api/src/account/deletion.db.test.ts > 원장 연결 끊기 > D17: 원장 거래는 연결 끊기 함수 밖에서 고치거나 지우지 못한다 22ms
✓ apps/api/src/account/deletion.db.test.ts > 확정 뒤 보존한 표 > D17: 골드를 쓴 계정 둘을 연이어 확정해도 원장의 행 수와 움직인 골드 합이 그대로이고, 공개 스키마 모든 표에서 두 사용자 ID 가 0건이다 87ms
✓ apps/api/src/account/deletion.db.test.ts > 확정 뒤 보존한 표 > D17: users 를 가리키는 외래 키 가운데 ON DELETE 동작이 없는 것은 확정 함수가 지우거나 끊는 열뿐이다 6ms
```

시험의 단언: Apple 자격, 충전 영수증, 골드를 쓴 완성 룩, 룩북 저장과 룩북, 올린 사진, 신고(보낸 것과 받은 것), 차단(한 것과 당한 것),
결제 시도, 가짜 구매, 기기, 가짜 공급사 모드를 가진 계정 X 와 골드를 쓴 계정 Y 를 한 바퀴에 연이어 확정한다.
확정 전 X 의 ID 가 보이는 표 20개가 확정 뒤 0개이고, 원장 거래 수, 줄 수, 움직인 골드 합(줄 금액 절대값 합)이 확정 전과 같다.
같은 계정 ID 의 잔액이 그대로이고 `paid_gold` 끊긴 계정이 둘이다. 외래 키 카탈로그는 아래 「구현 중 바뀐 것」 의 15개다.

판정 DB 에서 관리 계정으로 돌린 시나리오(가입 → 시험용 골드 20 → 유상 충전 50 → 옷장 칸 추가 → 신청 → 7일 뒤 확정):

```
--- 가입, 시험용 골드 20, 유상 충전 50, 옷장 칸 추가 4골드
사용자 ID: fac33d71-aaeb-4ca7-83a7-43b56f83f241
 test_gold 
-----------
 t
 result  | granted 
---------+---------
 settled |      50
 slot_limit | error_code 
------------+------------
        120 | 
--- 확정 전 원장 전체(거래 수, 줄 수, 움직인 골드 합)
 transactions | entries | moved 
--------------+---------+-------
           74 |     148 |  2020
--- 확정 전 그 사용자의 계정별 잔액
   kind    | balance 
-----------+---------
 free_gold |      16
 hold      |       0
 paid_gold |      50
 trial     |       8
--- 확정 전 그 사용자의 거래 멱등 키
    kind     |                        idempotency_key                         
-------------+----------------------------------------------------------------
 free_grant  | test_grant:<사용자 ID>
 purchase    | purchase:2dc91317-a1f3-470d-8382-2c4c044bfb31:1
 trial_grant | trial:<사용자 ID>
 closet_slot | closet_slot:evidence-slot-84d0e8c2-296b-4379-b641-ee8c0e4bbcaf
--- 신청(2025-12-02 02:00), 확정 시작과 확정(2025-12-09 02:00)
    deletion_due_at     | released_jobs | error_code 
------------------------+---------------+------------
 2025-12-09 02:00:00+00 |             0 | 
 picked 
--------
 t
 confirmed |  apple_revoke  | error_code 
-----------+----------------+------------
 t         | not_applicable | 
--- 확정 뒤 원장 전체
 transactions | entries | moved 
--------------+---------+-------
           74 |     148 |  2020
--- 확정 뒤 같은 계정 ID 의 잔액과 연결
   kind    | balance | user_id_empty | detached 
-----------+---------+---------------+----------
 free_gold |      16 | t             | t
 hold      |       0 | t             | t
 paid_gold |      50 | t             | t
 trial     |       8 | t             | t
--- 확정 뒤 그 계정들의 거래 멱등 키(사용자 ID 가 거래 ID 로 바뀜)
    kind     |        idempotency_key         | user_id_empty 
-------------+--------------------------------+---------------
 closet_slot | closet_slot:detached:<거래 ID> | t
 free_grant  | test_grant:detached:<거래 ID>  | t
 purchase    | purchase:detached:<거래 ID>    | t
 trial_grant | trial:detached:<거래 ID>       | t
--- 확정 뒤 권리 처리 기록
       kind       |      requested_at      |      completed_at      |  apple_revoke  |      retain_until      
------------------+------------------------+------------------------+----------------+------------------------
 account_deletion | 2025-12-02 02:00:00+00 | 2025-12-09 02:00:00+00 | not_applicable | 2030-12-09 02:00:00+00
--- 확정 뒤 공개 스키마의 모든 표(schema_migrations 제외)에서 그 사용자 ID 가 들어간 행 수
      table_name      | rows 
----------------------+------
 apple_credentials    |    0
 auth_identities      |    0
 auth_sessions        |    0
 blocks               |    0
 consents             |    0
 cost_budget_defaults |    0
 cost_daily           |    0
 dev_fake_purchases   |    0
 dev_provider_modes   |    0
 devices              |    0
 feature_switches     |    0
 generation_attempts  |    0
 generation_jobs      |    0
 generation_results   |    0
 gold_accounts        |    0
 gold_entries         |    0
 gold_holds           |    0
 gold_transactions    |    0
 iap_receipts         |    0
 lookbooks            |    0
 looks                |    0
 moderation_events    |    0
 provider_configs     |    0
 purchase_attempts    |    0
 reports              |    0
 rights_records       |    0
 uploads              |    0
 users                |    0
```

판정 DB 전체(시험과 시나리오를 돈 뒤):

```
$ SELECT count(*) AS unbalanced_transactions FROM (SELECT transaction_id FROM gold_entries GROUP BY transaction_id HAVING sum(amount) <> 0) t;
 unbalanced_transactions 
-------------------------
                       0
(1 row)

$ SELECT kind, count(*) AS detached_accounts FROM gold_accounts WHERE detached_at IS NOT NULL GROUP BY kind ORDER BY kind;
   kind    | detached_accounts 
-----------+-------------------
 free_gold |                16
 hold      |                16
 paid_gold |                16
 trial     |                16
(4 rows)
```

끊긴 계정 16벌은 확정 14건(시험 12건, 시나리오 2번)과, 연결 끊기 함수를 관리자로 직접 부른 시험 사용자 2명(확정하지 않음)이다.
시나리오 첫 번째는 시나리오 SQL 이 스토어 거래 ID 에 사용자 ID 를 넣어 `iap_receipts` 1건이 잡혔다. 거래 ID 를 난수로 고쳐 다시 돌린 결과가 위다.

## D23 다시 로그인하면 삭제 취소

```
✓ apps/api/src/account/deletion.db.test.ts > 다시 로그인하면 삭제 취소 > D23: 신청 6일 뒤 다시 로그인하면 active 로 돌아가고 deletionCancelled 다. 신청 때 숨긴 결과만 다시 보이고 신고로 숨긴 결과는 그대로다 57ms
✓ apps/api/src/account/deletion.db.test.ts > 다시 로그인하면 삭제 취소 > D23: 기한 1초 전 로그인은 삭제를 취소하고, 기한이 된 뒤의 로그인은 409 account_deleted 이고 세션을 만들지 않는다 13ms
```

첫 시험: 신청 6일 뒤 로그인 응답 `deletionCancelled: true`, 사용자 `active` 와 두 시각 NULL, 신청 때 숨긴 결과는 숨김이 풀리고
작업 조회 200, 신고로 숨긴 결과는 `hidden_reason = 'report'` 그대로이고 작업 조회 404. 신청 8일 뒤 확정 단계를 돌려도
사용자는 `active`, 결과 조회 200, `gen30/` 파일 2개가 남는다.
둘째 시험: 기한 1초 전 로그인은 취소, 기한 시각과 1분 뒤 로그인은 409 `account_deleted` 이고 세션 행 수가 늘지 않는다.

## 그 밖: 확정 뒤 환불, 같은 거래 ID 대조, 기한 지난 Apple 로그인

```
✓ apps/api/src/account/deletion.db.test.ts > 확정 뒤의 결제와 로그인 > 충전, 삭제 확정, 환불 웹훅 순서면 보존 원장에 user_id 가 빈 환불 거래 한 건이 생기고, 새 계정이 같은 거래 ID 로 대조하면 0골드다 20ms
✓ apps/api/src/account/deletion.db.test.ts > 확정 뒤의 결제와 로그인 > 기한이 지난 계정의 Apple 로그인은 409 이고 방금 받은 토큰을 한 번 철회한다. 철회가 실패하면 운영자에게만 알린다 16ms
```

첫 시험: 충전 50(대조 주소) → 「계정 삭제」 미리보기 `{ paidBalance: 50 }` → 신청 → 웹훅이 빠진 둘째 구매는 확정 직전 최종 대조가
넣는다 → 확정 → 두 영수증 모두 `user_id` 가 비고 각 50골드 → 환불 웹훅 200 → 그 영수증의 `refund` 거래 한 건(`user_id` 빔,
줄 2개, 줄 합 0), 영수증 `refunded` → 새 계정이 같은 거래 ID 로 대조하면 `granted: 0, ownedByOther: true`, 유상 잔액 0.
둘째 시험: 기한이 지난 계정의 Apple 로그인은 409 `account_deleted`, 방금 받은 토큰 철회 1회, 저장한 자격은 처음 토큰 그대로.
철회가 실패하면 409 와 운영자 알림 한 건(`apple_revoke_failed`, 알림 글에 사용자 ID 없음).

```
$ SELECT t.kind, t.user_id IS NULL AS user_id_empty, r.status FROM gold_transactions t JOIN iap_receipts r ON r.id = t.receipt_id WHERE r.store_transaction_id LIKE 'deletion-refund-%' ORDER BY t.created_at;
   kind   | user_id_empty |  status  
----------+---------------+----------
 purchase | t             | refunded
 refund   | t             | refunded
(2 rows)
```

운영 SQL `apps/api/ops/sql/receipt-by-transaction.sql` 을 같은 거래 ID 로 돌린 결과(거래 ID 는 가림):

```
-[ RECORD 1 ]--------+-----------------------------------------------------
receipt_id           | 92bad664-b92e-41c8-9b9e-4e40003e061d
store                | app_store
environment          | production
store_transaction_id | <거래 ID>
product_id           | gold_50
gold_amount          | 50
status               | refunded
version              | 2
purchased_at         | 2025-10-01 01:00:00+00
updated_at           | 2025-10-08 01:02:00+00
user_id              | 
account_id           | 21d81475-a547-4b38-8c4c-70e1dd32c79b
account_kind         | paid_gold
account_detached_at  | 2025-10-08 01:01:00+00
account_balance      | 50
receipt_gold_now     | 0

```

## 사용 이벤트: 돌린 방법 (2026-12-01, 브랜치 app/t8-events, 판 15, 기기 판 11)

1. 필수 검사:
   - `pnpm verify:fast`: 단위 시험 36파일 168건 통과.
   - `COMPOSE_PROJECT_NAME=nuno-t8j NUNO_DB_PORT=54642 NUNO_TEST_DB_PORT=54643 NUNO_TEST_RESTORE_PORT=54644 pnpm test:db`:
     test-a, test-b 모두 19파일 177건 통과.
   - `COMPOSE_PROJECT_NAME=nuno-t8j NUNO_DB_PORT=54642 NUNO_E2E_API_PORT=9083 NUNO_E2E_PORT=9084 pnpm e2e`: 70건 통과.
     첫 실행은 새 시험 `usage-events.spec.ts` 만 깨졌다. 시험 브라우저가 복사해 쓰는 온보딩 준비 단계의 기기 줄은 ID 가 같아,
     앞선 시험이 다른 계정으로 먼저 올린 줄이 그 계정 행으로 남았다. 시험이 서버 행을 사용자 대신 올린 ID 로 세게 고친 뒤 70건이 통과했다.
2. 판정 기록용: 로컬 Postgres(54642)에 빈 DB `nuno_evidence` 를 만들고 `db/setup.sql` 과 판 1~15 를 적용했다.
   그 DB 로 `events.db.test.ts` 전체와 `deletion.db.test.ts` 의 외래 키 목록 시험만 `--reporter=verbose` 로 돌린 뒤 표를 조회했다.

```
TEST_DATABASE_API_URL=postgres://nuno_api:…@localhost:54642/nuno_evidence \
TEST_DATABASE_ADMIN_URL=postgres://postgres:…@localhost:54642/nuno_evidence \
pnpm exec vitest run -c vitest.db.config.ts --reporter=verbose \
  apps/api/src/usage/events.db.test.ts apps/api/src/account/deletion.db.test.ts -t "사용 이벤트|외래 키"
```

```
✓ apps/api/src/account/deletion.db.test.ts > 확정 뒤 보존한 표 > D17: users 를 가리키는 외래 키 가운데 ON DELETE 동작이 없는 것은 확정 함수가 지우거나 끊는 열뿐이다 9ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > S7-12: 세션 없이 보낸 이벤트는 401 이고 표에 남지 않는다 31ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > S7-12: 가입한 뒤 기기에 쌓인 이벤트를 올리면 한 번만 들어가고, 같은 묶음을 다시 올려도 행이 늘지 않는다 25ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > 기기 시계가 앞서 간 이벤트는 받은 시각으로 적는다 4ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > 정한 이름과 속성 칸 밖의 값(옷 이름 같은 자유 글자, 모르는 이름, 모르는 칸)은 400 이고 묶음 전체를 넣지 않는다 9ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > 한 요청은 100건까지다. 101건과 빈 묶음은 400, 앱 전체 본문 상한(64KB)을 넘으면 413 이다 9ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > 한 사용자가 24시간에 새로 넣는 이벤트는 1000건까지다. 넘기는 묶음은 429 이고, 이미 받은 ID 는 세지 않으며, 24시간 뒤에는 다시 받는다 50ms
✓ apps/api/src/usage/events.db.test.ts > 사용 이벤트 받기 > nuno_api 는 events 를 읽거나 고치거나 지우거나 직접 넣지 못한다 19ms
✓ apps/api/src/usage/events.db.test.ts > 계정 삭제 확정과 사용 이벤트 > 확정이 users 행을 지우면 그 사용자의 events 도 외래 키 동작으로 함께 지워지고, 다른 사용자의 이벤트는 남는다 32ms
Test Files  2 passed (2)
Tests  9 passed | 14 skipped (23)
```

## S7-12 가입 전 이벤트와 가입 뒤 한 번 올리기, 계정 삭제 확정의 events 지우기

DB 시험의 단언: 세션 없는 `POST /v1/events` 는 401 이고 그 ID 의 행이 없다. 가입 뒤 쌓인 세 건을 올리면 `{ accepted: 3 }`,
같은 묶음을 다시 올리면 `{ accepted: 0 }` 이고 행은 3개 그대로다. 계정 삭제는 기한 1초 전 확정 단계에서 0명, 이벤트 2행이 남고,
기한(신청 7일 뒤)에 1명을 확정하면 `users` 행과 그 사용자의 `events` 가 0행이다. 다른 사용자의 이벤트 1행은 남는다.

판정 DB 조회(시험을 돌린 뒤):

```
       conname       |                     pg_get_constraintdef
---------------------+--------------------------------------------------------------
 events_user_id_fkey | FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE

-- nuno_api 의 events 표 권한
 grantee | privilege_type
---------+----------------
(0 rows)

 api_can_record          -- has_function_privilege('nuno_api', 'nuno_record_events(...)', 'EXECUTE')
----------------
 t

-- 확정이 남긴 권리 처리 기록(2019년 시험)
       kind       |      requested_at      |      completed_at      |  apple_revoke
------------------+------------------------+------------------------+----------------
 account_deletion | 2019-04-01 01:00:00+00 | 2019-04-08 01:00:00+00 | not_applicable
```

e2e `usage-events.spec.ts`(Expo 웹 390x844): 가입 전 코디 저장과 새로고침 뒤 기기 `device_events` 행이 쌓여도 `/v1/events` 요청 0번.
「이대로 입히기」 의 가입 시트에서 「시험 계정으로 계속하기」 를 누르면 요청 1번에 기기 행 수만큼 올라가고(앱 열기 1건 포함),
올린 ID 마다 서버 `events` 에 한 행이 있다. 다시 열어도 요청이 늘지 않는다. 가입 뒤 코디를 한 번 더 저장하면 둘째 요청에 `outfit_saved` 한 건만 간다.

```
가입 전 기기 이벤트 4건, 올린 요청 2번: [["app_opened","birth_date_entered","outfit_saved","first_outfit_saved"],["outfit_saved"]]
✓  70 [chromium] › e2e/usage-events.spec.ts:64:1 › S7-12: 가입 전에는 이벤트 요청이 서버로 가지 않고, 가입하면 기기에 쌓인 이벤트가 한 번만 올라간다 (5.1s)
```

## 사용 이벤트 코드 리뷰 반영 (2026-12-01, main 408f9d7 위)

- `pnpm verify:fast`: 단위 시험 36파일 169건 통과(「이대로 입히기」 요청을 생성 요청 ID 마다 한 번 적는 시험을 더함).
- `pnpm test:db`(같은 포트): test-a, test-b 모두 19파일 177건 통과.
- `pnpm e2e`(같은 포트): 71건 통과. 새 시험 「백그라운드에서 돌아온 앱은 날짜가 바뀌었으면 그날의 앱 열기를 한 번 적고 올린다」 를 더했다.
- `AppState` 의 `active` 에서 앱 열기를 부르는 줄을 빼고 그 시험만 돌리면 아래처럼 실패한다.

```
✘  2 [chromium] › e2e/usage-events.spec.ts:153:1 › 백그라운드에서 돌아온 앱은 날짜가 바뀌었으면 그날의 앱 열기를 한 번 적고 올린다 (6.2s)
  > 178 |   await expect.poll(() => openedOn(kstDate(tomorrow)).length).toBe(1);
```
