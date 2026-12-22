# apps/api

Hono 로 만든 API 서버다. 워크스페이스 필터 이름은 `api` 다. 앱은 이 서버만 부르고 DB 에 직접 닿지 않는다.

## 명령

| 명령 | 하는 일 |
| --- | --- |
| `pnpm test:db` (루트) | 로컬 Postgres 를 띄워 test-a 에 역할 설정, 판 옮기기, 시험 장치 권한(dev-grants)을 적용하고 DB 시험, 덤프 복원 시험을 돈다. 끝으로 dev-grants 없이 판만 적용한 출시 DB 꼴에서 시험 장치가 권한 오류(42501)인지 본다. R2 어댑터 시험용 Garage(`test-s3`)도 띄운다. worktree 둘에서 함께 돌리면 `COMPOSE_PROJECT_NAME`, DB 포트 셋, `NUNO_TEST_S3_PORT` 를 서로 다르게 준다 |
| `pnpm db:local` (루트) | 로컬 개발 DB(127.0.0.1:54329, nuno)를 띄우고 역할, 판, 시험 장치 권한을 적용한다 |
| `pnpm --filter api migrate` | `DATABASE_ADMIN_URL`(관리자) 로 판을 옮긴다. API 는 켜질 때 판을 옮기지 않는다. 개발 DB 와 시험 DB 는 이어서 `pnpm --filter api dev-grants` 를 돌린다 |
| `pnpm --filter api dev-grants` | 개발 DB 와 시험 DB 에만 시험 장치 권한(`db/dev-grants.sql`)을 준다. 출시용 DB 에는 돌리지 않는다 |
| `pnpm --filter api ops switch <키> on\|off --reason <까닭>` | `DATABASE_ADMIN_URL` 로 붙어 `nuno_ops` 로 기능 스위치를 바꾼다. 기록은 `moderation_events` |
| `pnpm --filter api ops challenge add\|remove\|restore …` | 이번 주 챌린지를 넣고(주 월요일, 제목) 내리고 되살린다. 목록은 `ops/sql/challenges.sql` |
| `pnpm --filter api trial run <요청 목록.json> <호출 장부.csv> <채점 폴더> --provider fake` | 반증 실험 호출. 모델별 상한(`MODEL_CALL_CAPS`)에 닿으면 멈추고 종료 코드 2. `check`, `report` 는 plan_T6 참고 |
| `pnpm --filter api start` | `DATABASE_URL`(nuno_api) 로 서버를 띄운다. 포트는 `PORT`, 없으면 8787 |
| `pnpm --filter api seed-preset-twins` | 프리셋 트윈 여섯의 기본 사진(앱 `assets/twins/<프리셋>/base.jpg`)을 저장소 `preset/<프리셋>/1.jpg` 에 넣는다. 판 번호 1 작업의 입력이라 서버마다 한 번 돌린다. 트윈 기본 사진을 바꾸면 서버마다 다시 돌려 같은 키를 덮어쓴다. 판 0022 의 CHECK 가 프리셋 행을 판 1 로 묶어 판 번호는 올리지 않는다 |
| `node src/composition/provider-smoke.ts [--model=<모델>] <공급사> <결과> <트윈> <옷>...` | 키가 있는 공급사를 한 번 불러 결과 그림과 기록(.json)을 남긴다. 모델이 없으면 기본 모델이다. 돈이 든다 |
| `pnpm --filter api worker` | 작업 worker 를 띄운다. API 와 같은 `DATABASE_URL`, 결과 폴더, 서명 키를 쓴다 |
| `pnpm api:dev` (루트) | 로컬 DB `nuno_dev` 에 판을 옮기고 개발 전용 주소를 켠 API 와 worker 를 8787 에 띄운다. e2e 는 같은 스크립트가 `nuno_e2e` 로 띄운다 |
| `pnpm api:dev --s3` (루트) | 위와 같고, 결과 사진을 개발용 Garage(`s3` 프로필, 39000) 버킷에 둔다. 버킷과 키는 `scripts/garage.mjs` |
| `node scripts/e2e-api.mjs [--dev] --only=api` 또는 `--only=worker` | API 나 worker 하나만 띄운다. 터미널 둘에서 하나씩 띄우면 한쪽만 내렸다 띄울 수 있다. DB 를 지우지 않는다 |
| `pnpm api:rds` (루트) | 개발 서버 DB(RDS Postgres 18, DB `nuno`)를 쓴다. 판 옮기기와 시험 장치 권한은 관리 계정 `nuno`, API 는 `nuno_api`. 접속 주소는 `NUNO_RDS_ENV`(기본 `~/.config/nuno/rds.env`)에서 읽는다. RDS 는 SSL 이 강제라 주소에 `sslmode` 를 붙인다 |

## 규칙

- import 는 `.ts` 확장자를 붙인다. Node 가 TypeScript 를 그대로 돌리며 확장자 없는 경로를 풀지 못한다.
- `pg` 같은 서버 SDK 는 `src/adapters/` 에서만 import 한다. 경계 검사(`FEATURE_SDKS`)가 막는다.
- 서버 DB 판은 `db/migrations/<네 자리 번호>_<이름>.sql` 이다. main 에 머지된 판 파일은 고치지 않고 새 판을 더한다.
- 역할은 `db/setup.sql` 의 셋(`nuno_owner`, `nuno_api`, `nuno_ops`)이다. 비밀번호는 이 파일에 넣지 않는다.
  `nuno_ops` 는 로그인하지 않고, 운영 명령이 관리 계정으로 붙은 뒤 SET ROLE 로 쓴다. `nuno_api` 에는 판에서 GRANT 로 필요한 만큼만 준다. 골드와 작업 상태는 DB 함수로만 바꾼다(T7).
- Postgres 확장과 호스팅 업체 전용 기능을 쓰지 않는다. `pg_dump` 로 옮길 수 있어야 한다.
- 실제 DB 시험은 `src/**/*.db.test.ts` 다. `pnpm test` 는 이 파일을 돌리지 않는다. 목으로 DB 를 대신하지 않는다.
- 공급사 시한(150초) 같은 시간은 vitest 가짜 타이머로 넘긴다. 이것은 목 금지(시험 규칙)에 걸리지 않는다.
- 의존성은 `pnpm --filter api add --save-exact <이름>@<판>` 으로, 나온 지 두 주 넘은 판을 들인다.
- DB 주소, 비밀번호, 공급사 키는 환경 변수로만 받는다. 로컬 값(docker-compose.yml, scripts/test-db.mjs) 말고는 저장소에 두지 않는다.
- 서버 업무 코드는 `src/<컨텍스트>/` 에 둔다(`account`, `gold` 등, ADR 0002). 바깥 네트워크와 `pg` 는 `src/adapters/` 에서만 부른다.

## 골드와 작업

- 골드 원장, 작업 상태, 결과 파일 상태는 판 0003 의 DB 함수로만 바뀐다. 함수는 맨 먼저 그 사용자의 `users` 행을 잠근다.
- 충전 영수증(`iap_receipts`)의 마지막 상태가 원장을 정한다. `nuno_iap_settle` 이 차이만 거래로 적는다. 환불은 영수증 주인 계정에 적는다.
- 원장 표(`gold_entries`, `gold_transactions`)는 고치기와 지우기를 트리거가 막는다. 바로잡을 때는 새 거래를 더한다.
- 옷장 칸 상한은 판 11 `nuno_closet_slot_limit` 가 그 사용자의 `closet_slot` 거래 수로 센다. 기기에 두지 않는다.
  「옷장 칸 추가」 는 `nuno_buy_closet_slots` 가 묶기 없이 거래 하나로 확정한다(무상 골드 먼저, 무료 장은 쓰지 않음).
- worker 가 부르는 함수는 상태, 선점 토큰, 선점 기한이 맞아야 쓴다. 기한은 `LEASE_SECONDS` 다.
- 잠금 순서는 사용자 → 작업 → 시도 → 예산 행(날짜, 종류, 공급사 순)이다. 예산 행은 `nuno_budget_lock` 만 잠근다.
- 하루 예산은 판 0005 의 `cost_daily` 다. 지금은 하루 전체(`total`) 행만 예약하고 정산한다.
  - `nuno_start_attempt` 가 시도 줄을 만들기 전에 설정 줄의 `price_usd` 를 예약한다. 모자라면 `budget_exhausted` 다.
  - 시도가 끝나면 `nuno_finish_attempt` 가, worker 가 죽었으면 예약 작업이 `nuno_settle_next_budget` 를 시도마다 한 번씩 불러 정산한다.
  - 한 트랜잭션에서 예산 행을 쥔 채 다른 사용자 행을 잠그지 않는다. worker 와 교착이 생긴다.
  - 청구 여부나 청구액을 모르면 예약액을 그대로 둔다(`kept_reserved`). 다시 정산하지 않는다.
- 그날 행이 없으면 `cost_budget_defaults` 의 상한을 복사한다. 기본값이 없으면 상한 0원이라 공급사를 부르지 않는다.
  로컬 시험 DB 와 개발 DB 는 스크립트가 넣는다. 개발 서버와 운영 DB 는 운영자가 관리자로 넣는다.
- 작업은 접수 때 공급사 설정 줄 ID 와 판을 적는다. `nuno_start_attempt` 가 부르기 전마다 지금 줄과 비교한다.
  다르면 시도 줄 없이 `provider_changed` 나 `consent_outdated` 로 실패와 풀기다.
- 접수 상태로 `QUEUE_WAIT_SECONDS` 를 넘긴 작업은 공급사 호출 없이 `queue_timeout` 으로 끝난다. 자리는 둘이다.
  - 선점: worker 는 판 0006 의 네 인자 `nuno_claim_job` 만 부른다. 세 인자 판(판 0003)은 상한을 보지 않는다.
  - 예약 작업: `nuno_expire_next_queued_job` 을 한 번에 한 건씩, 행이 없을 때까지 되풀이한다.
- 저장하지 않은 결과(gen30)는 `delete_due_at` 이 지나면 조회가 주소를 주지 않고 저장이 404 다(정리 전에도).
  예약 작업 `expireResults` 가 파일을 먼저 지우고 `nuno_expire_result` 로 deleted 를 적는다. 저장한 결과는 고르지 않는다.
- 여러 사용자를 도는 정리는 한 건마다 트랜잭션 하나로 부른다. 한 트랜잭션이 여러 사용자 행을 잠그지 않는다.
- 결과 사진은 포트 `ResultStore` 다. 구현은 로컬 폴더(`/v1/files` 서명 주소)와 R2 비공개 버킷(버킷 서명 주소) 둘이다.
  고르는 곳은 `composition/result-store.ts` 의 `openResultStore` 하나다. 키 꼴과 기한(`RESULT_URL_TTL_SECONDS`)은 `signed-url.ts` 를 함께 쓴다.
  R2 어댑터 시험은 `pnpm test:db` 가 띄우는 S3 호환 서버 Garage(`test-s3`)에 붙는다. 실제 R2 와 다른 점은 plan_T13 위험 절이다.
  gen30 결과의 주소 기한은 보관 기한(`delete_due_at`)을 넘지 않는다(`signedUrl` 의 `notAfter`).
- 옷 사진은 판 0007 `uploads` 다. 앱은 `POST /v1/uploads` 로 발급받고 `PUT /v1/uploads/:id` 로 올린다.
  - PUT 은 그 사용자의 줄인지 본 뒤 본문을 받는다. 크기 `UPLOAD_MAX_BYTES`, 형식 PNG, JPEG 를 검사하고 `job-in/` 에 둔다.
  - 확정한 줄에 다시 올리면 파일을 다시 쓰지 않는다. 해시가 같으면 200, 다르면 409 다.
  - 한 작업의 올린 옷 사진은 `MAX_UPLOADS_PER_JOB` 까지다. 접수는 대기 상한 뒤 시각으로 확정 뒤 23시간 기한을 본다.
  - 앱 전체 본문 상한(`MAX_BODY_BYTES`)은 이 PUT 과 트윈 사진 PUT 두 주소만 빼고 건다. 큰 본문을 받는 주소를 더할 때는 같은 자리에서 뺀다.
  - 접수와 worker 는 `nuno_job_uploads` 가 준 그 사용자의 줄만 쓴다. worker 는 해시가 확정 때와 다르면 `input_invalid` 다.
  - `job-in/` 파일은 `/v1/files` 서명 주소로 내보내지 않는다(`signed-url.ts` 의 결과 키 꼴).
- 트윈 기준 사진은 판 0022 `twin_reference_sets` 다. 판 번호 1 은 프리셋 기본 행(`preset/<프리셋>/1.jpg`)이다.
  - 앱은 `GET /v1/twin-references/:preset/latest` 로 마지막 판의 꾸민 값 해시를 보고, 다르면 `PUT …?paramsHash=` 로 올린다.
  - PUT 은 계정 상태, 하루 상한 `TWIN_REFERENCES_PER_DAY`, 같은 꾸민 값을 본문을 읽기 전에 본다. 이미지 검사는 그 뒤 한 번이다.
  - 사진 키는 `u/<사용자>/twin/<프리셋>/<해시>` 라 계정 삭제의 `u/` 접두어 삭제가 지운다. 서명 주소로 내보내지 않는다.
  - API 의 이미지 검사는 `createApp` 의 `imageCheck` 다. 없으면 트윈 사진 주소를 달지 않는다. 출시 설정은 가짜 검사를 막는다.
  - 접수는 입력 목록 `twin {preset, version}` 을 `nuno_twin_reference` 로 확인한다. 쓸 수 없는 판이면 골드를 묶기 전에 422 `invalid_twin`.
    번호 칸이 없으면 판 1 이다. 읽기 규칙은 `twin-reference.ts` 의 `manifestTwin` 하나를 접수와 worker 가 함께 쓴다.
  - worker 는 그 판 사진을 읽어 공급사에 넘긴다. 행이나 파일이 없거나 사용자 판의 해시가 다르면 공급사를 부르지 않고 `input_invalid`.
  - 프리셋 기본 사진이 없으면 판 1 작업이 모두 `input_invalid` 다. worker 를 돌리는 DB 시험은 결과 폴더에 `seedPresetTwins` 를 먼저 넣는다.
    `scripts/e2e-api.mjs` 는 띄우기 전에 넣는다.
- 「결과가 이상해요」 의견은 판 0023 `result_feedback` 이다. `nuno_submit_result_feedback` 로만 쓰고 결과를 숨기지 않는다.
- 「기타」 글(판 0026 `note`)은 개인정보가 들 수 있다. 운영자 조회는 `ops/sql/result-feedback.sql` 로만 한다.
- 숨긴 결과(`generation_results.hidden_at`)는 룩북, 룩 상세, 작업 조회, 알림 목록에서 빠지고 저장과 복사가 404 다.
  결과를 읽는 조회를 더할 때는 같은 조건을 건다. 주인의 신고와 이미 신고함 판정에는 숨긴 결과도 있는 것으로 본다.
- 결과 ID 신고(`nuno_submit_report`)는 신고자가 주인이 아니면 열린 공개 룩일 때만 받고, 아니면 404 다.
  게시물과 댓글 신고(`target_kind` `post`, `comment`, 판 34)는 신고자에게 열린 대상만 받는다. 밀리면 `feed_posts` 를 끈다.
  공유 링크 신고는 링크 열기 판정 뒤 `nuno_record_result_report` 로 넣는다. 남의 결과 ID 를 내보내는 주소는 이 판정에 기댄다.
- 실제 공급사는 `generation/provider-catalog.ts` 목록과 `adapters/<공급사>-provider.ts` 다. 여는 곳은 `composition/providers.ts` 하나다.
  목록은 모델과 지시문마다 한 줄이고, 같은 공급사 줄 가운데 첫 줄이 기본 모델이다. 옛 모델 줄은 지우지 않는다(plan_TP3).
  `layoutPrompt` 줄은 무대 그림을 마지막 그림으로 보내고 `try-on-layout-prompt.ts` 를 쓴다. 무대 그림이 없으면 겹침 지시문이다(plan_TP4).
  worker 는 작업의 공급사 설정 줄 (공급사, 모델)로 연다(`fake` 는 가짜). 키가 없거나, 출시 설정에서 막았거나(Gemini), 목록에 없는 모델이면
  시도 줄(예산 예약) 없이 provider_error 로 끝난다.
  바깥 호출은 `callProvider` 시한 안에서 하고, 공급사가 준 결과 주소는 받는 즉시 내려받는다. 키는 오류 글과 기록에 넣지 않는다.
- 시험 공급사 고르기(판 28): 사용자의 지금 줄은 `nuno_user_provider_config` 다. 동의, 접수, 시도 시작이 모두 이 함수를 쓴다.
  고른 줄은 `test_selectable` 줄만 받고, 고르는 함수와 `dev_provider_choices` 권한은 dev-grants 만 준다.
- worker 시험은 가장 오래된 접수 작업부터 선점한다. 그래서 `generation.db.test.ts` 는 다른 시험보다 이른 시각으로 접수한다.
  새 worker 시험은 2021~2029년에서 겹치지 않는 날짜를 맡는다. 2027년은 `upload.db.test.ts` 가 쓴다. 선점이 그 시각으로 상한 지난 앞선 작업을 끝내고 지나간다.
  T8 배정: 계정 삭제 2025(`account/deletion.db.test.ts`), 구매 대조 2026, 신고와 신고 밀림 2028, 알림 목록 2029. 옷장 칸과 차단은 2030 묶음.
  T9 배정: 공유 링크 2031. `share/share.db.test.ts` 가 1~4월, `share/share-api.db.test.ts` 가 5~7월,
  `share/share-page.db.test.ts` 가 8월부터다.
  웹 신고 사유별 기록(`share/web-report.db.test.ts`)은 2032년 1월이다.
  출시 전 공격 시험의 노출 옷 출력 검사(`generation/output-check.db.test.ts`)는 2033년 1월이다.
  T10 배정: 트윈 기준 사진(`generation/twin-reference.db.test.ts`)은 2034년이다.
  T11 배정: 「결과가 이상해요」 의견(`generation/result-feedback.db.test.ts`)은 2035년이다.
  T14 배정: 카카오, Google 로그인(`account/social-login.db.test.ts`)은 2036년 1~5월, 닉네임(`account/nickname.db.test.ts`)은 6월부터다.
  가짜 공급사 무대 그림 되돌리기(`generation/stage-preview.db.test.ts`)는 2038년이다.
  2차 출시 배정: T16 2039, T17 룩북 공개 범위(`lookbook/visibility.db.test.ts`) 2040, T22 2041.
  시험 공급사 고르기(`generation/provider-choice.db.test.ts`)는 2042년이다.
  T18 프로필과 팔로우(`social/social.db.test.ts`)는 2044년이다. 2043년은 비워 둔다.
  T19 피드와 게시물(`feed/feed.db.test.ts`)은 2046년이다.
  T20 탐색(`explore/explore.db.test.ts`)은 2047년이다.
  T21 찜(`wishlist/wishlist.db.test.ts`)은 2048년 1~6월, 좋아요(`feed/like.db.test.ts`)는 7~12월이다.
  T23 챌린지(`feed/challenge.db.test.ts`)는 2049년이다.
  소셜 알림(`social/notification.db.test.ts`)은 2050년이다.
  W4C 게시물과 댓글 손보기(`feed/post-touchups.db.test.ts`)는 2051년이다.
  W4E 게시물 저장(`feed/save.db.test.ts`)은 2052년이다.
  열 수 없는 공급사의 작업(`generation/provider-unavailable.db.test.ts`)은 2053년이다. 다른 묶음은 2054년부터 받는다.
  T16 배정: 2039년. 출시 범위 스위치 시험은 시각을 쓰지 않아 `db/api-db.db.test.ts` 에 더했다.
  기본 제공 옷 입력(`generation/sample-garment.db.test.ts`)은 2043년이다.
  T24 룩의 트윈 키(`lookbook/twin-preset.db.test.ts`)는 2045년이다.
  사용 이벤트(`usage/events.db.test.ts`)는 2019 다. 확정 단계를 부르므로 다른 시험의 삭제 대기 사용자보다 이른 해를 쓴다.
  확정 단계는 기한이 지난 모든 삭제 대기 사용자를 훑는다. 계정 삭제 시험은 사용자별로 단언하고, 덤프 복원본(test-b)에 남은 앞선 기록은 빼고 센다.

## 계정 삭제

- 신청(`nuno_request_account_deletion`, 판 13)은 상태와 7일 기한, 세션 철회, 기기 지우기, 접수 대기 작업 풀기, 결과 숨김을 한 번에 한다.
- 기한 안의 로그인은 삭제를 취소한다(`deletionCancelled`). 기한이 지났거나 확정을 시작했으면 409 `account_deleted` 다.
- 확정은 worker 단계 `confirmDueDeletions`(`account/worker.ts`)가 한 명씩 한다. 확정 시작, 준비(최종 대조, Apple 철회, 파일 지우기), DB 확정 순서다.
- DB 확정 함수(`nuno_deletion_confirm`, 판 14)는 판 7 까지의 사용자 표만 차례로 지운다. 새 표의 `users` 외래 키는 만들 때 CASCADE 나 SET NULL 을 단다.
  동작 없는 외래 키를 더하면 확정이 23503 으로 멈춘다. `deletion.db.test.ts` 의 외래 키 목록 시험이 먼저 깨진다.
- 원장(`gold_*`)과 영수증은 지우지 않고 `nuno_gold_detach_user` 로 사용자 연결만 끊는다. 거래 UPDATE 는 이 함수 안에서만 통과한다.
- `rights_records` 와 운영자 알림에는 사용자 ID 를 두지 않는다. 계정 삭제 알림의 ref 는 권리 처리 기록 ID 다.

## 룩북 공개 범위와 대표 룩

- 판 30 이 `lookbooks.visibility`, `looks.is_public`, `users.profile_visibility`, `featured_looks` 를 더했다. 스위치는 `lookbook_visibility`.
- 공개 범위, 「이 룩 비공개」, 「공개하기」, 옮기기, 대표 룩 저장은 SECURITY DEFINER 함수로만 한다. 함수가 대표 룩 빼기를 함께 한다.
- `lookbooks`, `looks` 의 INSERT, UPDATE 권한은 칸 단위다. 두 표에 칸을 더하고 API 가 써야 하면 그 판에 칸 GRANT 를 넣는다.
- 룩이 남에게 보이는 조건은 `nuno_look_row_public` 한 곳이다. 남에게 보일 룩은 `nuno_visible_lookbook_looks`,
  `nuno_visible_featured_looks` 가 고른다. 계정 범위가 `public` 이 아니거나(빈 값 포함) 차단, 정지, 스위치 꺼짐이면 빈 결과다.
- 대표 룩 상한은 `FEATURED_LOOKS_MAX`(`lookbook/visibility-routes.ts`)다. 숨긴 결과의 대표 룩 줄은 남기고 읽을 때 거른다.
- 룩 줄의 `twinKey` 는 판 33 `nuno_result_twin_preset` 이 작업 입력 목록에서 읽는다. `nuno_api` 는 입력 목록 칸을 읽지 못한다.
- 작업 조회의 `twinPreset`, `wornItems` 는 판 41 `nuno_job_worn` 이 그림 ID 와 해시를 뺀 값으로 준다.

## 트윈 마켓

- 상품과 값의 정본은 판 0031 `market_items` 다. 값을 바꾸거나 판매를 내릴 때는 새 판을 더한다.
- `nuno_api` 는 `market_items`, `market_ownerships` 에 표 권한이 없다. `nuno_market_items`, `nuno_buy_market_items` 만 부른다.
- 구매는 `nuno_buy_market_items` 가 묶기 없이 거래 하나(`market_purchase`)로 확정한다. 옷장 칸 추가와 같은 규칙이다.
  앱이 보인 합계(`expectedTotal`)와 지금 값의 합이 다르면 차감하지 않고 `price_changed` 다.
- 스위치 `twin_market` 이 꺼지면 구매는 503 `switch_off` 다. 운영에서 켜기 전에 판매 상품을 기획자가 정한다(plan_T22 위험 1).

## 찜과 좋아요

- 찜(`wishlist_items`)과 좋아요(`post_likes`, `comment_likes`)는 판 36 이다. `nuno_api` 는 표 권한이 없고 함수로만 닿는다.
- 찜은 옷장 「담은 옷」 과 다른 목록이다. 스위치 `wishlist`, 마켓 상품 찜은 `twin_market` 도 본다(`nuno_wish_kind_open`).
- 좋아요는 피드 스위치를 따른다. 남이 볼 수 없는 대상은 404 이고, 수는 `withPostLikes`, `withCommentLikes`(`feed/likes.ts`)가 붙인다.
  게시물 카드를 내는 주소를 더하면 같은 함수를 부른다. 수는 활성 계정 줄만 세고, 누가 눌렀는지 내는 주소는 두지 않는다.
- 좋아요 함수와 차단 트리거 `blocks_drop_likes` 는 `nuno_follow_pair_lock` 을 잡은 뒤 열림을 보거나 지운다.
- 게시물 저장(`post_saves`)은 판 40 이다. `nuno_api` 는 표 권한이 없고 함수로만 닿는다. 카드의 저장 상태는 `withPostStates` 가 붙인다.
  「저장」 화면 두 목록(`nuno_saved_posts`, `nuno_liked_posts`)은 `nuno_post_listable` 로 거른다. 차단 트리거는 `blocks_drop_saves` 다.

## 공유 링크

- `share_links`(판 17)는 `nuno_api` 에 표 권한이 없다. 만들기, 지우기, 목록, 중지, 열기 판정, 신고, 차단 함수만 부른다.
- 만들기는 행을 먼저 넣는다. 원본 키 `result_key` 가 온 호출만 사본을 쓰고, 실패하면 `nuno_discard_share_link` 를 부른다.
- 만들기 주소 `POST /v1/share-links` 는 본문에서 `lookId`, `expiresInDays`, `clientRequestId` 만 읽는다.
  사본은 서버에 저장된 그 룩 원본에 포트 `AiLabeler`(`share/ports.ts`)로 「AI 생성」 을 얹어 만든다.
  어댑터는 `adapters/jpeg-ai-label.ts`(jpeg-js, pngjs), 시험 짝은 `fake-ai-label.ts` 다. JPEG 가 아니면 422 다.
- 링크 행이 지워지면(룩이나 결과를 지운 CASCADE 포함) 판 18 트리거가 사본 키를 `share_copy_trash` 에 남긴다.
  worker 단계 `sweepShareCopyTrash` 가 파일을 지운 뒤 그 줄을 지운다. 행을 지우는 길을 더해도 사본은 따로 지우지 않는다.
- 받는 화면을 여는 주소는 매번 `nuno_view_share_link` 를 부른다. 열림 조건은 `nuno_open_share_link` 한 곳이고 토큰 신고도 쓴다.
  닫힌 까닭과 룩, 결과 ID 는 응답에 넣지 않는다. 조회 수는 `p_count` 가 참일 때만 오른다.
  앱 안 받는 화면 JSON 만 주인 프로필이 보는 사람에게 열려 있을 때 `owner`(사용자 ID, 닉네임)를 싣는다(`nuno_share_link_owner`).
- 링크를 닫는 함수를 더하거나 결과를 숨기는 함수를 고치면 `share_links.revoked_at` 도 함께 적는다.
- 웹 신고(`reports.source = 'web'`)는 신고자가 비고 결과를 숨기지 않는다. 같은 결과의 처리 전 웹 신고는 한 줄이다.
- 공개 주소는 `share/public-routes.ts` 다. 받는 화면 `GET /l/:token`, 사본 그림 `/l/:token/image.jpg`, 웹 신고 양식
  `GET`, `POST /l/:token/report`, 앱 안 받는 화면 JSON `GET /v1/share-links/:token/view`(로그인)이다. HTML 은 `share/page.ts`.
  - 모든 응답(닫힌 링크 404 포함)은 `Cache-Control: no-store, private` 다. 사본은 `/v1/files` 서명 주소로 내지 않는다.
  - 조회 수는 사람이 연 HTML GET 에서만 센다. 미리보기 봇(`PREVIEW_BOT_AGENTS`)과 User-Agent 없는 요청은 세지 않는다.
- 앱의 토큰 신고는 `POST /v1/share-links/:token/report`(`safety/report-routes.ts`), 차단은 `/block`(`block-routes.ts`)이다.
- 닫힌 링크(중지, 신고, 삭제 신청, 만료, 주인 정지)의 사본은 worker 단계 `sweepShareCopies`(판 19)가 지우고
  `copy_deleted_at` 을 적는다. 사본을 지운 링크는 정지를 풀어도 닫힌 채다.

## 사용 이벤트

- `events`(판 15)는 `nuno_record_events` 로만 넣는다. `nuno_api` 에는 표 권한이 없다. 집계는 관리 계정으로 한다.
- 속성은 `usage/events.ts` 의 `PROPS` 가 이벤트마다 정한 칸만 받는다. 자유 글자 칸(옷 이름, 사진 경로)을 더하지 않는다.
- 요청당 `EVENTS_PER_REQUEST`, 사용자당 24시간 `EVENTS_PER_DAY` 까지 받는다. 같은 ID 는 다시 넣지 않고 세지도 않는다.

## 로그인과 세션

- 세션 토큰은 32바이트 난수(base64url)이고 DB 에는 SHA-256 만 둔다. 만료는 `SESSION_DAYS`.
- 요청은 `Authorization: Bearer <토큰>` 이다. 사용자 ID 는 `requireUser` 가 세션에서만 붙이고, 요청 본문에서 받지 않는다.
- 동의 문구 판과 AI 업체 자료 보관 기간은 지금 쓰는 공급사 설정 줄(`nuno_current_provider_config`)에 있다.
  앱이 보낸 판이 그 줄의 판과 다르면 409 `consent_text_outdated`. `CONSENT_TEXT_VERSION` 은 열 기본값일 뿐이다.
- 판은 서버 설정 줄을 먼저 올리고, 새 문구를 담은 앱을 그 뒤에 내보낸다. 앱을 먼저 내면 최신 앱도 409 를 받는다.
- 설정 줄의 공급사, 모델, 나라, 보관 기간을 바꾸면 같은 줄의 `consent_text_version` 도 함께 올린다.
  판을 올리지 않은 UPDATE 는 판 0004 의 트리거가 거절한다. 판은 내리지 못하므로 되돌릴 때도 올린다.
  판을 올리지 않으려면 새 줄을 넣고 옛 줄을 끈다. 접수된 작업은 `provider_changed` 로 끝난다.
- 개발 전용 주소는 `/v1/dev` 아래에만 두고 `NUNO_DEV_ROUTES=1` 일 때만 단다. 값이 없으면 그 주소는 404 다.
- 시험 장치(시험 계정 로그인, 시험 골드, 가짜 공급사 모드, 가짜 구매 기록)의 함수와 표 권한은 판 21 이 거둔다.
  개발 DB 와 시험 DB 는 판 옮기기 뒤 `db/dev-grants.sql` 로 다시 준다. 시험 장치를 더하면 두 파일에 함께 적는다.
- 출시 설정(`NUNO_RELEASE=1`)은 `composition/release-config.ts` 의 `releaseConfigErrors` 가 판정한다.
  API 와 worker 는 오류가 있으면 시작하지 않는다. worker 에 실제 어댑터를 꽂으면 넘기는 어댑터 종류도 바꾼다.
- `POST /v1/dev/login` 의 신원 provider 는 코드 상수 `dev` 다. 요청에서 받지 않는다.
- 카카오(`POST /v1/auth/kakao` 액세스 토큰)와 Google(`POST /v1/auth/google` ID 토큰)은 서버가 토큰을 직접 확인한다.
  포트는 `account/kakao.ts`, `account/google.ts`, 실제 어댑터는 `adapters/kakao-auth.ts`, `google-auth.ts` 다.
  카카오는 토큰의 앱 ID 를, Google 은 서명, iss, aud, exp 를 본다. 앱이 보낸 사용자 ID 는 받지 않는다.
  Google 공개 키는 max-age 동안 두고, 모르는 kid 의 재조회는 `JWKS_REFETCH_MIN_MS` 간격을 지킨다.
- 가짜 검증기(`adapters/fake-social-auth.ts`)는 `NUNO_DEV_ROUTES=1` 일 때만 꽂는다. `dev-kakao:`, `dev-google:` 토큰만 받고
  `dev` 신원(`kakao:<subject>`)으로 `nuno_dev_sign_in` 에 들어간다. 다른 토큰은 키가 있으면 실제 어댑터로 넘긴다.
  `/v1/dev/login` 은 `kakao:`, `google:` 으로 시작하는 subject 를 400 으로 막아 이 신원과 겹치지 않는다.
  꽂는 곳은 `composition/social-auth.ts` 하나다. 출시 설정은 키 누락과 가짜 검증기를 모두 막는다.
- 닉네임은 `users.nickname` 이고 판 27 이 대소문자, 앞뒤 공백을 무시한 고유 색인을 건다. `nuno_api` 는 함수 셋
  (`nuno_nickname_available`, `nuno_set_nickname`, `nuno_user_nickname`)만 부른다.

## 환경 변수

| 이름 | 쓰임 |
| --- | --- |
| `DATABASE_URL`, `PORT` | nuno_api 접속 주소, 서버 포트 |
| `NUNO_DEV_ROUTES` | `1` 이면 개발 전용 주소를 단다. 운영에서는 넣지 않는다 |
| `NUNO_RELEASE` | `1` 이면 출시 설정이다. `NUNO_DEV_ROUTES`, 출시용이 아닌 `NUNO_PUBLIC_API_URL`, 가짜 공급사가 있으면 시작하지 않는다 |
| `NUNO_WEB_ORIGINS` | CORS 로 받을 웹 출처(쉼표 목록). 없으면 CORS 머리글을 내지 않는다 |
| `APPLE_BUNDLE_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_TOKEN_ENC_KEY` | Apple 로그인과 토큰 철회. 하나라도 없으면 `/v1/auth/apple` 이 503 `apple_not_configured` 다. worker 도 같은 값을 읽어 계정 삭제 확정 때 철회하고, 없으면 Apple 자격이 있는 계정의 철회를 실패로 적는다 |
| `KAKAO_APP_ID` | 카카오 디벨로퍼스 앱 ID(숫자). 카카오 토큰의 앱 ID 와 대조한다. 없고 개발 주소도 꺼져 있으면 `/v1/auth/kakao` 가 503 `kakao_not_configured`. 출시 설정은 없으면 시작하지 않는다 |
| `GOOGLE_CLIENT_IDS` | Google OAuth 클라이언트 ID 쉼표 목록(iOS, 웹). ID 토큰의 aud 로 받는다. 없을 때는 카카오와 같고 오류는 `google_not_configured` |
| `NUNO_STORAGE` | 결과 사진 저장소. `r2` 면 R2 비공개 버킷, 없거나 `local` 이면 로컬 폴더. 출시 설정은 `r2` 여야 시작한다 |
| `NUNO_R2_ENDPOINT`, `NUNO_R2_BUCKET`, `NUNO_R2_ACCESS_KEY_ID`, `NUNO_R2_SECRET_ACCESS_KEY` | R2 S3 API 주소, 버킷, 그 버킷만 쓰는 키. `NUNO_STORAGE=r2` 인데 하나라도 없으면 API, worker, 시드가 시작하지 않는다 |
| `NUNO_FILE_URL_SECRET` | 로컬 폴더 저장의 서명 주소 HMAC 키. 로컬 폴더인데 없으면 API 와 worker 가 시작하지 않는다 |
| `NUNO_RESULT_DIR` | 로컬 결과 사진 폴더. 없으면 `apps/api/.local-results` |
| `NUNO_PUBLIC_API_URL` | 서명 주소와 공유 링크 주소(`/l/<토큰>`)의 앞부분. 없으면 `http://localhost:<PORT>` |
| `NUNO_APP_INTRO_URL` | 웹 받는 화면 「NUNO 에서 나도 입어 보기」 와 「NUNO 둘러보기」 가 가는 주소. 없으면 앱 주소 방식 `nuno://` |
| `ARK_API_KEY`, `OPENAI_API_KEY`, `FASHN_API_KEY`, `GEMINI_API_KEY` | 실제 생성 공급사 키(Seedream, GPT Image, FASHN, Gemini). 없는 공급사는 「키 없음」 이고 고를 수 없다. `pnpm api:dev` 는 저장소 밖 `~/.config/nuno/providers.env`(`NUNO_PROVIDERS_ENV`)에서 읽고, e2e 는 비운다 |
| `NUNO_FAKE_RESULT_IMAGE` | 가짜 공급사가 결과로 줄 그림 파일. 없으면 앱이 올린 무대 그림(입력 목록 `stagePreview`), 그것도 없으면 요청한 트윈 사진을 돌려준다. 공유 사본은 JPEG 원본만 만든다 |
| `REVENUECAT_SECRET_KEY` | RevenueCat 비밀 키. 구매 대조가 고객 구매 목록을 읽는다. `NUNO_DEV_ROUTES=1` 이면 가짜 구매 기록을 쓴다. 둘 다 없으면 `/v1/purchases/reconcile` 이 503 `purchases_not_configured`. worker 의 하루 구매 대조도 같은 값을 읽는다 |
| `REVENUECAT_WEBHOOK_AUTH`, `REVENUECAT_WEBHOOK_HMAC_SECRET` | RevenueCat 웹훅의 Authorization 값과 HMAC 서명 비밀(선택). 인증 값이 없으면 `/v1/purchases/webhook` 이 503 `webhook_not_configured` |

## 남의 프로필과 팔로우

- 판 32 가 `follows`, `users.public_bio`, `public_links`, `public_style_tags`, 스위치 `profile_follow` 를 더했다. 주소는 `social/profile-routes.ts`.
- 남의 프로필이 열리는 조건은 `nuno_social_open` 한 곳이다. 판 30 의 `nuno_profile_open` 에 `profile_follow` 를 더했다.
- 팔로워, 팔로잉 목록과 수는 `nuno_social_row_visible` 로 같은 조건을 쓴다. 나만 보기 계정은 남의 목록과 수에 나오지 않는다.
- 팔로우와 차단은 두 사용자 쌍 키 advisory 잠금(`nuno_follow_pair_lock`)으로 한 줄로 선다. 차단을 만드는 길을 더하면 `blocks` 트리거가 팔로우를 지운다.
- 공개 프로필 값의 꼴 검사는 `social/public-profile.ts` 다. 앱 `@nuno/profile` 규칙과 같은지 `public-profile.test.ts` 가 본다.
- 남의 룩 입은 옷은 `nuno_visible_worn_items` 로만 낸다. 주인이 직접 넣은 옷(`g:`)의 ID 는 내보내지 않는다.
- 소셜 알림(판 38)은 `follows`, `post_comments`, `post_likes` 트리거가 `social_notifications` 에 쓴다. 쌍 잠금 뒤 판정한다.
  읽기와 좋아요 묶기는 `nuno_social_notifications`, 주소는 `social/notification-routes.ts`. 새 소셜 행동의 알림도 트리거로 더한다.

## 피드와 게시물

- 판 34 가 `posts`, `post_comments`, `hidden_posts`, 신고 대상 둘, 스위치 `feed_posts` 를 더했다. 주소는 `feed/feed-routes.ts`.
- 게시물이 남에게 열리는 조건은 `nuno_post_visible` 한 곳이다. 피드, 얼굴 줄, 프로필 게시물은 `nuno_post_open` 을 줄마다 건다.
- 피드 스위치는 `feed_posts`, `profile_follow`, `lookbook_visibility` 가 모두 켜져야 열린다(`nuno_feed_on`, API `feedOn`).
- 댓글 수는 목록과 같은 조건(`nuno_comment_row_visible`)으로 센다. 나만 보기 계정은 남의 게시물에 댓글을 달지 못한다.
- 게시물 입은 옷은 `nuno_public_worn_items` 로 다듬은 사본이다. 주인이 직접 넣은 옷의 ID 는 남지 않는다.
- 글과 태그 검사, 제목 만들기는 `feed/post-input.ts` 다. 앱 `@nuno/feed` 와 같은지 `post-input.test.ts` 가 본다.
- 판 37 이 `challenges` 와 `posts.challenge_id` 를 더했다. 주소는 `feed/challenge-routes.ts`, 스위치는 피드 스위치를 같이 쓴다.
- 주는 한국 날짜 월요일이고 API 가 `feed/challenge-week.ts` 로 구해 DB 함수에 넘긴다. SQL 에 주 계산을 두지 않는다.
- 참여 수와 작은 사진은 `nuno_challenge_open_posts` 한 곳을 거친다. 보는 사람에게 열린 꼬리표 게시물만 센다.
- 챌린지는 지우지 않고 내린다(`removed_at`). 넣기, 내리기, 되살리기는 운영 명령 `ops challenge` 만 한다.
- 판 39: 차단 줄이 생기면 두 사람이 서로의 게시물에 단 댓글을 `hidden_reason = 'block'` 으로 숨긴다. 차단을 풀어도 되살리지 않는다.
  차단한 사이에 새로 들어오는 댓글은 `comments_block_guard` 가 숨긴 채 넣는다. 둘 다 쌍 잠금(`nuno_follow_pair_lock`)을 쥔다.
- 룩북 크게 보기 「게시물 보기」 는 결과 ID 로 내 게시물을 찾는다(`nuno_my_result_post`, `GET /v1/me/posts/by-result/:resultId`).

## 탐색

- 판 35 는 표 없이 읽기 함수만 더했다. 주소는 `explore/explore-routes.ts`, 꼴 검사는 `explore/explore-input.ts`.
- 탐색 목록의 게시물은 `nuno_post_listable`(판 34 `nuno_post_visible` 에 내가 숨긴 게시물 빼기) 하나로 거른다. 사용자 줄은 `nuno_social_row_visible` 이다.
- 따로 스위치가 없다. 피드 스위치(`feedOn`)가 꺼지면 탐색 주소도 503 이다.
- 「추천」 게시물은 최근 30일 안을 활성 계정 좋아요 수(`nuno_post_like_count`) 순으로, 그 뒤 오래된 것을 최근 순으로 둔다.
- 게시물 카드 꼴, 서명 주소 묶음, 시각 커서는 `feed/post-card.ts` 한 곳이다. 피드와 탐색이 같이 쓴다.
- 해시태그 목록은 `social/public-profile.ts` 의 `PUBLIC_STYLE_TAGS` 다. 새 목록을 만들지 않는다.
