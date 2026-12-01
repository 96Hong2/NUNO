# T9 명령과 DB 판정 기록

[명령], [DB] DoD 의 판정 근거다. DB 시험은 실제 Postgres 18 에 붙는 `*.db.test.ts` 이고, 시각은 시험이 넘긴 `now` 다.

## PR A: 판 17 공유 링크 DB 함수 (2026-12-01, 브랜치 app/t9-plan)

포트 환경: `COMPOSE_PROJECT_NAME=nuno-t9 NUNO_DB_PORT=55791 NUNO_TEST_DB_PORT=55792 NUNO_TEST_RESTORE_PORT=55793 NUNO_E2E_API_PORT=8971 NUNO_E2E_PORT=8491`

1. `pnpm verify:fast`: 타입 검사 14개, 린트, 경계 검사(516모듈), 패키지 모양, 단위 시험 39파일 201건, 룰 색인 모두 통과.
2. `pnpm test:db`: test-a(판 0 → 17 을 옮긴 DB) 20파일 204건 통과. test-b(덤프 복원본, 판 17) 20파일 204건 통과. 코드 리뷰 반영 뒤 숫자다.
3. `pnpm e2e`: 85건 통과(6.2분, 코드 리뷰 반영 전). 이 PR 은 화면을 바꾸지 않는다.
4. 판정 기록용: `pnpm db:local` 로 판 17 까지 옮긴 로컬 DB(55791, `nuno`)에 공유 시험 파일만 verbose 로 돌렸다.

```
TEST_DATABASE_API_URL=postgres://nuno_api:…@localhost:55791/nuno \
TEST_DATABASE_ADMIN_URL=postgres://postgres:…@localhost:55791/nuno \
pnpm exec vitest run -c vitest.db.config.ts --reporter=verbose apps/api/src/share/share.db.test.ts
```

```
 ✓ 링크 만들기 > D2: 같은 요청 ID 로 다섯 번을 한꺼번에 불러도 링크는 1개이고 모두 같은 토큰을 받는다
 ✓ 링크 만들기 > D2: 만료일은 1, 7, 30일만 받고 다른 값은 invalid_expiry 로 링크를 만들지 않는다
 ✓ 링크 만들기 > D26: 「공유 링크 만들기」 스위치가 꺼지면 switch_off 이고 링크를 만들지 않는다
 ✓ 링크 만들기 > D25: 남의 룩 ID 로는 not_found 이고 원본 키를 주지 않으며, 원본 키는 주인의 룩 결과 키다
 ✓ 링크 만들기 > 사본 쓰기에 실패한 링크는 지울 수 있고, 같은 요청 ID 로 다시 만들면 새 링크다
 ✓ 링크 만들기 > 신고가 결과를 숨기는 중에 만든 링크는 신고가 끝난 뒤 not_found 다
 ✓ 링크 만들기 > 링크를 만드는 중에 들어온 바로 숨기는 신고는 끝난 뒤 새 링크도 report 로 닫는다
 ✓ 링크 만들기 > 신고로 숨긴 결과가 있는 계정은 다른 룩으로도 링크를 만들지 못한다(report_blocked)
 ✓ 링크 만들기 > nuno_api 는 share_links 표를 직접 읽거나 쓰지 못한다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 공유 중지한 링크는 다음 열기부터 행이 없고, 다시 중지하면 already_closed, 남의 링크는 not_found 다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 바로 숨기는 사유(sexual)로 신고하면 그 결과의 열린 링크가 모두 report 로 닫힌다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 숨기지 않는 사유(other) 신고는 링크를 그대로 둔다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 주인 계정을 정지하면 중지 시각 없이 닫히고, 정지를 풀면 다시 열린다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 예약 단계가 사본을 지운 링크는 정지를 풀어도 닫힌 채다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 계정 삭제를 신청하면 링크가 deletion 으로 닫히고, 기한 안에 로그인해 취소해도 닫힌 채다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > D7: 만료 1초 전에는 열리고, 만료 시각과 그 1초 뒤에는 닫힌다
 ✓ 받는 화면 열기 판정과 다섯 닫힘 > 「공유 링크 보기」 스위치가 꺼지면 열린 링크도 행이 없다
 ✓ 받는 화면 응답과 조회 수 > D8: 토큰 끝 글자를 바꾸거나 다른 계정 토큰 앞부분을 붙이면 남의 룩이 열리지 않는다
 ✓ 받는 화면 응답과 조회 수 > D8: 받는 화면 응답에는 입은 옷의 이름과 분류만 있고 누끼 키, 주인, 결과, 룩 ID 가 없다
 ✓ 받는 화면 응답과 조회 수 > D3: 세는 열기 한 번에 조회 수가 1 오르고, 세지 않는 열기(그림, 봇) 뒤에도 1이다
 ✓ 받는 화면 응답과 조회 수 > D7: 닫힌 링크는 세는 열기를 해도 조회 수가 오르지 않는다
 ✓ 받는 화면 응답과 조회 수 > 「내 공유 링크」 목록은 최근 것이 위이고 닫힌 링크도 까닭과 함께 준다
 ✓ 링크로 신고와 차단 > D9: 앱에서 같은 룩을 다른 링크로 다시 신고하면 already_reported 다
 ✓ 링크로 신고와 차단 > 공유 중지, 만료로 닫힌 토큰과 주인을 차단한 사람의 신고는 앱과 웹 모두 not_found 다
 ✓ 링크로 신고와 차단 > 웹 신고는 신고자 없이 source web 으로 남고, 사유와 관계없이 숨기지 않으며, 처리 전 같은 결과는 한 줄이다
 ✓ 링크로 신고와 차단 > 앱 신고 줄은 source 가 app 이고, 웹 출처에 신고자를 넣으면 CHECK 가 막는다
 ✓ 링크로 신고와 차단 > 차단하면 그 보는 사람에게만 주인의 링크가 닫히고, 자기 링크는 self, 응답에 상대 ID 가 없다
 Test Files  1 passed (1)
      Tests  27 passed (27)
```

### D7 다섯 닫힘의 DB 몫

| 닫힘 | 만드는 법 | 시험 |
| --- | --- | --- |
| 공유 중지 | `nuno_revoke_share_link` 가 `revoke_reason = 'owner'` | 「D7: 공유 중지한 링크는…」 |
| 신고 | `sexual` 사유 `nuno_submit_report` 가 그 결과의 링크 모두에 `report` | 「D7: 바로 숨기는 사유(sexual)로…」, 숨기지 않는 사유는 「D7: 숨기지 않는 사유(other)…」 |
| 정지 | 관리 계정 `UPDATE users SET status = 'suspended'` 뒤 열기 판정의 주인 상태 확인 | 「D7: 주인 계정을 정지하면…」 |
| 삭제 신청 | `nuno_request_account_deletion` 이 그 사용자의 링크 모두에 `deletion`. 취소해도 닫힌 채 | 「D7: 계정 삭제를 신청하면…」 |
| 만료일 지남 | 열기 판정의 `expires_at > p_now`. 만료 1초 전 열림, 만료 시각과 1초 뒤 닫힘 | 「D7: 만료 1초 전에는…」 |

### D8 의 DB 몫

- 토큰 끝 글자 바꾸기, 다른 계정 토큰 앞부분 붙이기, 한 글자 빼기, 한 글자 더하기, 대소문자 바꾸기 다섯 경우 모두 열기 판정 행이 0이다.
- 입은 옷 칸에 `nukki`, `cutoutKey`, `ownerId`, 숫자 이름, 문자열 칸을 섞어 저장해도 열기 판정은 문자열 `name` 과 `category` 만 준다.
- 열기 판정이 주는 칸은 `worn_items`, `created_at`, `expires_at`, `copy_r2_key` 넷이다. 주인, 결과, 룩 ID 는 주지 않는다.
  사본 키는 서버 안에서 그림을 읽는 데만 쓰고 응답에 내보내지 않는다(PR C 에서 주소 응답으로 판정).

### 잠금 시험을 일부러 깨뜨려 본 확인

- `nuno_create_share_link` 의 결과 행 `FOR SHARE OF g` 를 빼고 `pnpm test:db` 를 돌렸다.
- 「신고가 결과를 숨기는 중에 만든 링크는…」 과 「링크를 만드는 중에 들어온 바로 숨기는 신고는…」 두 시험이 실패했다(2 failed, 202 passed).
- 잠금을 되돌린 뒤 test-a, test-b 모두 204건 통과했다.

## PR G: Skia 트윈 그림, 「트윈」 칸, 「트윈 꾸미기」 (2026-12-01, 브랜치 app/t9-twin-edit)

포트 환경: `COMPOSE_PROJECT_NAME=nuno-t9g NUNO_DB_PORT=55991 NUNO_TEST_DB_PORT=55992 NUNO_TEST_RESTORE_PORT=55993 NUNO_E2E_API_PORT=8987 NUNO_E2E_PORT=8597`

1. `pnpm verify:fast`: 타입 검사 14개, 린트, 경계 검사(536모듈), 패키지 모양, 단위 시험 42파일 231건, 룰 색인 모두 통과.
2. `pnpm e2e`: 89건 통과(6.4분). 새 파일 `e2e/twin-edit.spec.ts` 4건이 포함된 숫자다.
3. 화면 증거(390x844): `D10-twin-cell-after-coordi.png`, `D11-twin-body-open.png`, `twin-edit-face-width-5.png`, `twin-edit-compare.png`, `twin-edit-leave-sheet.png`, `twin-edit-base-locked.png`, `twin-cell-saved-eye-2.png`.

### canvaskit.wasm 이 없을 때 웹 서버가 뜨지 않는지 확인

`node_modules/canvaskit-wasm/bin/full/canvaskit.wasm` 을 잠시 다른 이름으로 옮기고 `pnpm web` 을 돌렸다.

```
$ node apps/mobile/scripts/copy-canvaskit.mjs && pnpm --filter mobile exec expo start --port 8090
canvaskit.wasm 을 찾지 못했다. pnpm install 을 다시 돌린다. (Cannot find module '.../node_modules/canvaskit-wasm/bin/full/canvaskit.wasm')
[ELIFECYCLE] Command failed with exit code 1.
```

복사 단계가 1 로 끝나 Expo 웹 서버가 뜨지 않았다. 파일을 되돌린 뒤 같은 명령은 복사하고 서버를 띄웠다.
`playwright.config.ts` 의 웹 서버 명령도 같은 `&&` 줄이다.

### 리뷰 지적 반영 뒤 다시 돌린 검사

1. `pnpm verify:fast`: 타입 검사 14개, 린트, 경계 검사(536모듈), 패키지 모양, 단위 시험 42파일 234건, 룰 색인 모두 통과.
2. `pnpm e2e`: 89건 통과(6.4분). 덮어써진 `evidence/T8` 그림 9개와 `evidence/W27` 그림 1개는 `git restore` 로 되돌렸다.
3. 잔 격자를 빼고(`grid.face` 없이) 단위 시험을 돌리면 「얼굴 둘레 잔 격자」 시험 둘이 실패한다. 눈 크기 끝값에서 움직인 꼭짓점이 20개를 넘지 못해서다.
4. 실제 트윈 여섯의 landmarks 로 잰 눈 크기 5 의 최대 이동은 사진 기준 3.0~6.3화소, 움직인 꼭짓점은 307~509개다. 고치기 전에는 꼭짓점 2~5개, 1.6화소 아래였다.
