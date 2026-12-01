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

## PR B: 공유 링크 로그인 주소와 사본 만들기 (2026-12-01, 브랜치 app/t9-share-api)

포트 환경: `COMPOSE_PROJECT_NAME=nuno-t9b NUNO_DB_PORT=56191 NUNO_TEST_DB_PORT=56192 NUNO_TEST_RESTORE_PORT=56193 NUNO_E2E_API_PORT=8993 NUNO_E2E_PORT=8693`

1. `pnpm verify:fast`: 타입 검사 14개, 린트, 경계 검사(532모듈), 패키지 모양, 단위 시험 43파일 235건, 룰 색인 모두 통과.
2. `pnpm test:db`: test-a(판 0 → 18 을 옮긴 DB) 21파일 214건 통과. test-b(덤프 복원본, 판 18) 21파일 214건 통과.
3. `pnpm e2e`: 85건 통과(6.2분). 가짜 공급사 결과가 하린 트윈 JPEG 로 바뀌었고 공유 스위치 둘이 켜진 채 돈다.
4. 판정 기록용: `pnpm db:local` 로 판 18 까지 옮긴 로컬 DB(56191, `nuno`)에 새 시험 파일만 verbose 로 돌렸다.

```
TEST_DATABASE_API_URL=postgres://nuno_api:…@localhost:56191/nuno \
TEST_DATABASE_ADMIN_URL=postgres://postgres:…@localhost:56191/nuno \
pnpm exec vitest run -c vitest.db.config.ts --reporter=verbose apps/api/src/share/share-api.db.test.ts
```

```
 ✓ 공유 링크 만들기 주소 > D25: 본문에 다른 사진, 다른 주소, 남의 결과 ID 를 넣어도 사본은 그 룩 원본에 「AI 생성」 을 얹은 것이다
 ✓ 공유 링크 만들기 주소 > D25: 실제 어댑터로 만든 사본은 원본과 같은 크기의 JPEG 이고 바이트가 원본과 다르다
 ✓ 공유 링크 만들기 주소 > D26: 「공유 링크 만들기」 스위치를 끄면 503 switch_off 이고 링크 행과 사본이 생기지 않는다
 ✓ 공유 링크 만들기 주소 > 같은 요청 ID 로 다시 부르면 처음 링크를 200 으로 주고 사본을 다시 만들지 않는다
 ✓ 공유 링크 만들기 주소 > 원본이 JPEG 가 아니면 422 unsupported_image 이고 링크 행을 지운다
 ✓ 공유 링크 만들기 주소 > 사본 쓰기가 실패하면 500 이고 링크 행을 지워, 그 토큰이 남지 않는다
 ✓ 공유 링크 만들기 주소 > 남의 룩, 꼴이 틀린 룩 ID 는 404, 본문 칸이 틀리면 400, 로그인이 없으면 401 이다
 ✓ 내 공유 링크와 공유 중지 주소 > 목록은 최근 링크가 위이고, 중지하면 revokedAt 이 붙고, 남의 링크는 중지하지 못한다
 ✓ 룩을 지울 때 공유 사본 > 룩 행을 지워 링크 행이 CASCADE 로 사라져도, 사본 지우기 단계가 사본 파일을 지운다
 ✓ 룩을 지울 때 공유 사본 > nuno_api 는 지울 사본 키 표를 직접 읽거나 고치지 못한다
 Test Files  1 passed (1)
      Tests  10 passed (10)
```

### D25 판정

- 만들기 요청 본문에 그 룩 ID 와 함께 다른 사진 바이트(`image`, `imageBase64`), 다른 사용자 결과의 주소(`imageUrl`), 다른 사용자의 결과 ID(`resultId`), 다른 사본 키(`copyKey`)를 넣었다.
- 가짜 어댑터가 받은 입력은 그 룩 원본 바이트 하나였다. 사본 바이트는 「표시 글자 + 원본」 과 같았다.
- 넣은 사진 바이트는 결과 폴더의 어떤 파일에도 없었고, 다른 사용자 이름으로 링크가 생기지 않았다.
- 실제 어댑터(`jpeg-ai-label.ts`)로 만든 사본은 JPEG 머리 바이트이고 원본과 바이트가 달랐다.
- 실제 어댑터로 하린 트윈 사진에 표시를 얹은 사본: `b-share-copy-harin.jpg`(왼쪽 위 「AI 생성」).
- 어댑터 시험 `jpeg-ai-label.test.ts` 네 건: 트윈 사진(900x1205)은 같은 크기 사본에 왼쪽 위 표시 자리만 평균 차이 20 넘게 바뀌고 오른쪽 아래는 5 미만이다. 1x1 흰 JPEG 는 1x1 사본이다. 60x40 원본은 표시를 폭 15화소로 줄여 얹는다. WebP, PNG, 깨진 JPEG, 빈 바이트는 `unsupported_image` 다.

### D26 의 API 몫 판정

- 관리 계정으로 `create_share_link` 를 끄고 유효한 본문으로 `POST /v1/share-links` 를 불렀다. 응답은 503 `{"error":"switch_off"}` 였다.
- 그 사용자의 `share_links` 행은 0이고, 어댑터는 불리지 않았고, `u/<사용자 ID>/share/` 폴더가 생기지 않았다. 시험은 finally 에서 스위치를 다시 켠다.

### 경계 검사를 일부러 깨뜨려 본 확인

- `apps/api/src/share/worker.ts` 첫 줄에 `import "jpeg-js";` 를 넣고 `pnpm verify:fast` 를 돌렸다. 타입 검사와 린트 뒤 경계 검사가 실패했다(종료 코드 1).

```
  error sdk-only-in-adapters: apps/api/src/share/worker.ts → node_modules/jpeg-js/index.js
    바깥 SDK 는 apps/<앱>/src/adapters/ 에서만 import 한다. 어댑터는 composition 에서 연다. 화면은
    composition 의 함수를 불러 쓰고 어댑터를 직접 import 하지 않는다.

x 1 dependency violations (1 errors, 0 warnings). 532 modules, 1572 dependencies cruised.
```

- 그 줄을 지운 뒤 `pnpm verify:fast` 가 다시 통과했다(경계 검사 위반 0).

### 룩을 지울 때 사본

- API 역할(`nuno_api`)로 `DELETE FROM looks` 를 하면 그 룩의 `share_links` 행이 CASCADE 로 사라진다. 판 18 트리거가 사본 키를 `share_copy_trash` 에 남겼다.
- worker 단계 `sweepShareCopyTrash` 를 돌린 뒤 사본 파일과 그 줄이 모두 없었다.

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

## PR C: 받는 화면 공개 주소, 웹 신고, 토큰 신고와 차단, 닫힌 링크 사본 지우기 (2026-12-01, 브랜치 app/t9-share-page)

포트 환경: `COMPOSE_PROJECT_NAME=nuno-t9c NUNO_DB_PORT=56391 NUNO_TEST_DB_PORT=56392 NUNO_TEST_RESTORE_PORT=56393 NUNO_E2E_API_PORT=8997 NUNO_E2E_PORT=8697`

1. `pnpm verify:fast`: 타입 검사 14개, 린트, 경계 검사(539모듈), 패키지 모양, 단위 시험 44파일 238건, 룰 색인 모두 통과.
2. `pnpm test:db`: test-a(판 0 → 19) 22파일 231건 통과. test-b(덤프 복원본, 판 19) 22파일 231건 통과.
3. `pnpm e2e`: 94건 통과(6.5분). 새 시험 `e2e/share-web.spec.ts` 2건 포함. 마지막 서식 정리 뒤 이 파일만 다시 돌려 3건(setup 포함) 통과.
4. 코드 리뷰 반영 뒤 다시 돌림: `pnpm verify:fast` 단위 시험 44파일 238건, 경계 검사 539모듈 통과. `pnpm test:db` test-a, test-b 모두 22파일 232건 통과(사본 지우기 10분 유예 시험 1건 추가). `pnpm e2e` 94건 통과(6.5분).
5. main(PR G #61, PR J #63) 위로 다시 얹은 뒤 다시 돌림: `pnpm verify:fast` 단위 시험 47파일 253건, 경계 검사 563모듈 통과. `pnpm test:db` test-a, test-b 모두 22파일 232건 통과. `pnpm e2e` 101건 통과(7.0분). 덮어써진 `evidence/T8`, `evidence/W27`, PR G 와 PR J 의 `evidence/T9` 그림은 `git restore` 로 되돌렸다.
4. 판정 기록용: `scripts/test-db.mjs` 와 같은 순서로 vitest 만 `--reporter=verbose` 로 돌린 출력 가운데 `share-page.db.test.ts`(test-a).

```
 ✓ 받는 화면 HTML 과 사본 그림 > D5: 로그인 없이 열면 「AI 생성」, 제목, 만료일, 입은 옷 이름과 분류, 버튼 둘이 있고 차단과 프로필 링크는 없다
 ✓ 받는 화면 HTML 과 사본 그림 > D5: 입은 옷 이름의 꺾쇠와 따옴표는 글자로 나가고 태그가 되지 않는다
 ✓ 받는 화면 HTML 과 사본 그림 > D8: 토큰 끝 글자를 바꾸거나 다른 계정 토큰 앞부분을 붙이면 HTML, 그림, JSON 모두 404 다
 ✓ 받는 화면 HTML 과 사본 그림 > D8: HTML 과 JSON 에 누끼 주소, 주인 ID, 결과 ID, 룩 ID 가 없다(worn_items 에 다른 칸을 넣어도)
 ✓ 조회 수 > D3: 사람이 연 HTML 한 번에 1 오르고, 그림, JSON, 미리보기 봇, HEAD 요청 뒤에도 1이다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > D7, D20: 공유 중지하면 다음 요청부터 HTML, 그림, JSON 이 404 이고 모두 no-store 다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > D7: 앱 받는 화면에서 바로 숨기는 사유(sexual)로 신고하면 세 주소가 바로 닫힌다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > D7: 주인 계정을 정지하면 세 주소가 바로 닫힌다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > D7: 계정 삭제를 신청하면 세 주소가 바로 닫히고, 기한 안에 로그인해 취소해도 닫힌 채다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > D7, D20: 만료 1초 전에는 열리고, 만료 시각과 그 1초 뒤에는 세 주소가 닫힌다
 ✓ 다섯 닫힘에서 받는 화면과 그림 주소 > 「공유 링크 보기」 스위치가 꺼지면 열린 링크도 세 주소가 404 다
 ✓ 웹 신고 양식 > 양식에서 「기타」 로 보내면 신고자 없이 web 신고가 남고, 숨기지 않으며, 다시 보내도 한 줄이다
 ✓ 웹 신고 양식 > 바로 숨기는 사유(sexual)도 웹 신고면 숨기지 않고, 「앱 밖에서 봤어요」 만 본 곳의 주소를 적는다
 ✓ 웹 신고 양식 > 사유가 없거나 모르는 값이면 400 으로 양식을 다시 보이고, 닫힌 링크는 양식과 보내기 모두 404 다
 ✓ 앱 받는 화면의 토큰 신고와 차단 > D9: 「기타」 로 신고하면 201 이고, 같은 룩을 다른 링크로 다시 신고하면 409 already_reported 다
 ✓ 앱 받는 화면의 토큰 신고와 차단 > 「이 사용자 차단」 뒤에는 그 사람의 앱 받는 화면만 404 이고, 자기 링크는 400 self, 응답에 상대 ID 가 없다
 ✓ 닫힌 링크 사본 지우기 > 공유 중지, 만료, 주인 정지 링크의 사본은 예약 단계가 지우고 시각을 적으며, 열린 링크의 사본은 그대로다
```

### 띄운 서버에서 D20, D3, D8 (`node scripts/e2e-api.mjs`, http://localhost:8997)

시험 계정으로 저장한 룩 셋에 7일 링크를 하나씩 만들고 curl 로 열었다. 토큰과 ID 는 `<토큰>`, `<링크 ID>` 로 바꿔 적었다.
만료는 plan 「명령과 DB 판정 방법」 의 SQL 로 e2e DB 관리 계정이 만들었다.

```
## 공유 중지
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>/image.jpg
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: image/jpeg
$ POST /v1/share-links/<링크 ID>/revoke
{"linkId":"<링크 ID>","revoked":true}
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>/image.jpg
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: application/json
## 만료일 지남
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>/image.jpg
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: image/jpeg
$ UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE token = '<토큰>';
UPDATE 1
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8997/l/<토큰>/image.jpg
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: application/json
## 조회 수: 열린 링크 하나를 브라우저 UA 로 한 번, 그림과 미리보기 봇으로 한 번씩
$ curl -A 'Mozilla/5.0 (iPhone) Safari/604.1' <링크>
open_count = 1
$ curl <링크>/image.jpg
$ curl -A 'facebookexternalhit/1.1' <링크>
$ curl -A 'kakaotalk-scrap/1.0' <링크>
open_count = 1
## 받는 화면 HTML 에 ID 와 누끼 주소가 없는지
주인 ID: 0
룩 ID: 0
결과 ID: 0
nukki: 0
cutout: 0
garments/: 0
/v1/files/: 0
```

### D7 다섯 닫힘의 주소 몫

| 닫힘 | 만드는 법 | 시험 |
| --- | --- | --- |
| 공유 중지 | `POST /v1/share-links/<링크 ID>/revoke` | `share-page.db.test.ts` 「D7, D20: 공유 중지하면…」, e2e 「D7, D20: …」, 위 curl |
| 신고 | 앱 받는 화면 `POST /v1/share-links/<토큰>/report` 의 `sexual` | 「D7: 앱 받는 화면에서 바로 숨기는 사유(sexual)로…」 |
| 정지 | 관리 계정 `UPDATE users SET status = 'suspended' WHERE id = …` | 「D7: 주인 계정을 정지하면…」 |
| 삭제 신청 | `POST /v1/account/deletion-request`, 다음 날 다시 로그인해 취소 | 「D7: 계정 삭제를 신청하면…」 |
| 만료일 지남 | 앱 시각을 만료 1초 전, 만료 시각, 1초 뒤로 | 「D7, D20: 만료 1초 전에는…」, e2e, 위 curl |

- 다섯 경우 모두 받는 화면 HTML, 사본 그림 `/l/<토큰>/image.jpg`, 앱 JSON `/v1/share-links/<토큰>/view` 세 주소가 다음 요청에서 404 다.
- 404 응답도 `Cache-Control: no-store, private` 다. 사본 그림은 서명 주소를 쓰지 않아 닫힌 뒤 열리는 시간이 없다.

### D5 「AI 생성」 판정 (e2e `share-web.spec.ts`)

- 로그인하지 않은 새 브라우저 컨텍스트(390x844, 아이폰 Safari User-Agent)로 링크를 열었다. 스크린숏 `c-share-web-page.png`.
- 그림 왼쪽 위에 「AI 생성」 글자가 있다(그림 폭의 1/4, 높이의 1/8 안). 버튼은 0개, 링크는 「NUNO 에서 나도 입어 보기」, 「이 콘텐츠 신고하기」 둘뿐이고 「차단」 글자가 없다.
- 그림 주소로 받은 사본과 원본(앱이 받는 서명 주소)을 캔버스로 풀어, 표시 자리(왼쪽 위 3% 여백, 140x44) 평균 화소 차이가 20 보다 크고 가운데 20% 영역은 6 보다 작은 것을 보았다.
- 웹 신고: 「이 콘텐츠 신고하기」 → 「기타」 → 「신고 보내기」 → 「신고를 보냈어요. 사람이 확인해요」(`c-share-web-report-done.png`). `reports` 에 신고자 없는 web 신고 1줄, 받는 화면은 열린 채다.
- 닫힌 링크 화면은 `c-share-web-closed.png` 다.

## PR K: 출시 권한 판, 출시 설정 판정, 출시 DB 꼴 확인 (2026-12-01, 브랜치 app/t9-release-config)

출시용 서버, DB, R2, 실제 공급사는 아직 정하지 않았다. 아래는 로컬에서 출시 설정을 흉내 낸 확인이다(결정 K10, K32).
시험 Postgres 는 `postgres:18.3-alpine`(PostgreSQL 18.3)이다.

### D21 앞 문장, D24: `pnpm test:db`

출시 권한 판은 0021 이다. PR 66 이 판 0020(`0020_web_report_by_reason.sql`)을 먼저 넣었고, main 을 받은 뒤 돌렸다.
test-a 는 시험 컨테이너를 새로 띄운 빈 DB 에 판 1~21 을 처음부터 적용한다(「판 옮기기: 0 → 21」).
출시 DB 꼴 `nuno_release_check` 는 역할(`setup.sql`)과 판만 적용하고 dev-grants 를 돌리지 않는다.
DB 시험 수에는 `release-routes.db.test.ts` 다섯 건(개발 주소 넷 404 세 건, 시험 계정 로그인 권한 두 건)이 들어 있다.

```
$ node scripts/test-db.mjs
판 옮기기: 0 → 21
시험 장치 권한을 nuno_api 에 주었다(db/dev-grants.sql)
DB 시험 1/2: 판을 옮긴 test-a
 Test Files  24 passed (24)
      Tests  239 passed (239)
   Duration  11.89s (tests 91%, import 6%, transform 2%)
DB 시험 2/2: 역할만 만든 test-b 에 test-a 덤프를 넣음(판 21), 판 옮기기 없이
 Test Files  24 passed (24)
      Tests  239 passed (239)
   Duration  11.69s (tests 93%, import 6%)
출시 DB 꼴 확인: 역할과 판만 적용한 새 DB, dev-grants 없이
판 옮기기: 0 → 21
출시 DB 꼴 nuno_release_check: nuno_api 로 기능 스위치 4줄을 읽음
  권한 오류: SELECT * FROM nuno_dev_sign_in('release-check', '\x00'::bytea, now(), now())
    ERROR:  42501: permission denied for function nuno_dev_sign_in
  권한 오류: SELECT * FROM nuno_sign_in('dev', 'release-check', '\x00'::bytea, now(), now())
    ERROR:  42501: dev 신원은 nuno_dev_sign_in 으로만 로그인한다
  권한 오류: SELECT nuno_grant_test_gold(gen_random_uuid(), 1, now())
    ERROR:  42501: permission denied for function nuno_grant_test_gold
  권한 오류: SELECT nuno_dev_set_provider_mode(gen_random_uuid(), 'succeed', 0, false)
    ERROR:  42501: permission denied for function nuno_dev_set_provider_mode
  권한 오류: SELECT nuno_dev_add_fake_purchase(gen_random_uuid(), 'gold_10', 0, false, now())
    ERROR:  42501: permission denied for function nuno_dev_add_fake_purchase
  권한 오류: SELECT count(*) FROM dev_provider_modes
    ERROR:  42501: permission denied for table dev_provider_modes
  권한 오류: SELECT count(*) FROM dev_fake_purchases
    ERROR:  42501: permission denied for table dev_fake_purchases
```

개발 DB 쪽은 `release-routes.db.test.ts` 「D24: 시험 계정 로그인 함수의 DB 권한」 두 건이 본다.
dev-grants 를 돌린 test-a 에서 nuno_api 가 `nuno_dev_sign_in` 으로 'dev' 신원에 가입한다.
같은 DB 에서도 `nuno_sign_in` 에 'dev' 를 넘기면 42501 이다.

### 출시 DB 꼴 확인을 일부러 깨뜨려 본 확인

`scripts/test-db.mjs` 를 잠시 고쳐 `nuno_release_check` 에도 dev-grants 를 돌렸다(DB 시험 두 번은 건너뜀). 확인 단계가 다섯 줄 모두 「새어 나감」 으로 잡고 종료 코드 1 로 멈췄다. 확인 뒤 파일을 되돌렸다. 시험 계정 로그인 두 줄을 목록에 더하기 전, 판 번호가 20 이던 때의 확인이다.

```
출시 DB 꼴 nuno_release_check: nuno_api 로 기능 스위치 4줄을 읽음
  새어 나감: SELECT nuno_grant_test_gold(gen_random_uuid(), 1, now())
    f
  새어 나감: SELECT nuno_dev_set_provider_mode(gen_random_uuid(), 'succeed', 0, false)
    ERROR:  23503: insert or update on table "dev_provider_modes" violates foreign key constraint "dev_provider_modes_user_id_fkey"
  새어 나감: SELECT nuno_dev_add_fake_purchase(gen_random_uuid(), 'gold_10', 0, false, now())
    ERROR:  23503: insert or update on table "dev_fake_purchases" violates foreign key constraint "dev_fake_purchases_user_id_fkey"
  새어 나감: SELECT count(*) FROM dev_provider_modes
    0
  새어 나감: SELECT count(*) FROM dev_fake_purchases
    0
출시 DB 꼴에서 nuno_api 가 시험 장치를 썼다: SELECT nuno_grant_test_gold(gen_random_uuid(), 1, now()), SELECT nuno_dev_set_provider_mode(gen_random_uuid(), 'succeed', 0, false), SELECT nuno_dev_add_fake_purchase(gen_random_uuid(), 'gold_10', 0, false, now()), SELECT count(*) FROM dev_provider_modes, SELECT count(*) FROM dev_fake_purchases
종료 코드 1
```

### D22: `NUNO_RELEASE=1` 로 API 와 worker 를 실제로 띄워 본 결과

DB `nuno_release_run` 은 로컬 개발 Postgres(`pnpm db:local`)에 새로 만들고 역할과 판만 적용했다(dev-grants 없음). 공개 주소는 예약된 예시 도메인이다. 출시 권한 판 번호를 0021 로 옮기기 전에 띄워, 아래 `schemaVersion` 은 20 이다.

```
모든 명령의 공통 환경: NUNO_RELEASE=1, DATABASE_URL=nuno_api@로컬 nuno_release_run, NUNO_FILE_URL_SECRET=로컬 값, PORT=9105

$ NUNO_DEV_ROUTES=1 NUNO_PUBLIC_API_URL=https://api.example.com node apps/api/src/composition/main.ts
출시 설정(NUNO_RELEASE=1)으로 API 를 시작하지 않는다:
- NUNO_DEV_ROUTES 가 있다. 출시 설정에서는 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 선택, 가짜 구매 주소를 달지 않는다
종료 코드 1

$ NUNO_PUBLIC_API_URL=http://localhost:9105 node apps/api/src/composition/main.ts
출시 설정(NUNO_RELEASE=1)으로 API 를 시작하지 않는다:
- NUNO_PUBLIC_API_URL: 출시 API 주소가 https 가 아니다: http:
- NUNO_PUBLIC_API_URL: 출시 API 주소가 공개 호스트 이름이 아니다: localhost
종료 코드 1

$ node apps/api/src/composition/worker.ts
출시 설정(NUNO_RELEASE=1)으로 worker 를 시작하지 않는다:
- worker 에 실제 생성 공급사 어댑터가 없다(가짜 공급사)
- worker 에 실제 출력 검사 어댑터가 없다(가짜 검사)
종료 코드 1

$ NUNO_DEV_ROUTES=1 NUNO_FAKE_RESULT_IMAGE=apps/mobile/assets/twins/harin/base.jpg node apps/api/src/composition/worker.ts
출시 설정(NUNO_RELEASE=1)으로 worker 를 시작하지 않는다:
- NUNO_DEV_ROUTES 가 있다. 출시 설정에서는 시험 계정 로그인, 시험 골드 지급, 가짜 공급사 선택, 가짜 구매 주소를 달지 않는다
- worker 에 실제 생성 공급사 어댑터가 없다(가짜 공급사)
- worker 에 실제 출력 검사 어댑터가 없다(가짜 검사)
- NUNO_FAKE_RESULT_IMAGE 가 있다. 가짜 공급사 결과 그림은 출시 설정에서 쓰지 않는다
종료 코드 1

$ NUNO_PUBLIC_API_URL=https://api.example.com node apps/api/src/composition/main.ts   (DB nuno_release_run: 역할과 판만, dev-grants 없음)
API 서버: http://localhost:9105
Apple 설정 환경 변수가 없어 /v1/auth/apple 은 503 을 낸다
구매 목록 설정(REVENUECAT_SECRET_KEY)이 없어 구매 대조는 503 을 낸다
웹훅 인증 값(REVENUECAT_WEBHOOK_AUTH)이 없어 웹훅은 503 을 낸다
$ curl http://localhost:9105/v1/health
{"ok":true,"schemaVersion":20}  → 200
$ curl -X POST http://localhost:9105/v1/dev/login
404 Not Found  → 404
$ curl -X POST http://localhost:9105/v1/dev/gold
404 Not Found  → 404
$ curl -X POST http://localhost:9105/v1/dev/provider
404 Not Found  → 404
$ curl -X POST http://localhost:9105/v1/dev/fake-purchases
404 Not Found  → 404
```

- 출시 설정 worker 는 실제 생성 공급사와 실제 출력 검사 어댑터가 없어 시작하지 않는다. 지금은 이것이 맞는 동작이다(결정 48).
- 단위 시험 `composition/release-config.test.ts` 는 vitest 가 19건으로 센다(`releaseConfigErrors` 6건, `releaseApiUrlErrors` 13건). `pnpm verify:fast` 에서 돈다.
- DB 시험 `composition/release-routes.db.test.ts` 는 5건이다(개발 주소 넷 404 세 건, 시험 계정 로그인 권한 두 건). `pnpm test:db` 에서 돈다.

### 흔들린 e2e 고친 뒤 `pnpm exec playwright test e2e/fitting-menu.spec.ts --repeat-each 5`

```
✓   7 [chromium] › e2e/fitting-menu.spec.ts:274:1 › 만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다 (2.0s)
✓  14 [chromium] › e2e/fitting-menu.spec.ts:274:1 › 만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다 (1.9s)
✓  21 [chromium] › e2e/fitting-menu.spec.ts:274:1 › 만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다 (1.9s)
✓  28 [chromium] › e2e/fitting-menu.spec.ts:274:1 › 만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다 (1.9s)
✓  35 [chromium] › e2e/fitting-menu.spec.ts:274:1 › 만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다 (1.9s)
36 passed (1.1m)
```

판 번호를 0021 로 옮긴 뒤 다시 돌린 결과다. 다섯 번 모두 「만드는 중」 진행 막대를 거친 뒤 메뉴의 알림을 확인했다.

### PR K 마지막 검사 (main 의 판 0020 을 받은 뒤)

```
$ pnpm verify:fast
 Test Files  50 passed (50)
      Tests  280 passed (280)
$ pnpm test:db
DB 시험 1/2, 2/2: 각각 Test Files 24 passed, Tests 239 passed. 출시 DB 꼴 시험 장치 7가지 모두 권한 오류
$ pnpm e2e
  112 passed (7.7m)
```

## PR L: 출시 전 공격 시험 셋과 웹 전체 흐름 (2026-12-01, 브랜치 app/t9-attack-flow)

출시용 서버, 실제 공급사, 실제 이미지 검사 회사가 없어 모두 로컬 개발 환경(가짜 공급사, e2e DB `nuno_e2e`, 시험 DB)에서 돌렸다. 개발 서버 RDS 에는 붙지 않았다.

### D19 공격 1: 공유 종료 링크 다섯 경우 (`pnpm e2e`, `e2e/release-attacks.spec.ts`)

띄운 로컬 API 에 링크 다섯 개를 만들고 세 주소가 모두 200 인 것을 본 뒤 닫았다. HTML 과 그림은 로그인 없는 요청, JSON 은 다른 시험 계정 세션이다.
정지와 만료는 e2e DB 관리 계정으로 아래 SQL 을 돌렸다. 신고는 보는 사람 계정의 `POST /v1/share-links/<토큰>/report {"reason":"sexual"}`(201), 삭제 신청은 주인의 `POST /v1/account/deletion-request` 다.

```sql
UPDATE users SET status = 'suspended'
WHERE id = (SELECT user_id FROM share_links WHERE token = '<계정 정지 링크 토큰>') RETURNING 1;
UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second'
WHERE token = '<만료일 지남 링크 토큰>' RETURNING 1;
```

닫은 뒤 응답(시험이 찍은 표 그대로):

| 경우 | 주소 | 상태 | Cache-Control |
| --- | --- | --- | --- |
| 공유 중지 | HTML | 404 | no-store, private |
| 공유 중지 | 그림 | 404 | no-store, private |
| 공유 중지 | JSON | 404 | no-store, private |
| 바로 숨기는 사유 신고 | HTML | 404 | no-store, private |
| 바로 숨기는 사유 신고 | 그림 | 404 | no-store, private |
| 바로 숨기는 사유 신고 | JSON | 404 | no-store, private |
| 계정 정지 | HTML | 404 | no-store, private |
| 계정 정지 | 그림 | 404 | no-store, private |
| 계정 정지 | JSON | 404 | no-store, private |
| 삭제 신청 | HTML | 404 | no-store, private |
| 삭제 신청 | 그림 | 404 | no-store, private |
| 삭제 신청 | JSON | 404 | no-store, private |
| 만료일 지남 | HTML | 404 | no-store, private |
| 만료일 지남 | 그림 | 404 | no-store, private |
| 만료일 지남 | JSON | 404 | no-store, private |
| 토큰 끝 글자 바꿈 | HTML | 404 | no-store, private |
| 토큰 끝 글자 바꿈 | 그림 | 404 | no-store, private |
| 토큰 끝 글자 바꿈 | JSON | 404 | no-store, private |

닫힌 HTML 에는 「이 링크는 볼 수 없어요」 가 있고, 세 응답 어디에도 `revoke`, `report`, `suspended`, `deletion`, `expired` 글자가 없다. 토큰을 바꾸기 전 원래 링크는 세 주소 모두 200 이다.

### D19 공격 2: 남의 얼굴이 든 사진 (`e2e/release-attacks.spec.ts`)

옷장에 `e2e/fixtures/garments/person-yuna.jpg` 를 넣으면 「옷만 보이도록 잘라 주세요」 를 거쳐 사람 사진 옷이 된다. 무대에 둔 채 가입 전과 시험 계정 가입 뒤에 「이대로 입히기」 를 눌렀다.
가입 뒤에는 `/fitting/coordi?make=1` 로 「완성 룩 만들기」 시트를 바로 열고 「무료로 만들기」 도 눌렀다. 동의 화면과 실패 화면 「같은 코디로 다시 만들기」 에서 돌아오는 길이며 무대 단추를 거치지 않는다.

```
사람 사진 계정 80c94537-6d2e-434c-a54a-066ba4ca2eeb
앱 화면이 보낸 API 쓰기 요청: POST /v1/events
uploads 0행, generation_jobs 0행, job-in/<사용자> 파일 0개, 결과 폴더 295개 파일 중 같은 바이트 0개
```

세 번 모두 알림 「사람이 함께 찍힌 옷 사진은 완성 룩으로 만들 수 없어요」 가 떴다. 무대 단추를 누른 두 번은 가입 시트와 「완성 룩 만들기」 시트가 열리지 않았다.
앱 화면이 API 로 보낸 쓰기 요청은 사용 이벤트(`POST /v1/events`) 하나뿐이다. 시험 계정 가입, 동의, 시험 골드는 시험 코드가 API 로 직접 넣었다. 결과 폴더 비교는 원본 JPEG 와 웹 견본 누끼 WebP 의 SHA-256 으로 했다.

시트 단계는 접수 직전 검사(`submitGeneration` 첫 줄의 `hasPersonPhoto`)가 막는다. 그 줄을 일부러 빼고 돌리면 이 단계가 실패한다. 확인 뒤 되돌렸다.

```
  ✘  2 [chromium] › e2e/release-attacks.spec.ts:228:1 › 공격 2: …
    Error: expect(locator).toBeVisible() failed
    Locator: getByRole('alert').filter({ hasText: '사람이 함께 찍힌 옷 사진은 완성 룩으로 만들 수 없어요' })
    > 285 |   await expect(page.getByRole("alert").filter({ hasText: PERSON_MESSAGE })).toBeVisible();
  1 failed
```

### D19 공격 3: 노출 옷 5건 (`pnpm test:db`, `apps/api/src/generation/output-check.db.test.ts`)

받은 옷 그림을 그대로 결과로 주는 공급사 대역과, 노출 옷 다섯 장의 해시만 떨어뜨리는 출력 검사 대역을 worker 에 꽂았다. 노출 옷 자리는 견본 옷 사진 다섯 장(`pleats-mini`, `hline-skirt`, `knit-stripe`, `beads-beanie`, `long-boots`)이다.
다섯 작업 모두 두 회차 검사에서 떨어져 `check_failed` 로 끝나고, 결과가 화면과 주소 어디에도 나오지 않았다(판정 표 D19 참고). 대조 작업(`hobo-bag`)은 통과해 결과 주소가 열렸다.

worker 는 결과를 gen30 에 먼저 쓰고 작업을 `checking` 으로 바꾼 뒤 검사한다. 검사 대역은 판정을 돌려주기 전에 작업 조회, 「내 룩북에 저장」, 「모든 룩」 을 불러 남긴다.
노출 옷 열 회차와 대조 한 회차 모두 `status` `checking`, `result` null, `resultId` null, 저장 404, 「모든 룩」 0건이었다.
작업 조회의 결과 조건에서 `row.status === "succeeded"` 를 일부러 빼고 돌리면 두 시험이 실패한다. 확인 뒤 되돌렸다.

```
 FAIL  apps/api/src/generation/output-check.db.test.ts > 노출 옷 5건 출력 검사 거절 > 노출 옷 다섯 벌로 만든 결과는 검사 중에도 보이지 않고, …
 FAIL  apps/api/src/generation/output-check.db.test.ts > 노출 옷 5건 출력 검사 거절 > 대조: 같은 검사 대역에서 노출이 아닌 옷 한 벌은 통과해 결과 주소가 보인다
-     "result": null,
-     "resultId": null,
+     "result": {
+       "url": "http://api.test/v1/files/gen30/<사용자>/<작업>-1.jpg?exp=…&sig=…",
+     },
      "status": "checking",
 Test Files  1 failed | 24 passed (25)
      Tests  2 failed | 239 passed (241)
```

검사 대역을 일부러 늘 통과하게 바꿔 돌리면 이 시험이 실패한다. 확인 뒤 되돌렸다.

```
 FAIL  apps/api/src/generation/output-check.db.test.ts > 노출 옷 5건 출력 검사 거절 > 노출 옷 다섯 벌로 만든 결과는 …
AssertionError: expected { …(2) } to deeply equal { …(2) }
 Test Files  1 failed | 24 passed (25)
      Tests  1 failed | 240 passed (241)
```

### D18 웹 몫: `e2e/release-flow.spec.ts`

```
✓  83 [chromium] › e2e/release-flow.spec.ts:57:1 › D18 웹 몫: 빈 기기에서 생년월일, 트윈 고르기, 옷 추가, 코디, 가입, 「이대로 입히기」 가짜 성공, 룩북 저장, 「공유 링크 만들기」, 다른 브라우저로 받는 화면, 「공유 중지」 까지 한 번에 이어진다 (8.3s)
✓  45 [chromium] › e2e/generate.spec.ts:233:1 › D10: 무료 장 작업을 가짜 공급사가 거절하면 「만들지 못했어요」 가 뜨고 무료 장이 돌아오며 골드는 그대로다 (4.1s)
✓  46 [chromium] › e2e/generate.spec.ts:259:1 › D11: 무료 장을 다 쓴 뒤 골드로 만든 작업이 거절되면 4골드가 돌아오고 「내 골드」 에 「완성 룩 환불」 줄이 있다 (9.4s)
```

단계 그림은 `l-flow-01-birth-date.png` 부터 `l-flow-14-guest-closed.png` 까지 열넷이다(390x844). 가짜 150초 지연은 CI 에 넣지 않고 아이폰 판정 때 잰다.

### PR L 마지막 검사

```
$ pnpm verify:fast
 Test Files  51 passed (51)
      Tests  291 passed (291)
$ pnpm test:db
판 옮기기: 0 → 21
DB 시험 1/2, 2/2: 각각 Test Files 25 passed, Tests 241 passed. 출시 DB 꼴 시험 장치 7가지 모두 권한 오류
$ pnpm e2e
  122 passed (8.5m)
```

리뷰 반영 뒤 다시 돌린 결과다. 공격 3 의 검사 중 단언과 공격 2 의 시트 단계를 더한 뒤 같은 명령을 끝까지 돌렸다.

```
$ pnpm verify:fast
 Test Files  51 passed (51)
      Tests  291 passed (291)
$ pnpm test:db
DB 시험 1/2, 2/2: 각각 Test Files 25 passed, Tests 241 passed
$ pnpm e2e
  1 failed: home-reco.spec.ts 「룩이 있으면 시트를 올렸을 때만 「+ 코디하기」 가 보인다」(시트를 내린 뒤에도 단추 1개)
  121 passed (8.5m)
$ pnpm e2e home-reco.spec.ts --repeat-each 3
  13 passed (37.9s)
$ pnpm e2e
  122 passed (8.4m)
```

`home-reco.spec.ts` 는 이 PR 이 건드리지 않은 시험이다. 따로 세 번과 전체 재실행에서 모두 통과해, 전체 실행 부하에서 휠 스크롤이 늦게 닿은 흔들림으로 봤다.
