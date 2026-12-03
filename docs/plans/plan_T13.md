# plan_T13: 서버 사진 저장을 Cloudflare R2(S3 호환) 비공개 버킷으로 옮기는 어댑터

> 로드맵: `docs/roadmap.md` 「T13」. 작성 2026-12-03. 상태: 완료(D8 실제 R2 확인 2026-12-03)

## 목표

API 와 worker 가 결과 사진, 꾸민 트윈 정면 사진, 생성 입력 사진, 공유 사본, 프리셋 트윈 기본 사진을 로컬 폴더 대신 R2 비공개 버킷에 두고, 앱에는 만료가 있는 서명 주소로만 보여 준다.

## 범위를 정한 근거

- 기획자 지시(2026-12-03): 「일단 다음 작업부터 구현 진행해줘」. T1~T12 가운데 키 없이 할 수 있는 Task 는 끝났다.
- 로드맵 「iOS 와 사람 확인 대기」 의 셋이 「R2 어댑터를 넣은 뒤」 를 조건으로 기다린다: T8 D10(1,000개 넘는 접두어 지우기), T9 D23(버킷별 접근 키), T10 D18(꾸민 정면 사진이 비공개 버킷 `u/` 아래에 있음).
- 서버의 저장 포트 `ResultStore`(`apps/api/src/generation/ports.ts`)는 이미 나뉘어 있고 구현은 로컬 폴더 하나다.
- R2 는 S3 API 를 따른다. 로컬과 CI 에서는 S3 호환 서버 Garage 컨테이너로 같은 요청을 시험한다. 실제 R2 버킷과 키는 기획자가 만들고, 그때 같은 시험을 실제 버킷에 다시 돈다.
- 넣지 않는 것
  - 실제 R2 버킷과 접근 키 만들기(기획자 몫, Cloudflare 계정 필요).
  - 버킷 CORS. 앱은 서버 사진을 `Image` 로만 띄우고 `fetch` 로 읽지 않는다(`apps/mobile/src` 의 `fetch` 는 API 호출, 기기 사진 blob 읽기뿐이다). 사진을 `fetch` 나 Skia 로 읽는 코드를 더할 때 함께 설정한다.
  - 공개 버킷과 CDN 주소. 모든 사진은 비공개다.
  - 로컬 폴더에 있던 파일을 R2 로 옮기는 이전 스크립트. 개발 서버와 출시용 서버에 아직 실제 사용자 사진이 없다.

## DoD

- [ ] D1 [DB] Garage 버킷에 붙인 R2 저장소로 `put`, `read`, `copy`, `remove` 를 왕복한다. 없는 키를 `read` 하면 `null` 이고, 없는 키를 `remove` 해도 오류가 없다. 키 꼴이 아닌 키(`../`, 앞의 `/`, 정해진 앞머리 밖)는 요청을 보내기 전에 거절한다. `removePrefix` 는 `/` 로 끝나지 않는 접두어와 최상위 접두어(`u/`, `gen30/`, `job-in/`, `preset/`)를 요청 전에 거절한다.
- [ ] D2 [DB] 한 사용자 접두어 `u/<사용자 ID>/` 아래 파일 2,005개를 `removePrefix` 로 지우면 0개가 남고, 다른 사용자 접두어의 파일은 그대로다(T8 D10 의 로컬 몫). 계정 삭제 확정 worker 를 R2 저장소로 돌린 DB 시험에서 그 사용자의 `u/`, `gen30/`, `job-in/` 이 모두 비어 있다.
- [ ] D3 [DB] `signedUrl` 이 준 주소를 만료 전에 `fetch` 하면 200 과 올린 바이트가 오고, 만료 시각이 지나면 거절(400 또는 403)이다. 서명을 뗀 같은 주소는 거절(400 또는 403)이다(비공개 버킷, T10 D18 의 로컬 몫). 만료는 인자 `now` 에서 10분이고, `notAfter` 가 그보다 이르면 그 시각에서 끝난다. `job-in/`, `preset/` 키와 남은 시간이 1초 안인 경우는 주소를 만들지 않고 던진다.
- [ ] D4 [DB] Garage 에 버킷 둘(개발용, 출시용 시험 이름)과 버킷마다 읽고 쓰는 키를 만든다. 개발 버킷 키로 만든 R2 저장소가 출시 버킷을 `read`, `put` 하면 거절된다(T9 D23 의 로컬 몫).
- [ ] D5 [명령] API, worker, 프리셋 사진 넣기(`seed-preset-twins`)는 `NUNO_STORAGE=r2` 와 R2 설정(주소, 버킷, 키 둘)으로 R2 저장소를 연다. 설정이 하나라도 빠지면 빠진 이름을 남기고 시작하지 않는다. `NUNO_RELEASE=1` 인데 로컬 폴더 저장소면 `releaseConfigErrors` 가 오류를 내고 시작하지 않는다.
- [ ] D6 [웹화면] 로컬 Garage 를 R2 대신 꽂아 `pnpm api:dev` 를 띄운다. 버킷에 `preset/` 여섯 장이 있다. 앱 웹에서 시험 계정으로 아래를 하고 사진이 모두 뜬다. 콘솔 오류와 실패한 사진 요청이 없다.
  - 완성 룩 화면, 「룩북 크게 보기」, 설정 「내 공유 링크」 카드의 사진 주소는 Garage 서명 주소이고 200 이다.
  - 공유 받는 화면(웹 HTML 과 앱 안 `l/[token]`)의 사진은 API `/l/<토큰>/image.jpg` 가 200 으로 주고, 공유 사본 객체는 버킷의 `u/<사용자 ID>/` 아래에 있다.
  - 「트윈 꾸미기」 로 막대를 바꿔 저장한 뒤 「이대로 입히기」 를 하면 버킷에 `u/<사용자 ID>/twin/<프리셋>/` 객체가 생기고, 그 주소를 서명 없이 열면 403 이다(T10 D18 의 로컬 몫).
- [ ] D7 [명령] `pnpm verify:fast` 와 CI 필수 검사 `verify` 가 통과한다. 로컬 폴더 저장소로 도는 기존 DB 시험과 e2e 는 그대로 통과한다.
- [x] D8 [사람] 실제 R2 버킷 둘과 버킷별 키로 D2~D4 의 시험을 다시 돈다.

## 바꿀 것

| 파일 또는 폴더 | 무엇을 | 왜 |
| --- | --- | --- |
| `apps/api/src/adapters/r2-result-store.ts` 새 파일 | `ResultStore` 의 S3 호환 구현. 서명은 `aws4fetch` 로 하고 `service: "s3"`, `region` 을 늘 밝힌다. `put`(PutObject, Content-Type), `read`(GetObject, 404 는 null), `copy`(PutObject 와 `x-amz-copy-source`), `remove`(DeleteObject), `removePrefix`(ListObjectsV2 를 이어받기 표시로 끝까지 넘기며 DeleteObjects 1,000개씩, Content-MD5 를 붙이고 응답의 `<Error>` 를 실패로 본다), `signedUrl`(쿼리 서명 GET, `X-Amz-Expires` 를 직접 넣고 서명 시각은 인자 `now`) | 포트의 둘째 구현 |
| `apps/api/src/adapters/r2-result-store.db.test.ts` 새 파일 | D1~D4 시험. Garage 에 붙고, 시험마다 새 사용자 ID 접두어를 써서 `test:db` 의 두 회차가 서로 흔들지 않는다 | 실제 S3 호환 서버로 확인 |
| `apps/api/src/account/*.db.test.ts` | 계정 삭제 확정을 R2 저장소로 한 번 더 도는 시험(D2 둘째 문장) | 쓰는 자리에서 확인 |
| `apps/api/src/generation/signed-url.ts` | `isResultKey` 와 만료 계산(`signedUrlExpiry(now, notAfter)`)을 내보내 두 어댑터가 함께 쓴다 | 키 꼴과 만료 규칙 하나 |
| `apps/api/src/composition/local-results.ts` → `result-store.ts` | `openResultStore(env, port)`. `NUNO_STORAGE` 가 `r2` 면 R2, 없거나 `local` 이면 지금 로컬 폴더. 빠진 설정 이름을 모아 던진다. `/v1/files` 의 서명 키는 로컬일 때만 돌려준다 | API, worker, 시드가 같은 함수로 연다 |
| `apps/api/src/composition/main.ts`, `worker.ts`, `seed-preset-twins.ts` | `openResultStore` 로 바꾼다 | 연결 자리 |
| `apps/api/src/composition/release-config.ts` | 출시 설정에서 로컬 폴더 저장소면 오류 | 출시 서버가 디스크에 사진을 두지 않게 |
| `docker-compose.yml`, `scripts/test-db.mjs` | Garage 서비스(판 태그와 다이제스트 고정, 설정 파일 `docker/garage.toml`)를 `test` 프로필과 개발용 `s3` 프로필에 둔다. 호스트 포트는 `NUNO_TEST_S3_PORT`, `NUNO_S3_PORT` 로 바꿀 수 있다. 시험 전에 레이아웃, 버킷 둘, 고정 시험 키 둘(로컬 전용 값)을 만들고 주소와 키를 DB 시험 환경 변수로 넘긴다 | CI 의 `test:db` 와 worktree 동시 실행 |
| `scripts/e2e-api.mjs` | `--s3` 를 주면 개발용 Garage 를 띄워 버킷과 키를 만들고 `NUNO_STORAGE=r2` 와 R2 설정을 서버, 시드에 넘긴다 | D6 의 실행 경로 |
| `apps/api/package.json` | `aws4fetch` 의존 | 결정 1 |
| `.dependency-cruiser.cjs` | `FEATURE_SDKS` 에 `aws4fetch` 를 더한다(쓰는 자리 주석) | 어댑터 밖에서 import 하지 못하게. 규칙을 조이는 변경이다 |
| 루트 `AGENTS.md`, `apps/api/AGENTS.md`, `docs/roadmap.md`, `GLOSSARY.md` | 「무엇을 바꾸려면」 표에 R2 어댑터 줄, 저장소 고르는 환경 변수 자리, T13 절과 DoD 원문, 「iOS 와 사람 확인 대기」 의 T8 D10, T9 D23, T10 D18 이 T13 판정을 가리키게 | 문서를 코드와 맞춘다 |

## 설계 결정

| 결정 | 고른 안 | 버린 안과 까닭 |
| --- | --- | --- |
| 1. S3 요청 만드는 법 | `aws4fetch` 1.0.20: 의존 없는 작은 서명 모듈. Node 내장 `fetch` 로 보내고 목록 XML 은 키와 이어받기 표시만 읽는다. Garage 에서 여섯 요청과 서명 주소, 다른 버킷 거절을 미리 확인했다 | `@aws-sdk/client-s3`: 의존이 크고, 새 판의 기본 체크섬 헤더를 R2 가 받지 않아 설정을 더 해야 한다. 서명을 직접 짜기: 틀리기 쉽다 |
| 2. 앱이 받는 사진 주소 | R2 서명 주소를 그대로 준다(직접 받기). 호스트는 R2 S3 API 주소. 만료는 지금 로컬 서명 주소와 같은 10분과 `notAfter` 규칙이라 7일 상한에 닿지 않는다. 공유 받는 화면은 지금처럼 API 가 읽어 준다(og:image 주소가 바뀌지 않아야 한다) | API 가 R2 에서 읽어 `/v1/files` 로 흘려 주기: 서버 대역폭과 메모리를 쓴다 |
| 3. 저장소 고르기 | 환경 변수 `NUNO_STORAGE`(`local` 기본, `r2`) | 키가 있으면 저절로 R2: 설정 실수를 알아채기 어렵다 |
| 4. 시험 서버 | Garage `dxflrs/garage:v2.1.0`(판 태그와 다이제스트 고정). 버킷마다 키 권한을 주는 것이 기본이고, 시험 키를 고정 값으로 넣을 수 있다 | MinIO: 공식 커뮤니티 이미지가 더 나오지 않고 `minio/minio` 를 받을 수 없었다. Chainguard MinIO 는 무료 판이 latest 태그뿐이다. 메모리 가짜 S3: 서명과 권한을 확인하지 못한다 |
| 5. 버킷 나누기 | 개발용과 출시용 버킷을 따로 두고 키도 버킷마다 따로 둔다. 한 버킷 안의 키 앞머리는 지금 그대로(`u/`, `gen30/`, `job-in/`, `preset/`) | 한 버킷에 앞머리로 환경을 나누기: 개발 키가 출시 사진을 읽을 수 있다(T9 D23) |

## subtask 와 PR

1. T13-1 R2 어댑터, 키 규칙 공유, Garage 를 `test:db` 에 더하기(D1~D4). PR 하나.
2. T13-2 저장소 고르기, 시드와 개발 실행 경로, 출시 설정 검사, 문서(D5, D7). PR 하나.
3. T13-3 웹 화면 확인과 판정 기록(D6). 마감 PR.

## 화면 테스트 시나리오

- D6: `pnpm api:dev --s3` 로 Garage 와 API, worker 를 띄우고 버킷 목록에 `preset/` 여섯 장이 있는지 본다. `pnpm web` 의 앱을 Claude 브라우저 창에서 열고 시험 계정으로 로그인한다.
  1. 피팅룸 「코디」 에서 옷을 입히고 「이대로 입히기」 를 누른다. 「완성 룩 만들기」 시트에서 「무료로 만들기」 를 누르고, 「완성 룩」 화면 사진을 본다.
  2. 「내 룩북에 저장」 을 누르고 피팅룸 「룩북」 칸의 「룩북 크게 보기」 에서 그 룩 사진을 본다.
  3. 「공유 링크 만들기」 를 누르고, 「링크를 만들기 전에 꼭 알아 두세요」 에서 「알겠어요」 를 누른 뒤 링크를 만든다. 새 탭에서 웹 받는 화면을, 앱에서 `l/[token]` 받는 화면을 연다. 설정 「내 공유 링크」 카드 사진도 본다.
  4. 홈의 「트윈 꾸미기」 에서 막대 하나를 바꿔 저장하고 다시 「이대로 입히기」 를 한다. 버킷에 `u/<사용자 ID>/twin/<프리셋>/` 객체가 생겼는지 보고, 서명 없이 열어 403 을 본다.
  - 화면마다 네트워크 요청의 사진 주소와 상태 코드, 콘솔 오류를 확인하고 `docs/plans/evidence/T13/` 에 스크린숏을 둔다.

## 위험과 되돌리는 법

- Garage 는 만료된 서명 주소에 400 을 준다. 서명을 뗀 주소에는 Garage 가 403, 실제 R2 가 400(InvalidArgument: Authorization)을 준다(D8 에서 확인). 시험은 둘 다 「400 또는 403」 으로 판정한다.
- R2 에 ListObjectsV2 와 DeleteObjects 가 Garage 와 다르게 응답하는 자리가 있을 수 있다. D8 에서 같은 시험을 실제 버킷에 돌려 확인한다.
- 되돌리기: `NUNO_STORAGE` 를 빼면 지금 로컬 폴더 저장소로 돈다.

## 구현 중 바뀐 것

- R2 어댑터는 포트에 더해 `listKeys(prefix)` 를 낸다. 시험이 버킷 안 파일 수를 세는 데 쓴다.
- 「남은 시간 1초 안」 은 초를 내린 값이 아니라 밀리초로 판정한다. 내린 값으로는 0.5초 남은 경우가 1초로 셈해졌다.
- Garage 의 「이미 만듦」 판정은 버킷 목록이 아니라 노드 배치 판으로 한다. 배치 전에는 버킷 목록이 오류다.
- 시작점 셋은 `openResultStoreOrExit` 로 연다. 설정 오류를 한 줄로 남기고 끝낸다.
- 코드 리뷰 반영: 결과 조회 라우트는 보관 기한이 1초도 남지 않은 gen30 결과를 기한이 지난 것으로 보고 주소를 주지 않는다(`hasSignableTime`). R2 서명 주소가 1초 안쪽에서 던져 조회가 500 이 되던 자리다.
- 코드 리뷰 반영: Garage 준비는 단계마다 있는지 보고 없는 것만 만든다. 중간에 끊긴 개발용 Garage 도 다음 실행이 마저 만든다.
- 코드 리뷰 반영: worktree 동시 실행 안내에 `NUNO_TEST_S3_PORT` 를 더했다.
- PR 은 계획의 셋(T13-1, T13-2, T13-3) 대신 하나로 올렸다. 코드 리뷰 반영이 어댑터, 라우트, 실행 스크립트에 함께 걸쳐 나누면 같은 파일을 두 PR 이 고친다.
- 덧붙임 compose 파일로 Postgres 를 띄우면 컨테이너가 다시 만들어져 떠 있던 8787 개발 서버가 내려갔다. 같은 명령으로 다시 띄웠다(이 Mac 의 Docker 네트워크 주소 부족 탓, 저장소 코드와 무관).

## DoD 판정

머지 커밋: 계획 ac4d8d8(PR 95), 구현 0ac0345(PR 96), 실제 R2 시험 c6497f8(PR 99).

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | `r2-result-store.db.test.ts` 「R2 저장소 왕복」 두 시험. `pnpm test:db` 두 회차 통과(각 276건) |
| D2 | 통과 | 같은 파일 「접두어 지우기」(2,005개), `account/deletion.db.test.ts` 「T13 D2」 R2 확정 시험 |
| D3 | 통과 | 같은 파일 「R2 서명 주소」 세 시험. 만료 뒤 Garage 는 400. 서명 없는 주소는 Garage 403, 실제 R2 400(D8) |
| D4 | 통과 | 같은 파일 「R2 버킷별 키」. 개발 키로 출시 버킷 읽기, 쓰기가 `r2_AccessDenied`. D8 때 출시 키로 개발 버킷도 거절되는지 더함 |
| D5 | 통과 | 명령 출력: API, worker, 시드가 빠진 R2 설정 이름을 남기고 끝남. 출시 설정과 로컬 폴더는 `releaseConfigErrors` 오류. `release-config.test.ts` 21건 |
| D6 | 통과 | `evidence/T13/d6-1-result.jpg`, `d6-2-lookbook.jpg`, `d6-3-share-web.jpg`, `d6-3-share-app.jpg`, `d6-3-share-links-card.jpg`, `d6-4-twin-key.txt`, `d6-4-result-after-twin-edit.jpg`. 사진 요청은 Garage 서명 주소 200, 받는 화면은 API `/l/<토큰>/image.jpg` 200, 콘솔 오류 없음 |
| D7 | 통과 | 로컬 `pnpm verify:fast`, `pnpm test:db` 통과. PR 96 의 CI 필수 검사 `verify`(test:db 와 e2e 포함) 통과 |
| D8 | 통과 (2026-12-03, 실제 R2) | 버킷 nuno-dev, nuno-prod 와 버킷별 Object Read & Write 키로 `pnpm test:db` 두 회차 276건 통과(`evidence/T13/d8-real-r2.txt`). 2,005개 접두어 지우기, 계정 삭제 확정의 R2 파일 지우기, 서명 주소 기한, 버킷별 키 양방향 거절이 실제 버킷에서 통과. 첫 시도의 실패 둘(2,005개 올리기 5초 초과, 서명 없는 주소에 R2 가 400)은 시험 한도와 판정 값을 맞춰 고침. Garage 로도 276건 두 회차 통과 |

## 리뷰 반영

관점 셋(DoD 와 기획 문서, S3 기술 정확성, 단순함과 경계)으로 리뷰하고, 지적마다 반증 검증을 한 번 더 돌렸다.

| 지적 | 처리 |
| --- | --- |
| 공유 받는 화면 사진은 API 가 읽어 준다. Garage 서명 주소로 판정할 수 없다 | 반영. D6 을 나눴다 |
| 프리셋 시드와 `api:dev` 가 로컬 폴더에 고정돼 D6 「이대로 입히기」 가 실패한다 | 반영. 시드와 `e2e-api.mjs` 를 바꿀 것에 더했다 |
| R2 어댑터에 옮길 키 규칙이 `isSafeKey` 하나보다 많다(결과 키만 서명, 최상위 접두어 지우기 거절, `notAfter`) | 반영. D1, D3, `signed-url.ts` 줄 |
| T10 D18 원문(꾸민 정면 사진이 `u/` 아래)을 보는 단계가 없다 | 반영. D6 넷째 단계 |
| D6 화면 이름이 GLOSSARY 와 다르고 거치는 시트 둘이 빠졌다 | 반영. 시나리오를 GLOSSARY 이름으로 다시 썼다 |
| 로드맵에 T13 절이 없다 | 반영. 계획 PR 에 T13 절을 더한다 |
| MinIO 공식 이미지를 더 받을 수 없다 | 반영. Garage 로 바꾸고 미리 띄워 확인했다 |
| aws4fetch 는 localhost 의 서비스와 지역을 짐작하지 못하고, 쿼리 서명 기본 만료가 하루다 | 반영. 서비스, 지역, `X-Amz-Expires` 를 밝힌다 |
| `aws4fetch` 를 `FEATURE_SDKS` 에 더하는 일이 없다 | 반영 |
| Garage 포트 변수와 `test:db` 두 회차 격리 | 반영. 포트 변수와 시험마다 새 사용자 접두어 |
| 버킷 CORS 와 7일 상한은 지금 코드로 답이 난다 | 반영. 범위와 결정 2 에 근거를 적고 위험에서 뺐다 |
| `test:db` 두 회차의 잔여물이 D2 판정을 흔든다 | 반증 검증에서 과장으로 판정. 시험마다 새 사용자 접두어를 쓰는 것으로 함께 막는다 |

## 코드 리뷰 반영

구현 diff 를 관점 넷(S3 동작, 보안, 시험 기반, 연결과 문서)으로 리뷰하고 지적마다 반증 검증을 돌렸다.

| 지적 | 처리 |
| --- | --- |
| R2 저장소에서 보관 기한 1초 안쪽의 결과 조회가 500 이다(두 관점에서 같은 지적) | 반영. 라우트가 `hasSignableTime` 으로 먼저 거른다. 단위 시험 `signed-url.test.ts` |
| Garage 준비가 끊기면 개발용 Garage 가 버킷 없이 남는다 | 반영. 단계별 확인. 노드 배치만 된 컨테이너에서 버킷 둘과 키 둘을 마저 만드는 것을 확인 |
| worktree 동시 `test:db` 에서 39001 이 부딪친다 | 반영. 스크립트 머리 주석과 `apps/api/AGENTS.md` 에 `NUNO_TEST_S3_PORT` 안내 |
| 출시 설정이 R2 주소와 버킷 이름은 보지 않는다 | 반증 검증에서 과장. 로컬 Garage 키는 그 컨테이너 밖에서 쓸 수 없고, 어느 버킷이 개발용인지 코드는 알 수 없다 |
| `--s3` 로 아이폰 시험 빌드를 붙이면 사진 주소가 localhost 다(두 관점) | 반증 검증에서 과장. `--s3` 는 웹 확인용이라고 스크립트 주석에 적혀 있다 |
