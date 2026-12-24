# NUNO

옷 사진을 넣고 고른 트윈에 겹쳐 입혀 보는 Expo 모바일 앱과, 그 업무 로직 패키지를 담은 pnpm 모노레포다.

## 명령

| 명령 | 하는 일 |
| --- | --- |
| `pnpm install` | 의존성을 설치한다. Node 판은 `.nvmrc`, pnpm 판은 `packageManager` 를 따른다 |
| `pnpm verify:fast` | 타입 검사, 린트, 경계 검사, 패키지 모양 검사, 단위 시험, 룰 색인 검사를 차례로 돈다 |
| `pnpm verify` | CI 필수 검사 `verify` 가 도는 검사. `verify:fast` 뒤에 `test:db` 와 핵심 e2e(`e2e:ci`, 목록 `e2e/ci-specs.txt`)를 돈다 |
| `pnpm verify:full` | `verify` 의 e2e 를 전체 e2e 로 바꿔 돈다. 화면을 크게 바꾼 PR 과 출시 전에 로컬에서 돈다 |
| `pnpm test:db` | 시험용 Postgres 둘을 띄워 한쪽에 판과 시험 장치 권한(`db/dev-grants.sql`)을 적용해 DB 시험을 돌고, 덤프 복원본으로 한 번 더 돈다. 끝으로 dev-grants 없이 판만 적용한 출시 DB 꼴에서 시험 장치가 권한 오류인지 본다. Docker 가 켜져 있어야 한다 |
| `pnpm db:local` | 로컬 개발 DB 를 띄우고 서버 역할, 판, 시험 장치 권한을 적용한다. 판 옮기기만 따로 돌린 개발 DB 는 `pnpm --filter api dev-grants` 를 이어서 돌린다 |
| `pnpm api:dev` | 로컬 Postgres 에 `nuno_dev` DB 가 없으면 만들고 개발 전용 주소를 켠 API 를 http://localhost:8787 에 띄운다 |
| `pnpm api:rds` | 개발 서버 DB(AWS RDS, DB `nuno`)에 판과 시험 장치 권한을 적용하고 API 와 worker 를 8787 에 띄운다. 주소와 비밀번호는 저장소 밖 `~/.config/nuno/rds.env` |
| `pnpm web` | Expo 웹을 http://localhost:8090 에 띄운다. Claude 브라우저 창은 `.claude/launch.json` 의 `mobile-web` |
| `pnpm e2e` | Playwright 로 Expo 웹을 열어 `e2e/*.spec.ts` 를 모두 돈다. 바꾼 화면의 시험 파일은 PR 전에 로컬에서 따로 돈다 |
| `pnpm new:context <이름>` | `packages/<이름>` 에 domain, application, 공개 면 틀을 만든다 |

## 무엇을 바꾸려면 어디를 고치나

| 바꾸려는 것 | 고칠 곳 |
| --- | --- |
| 프리셋 트윈 여섯, 트윈 꾸미기 계산 | `packages/twin` |
| 트윈 그림(Skia 그물 그리기), 웹 `canvaskit.wasm` 복사 | `apps/mobile/src/ui/twin-figure*.tsx`, `apps/mobile/scripts/copy-canvaskit.mjs` |
| 레깅스 같은 옷을 트윈 다리 폭에 맞추기 | 규칙 `packages/wardrobe` 의 `leg-fit.ts`, 다리 윤곽을 뽑는 도구 `assets-source/tools/leg-outline`(트윈 사진이나 헤어 칸을 더하면 다시 돌린다) |
| 얼굴 확대 화면의 얼굴 둘레 초해상도 그림(얼굴 확대용 그림)과 만드는 도구 | 도구 `assets-source/tools/face-detail`, 자른 자리 `apps/mobile/assets/twins/face-detail.json`, 그리기 `twin-figure-canvas.tsx` |
| 홈 무대의 기본 코디 그림(`outfit.webp`)과 만드는 도구 | 원본 누끼 `assets-source/twins/**/home-outfit.png`, 도구 `assets-source/tools/home-outfit` |
| 헤어, 메이크업 샘플 목록과 트윈 기본 머리 / 헤어 칸 그림 켜기 | `packages/twin` 의 `twin-style.ts` / `apps/mobile/src/ui/twin-assets.ts` 의 `TWIN_HAIR_ASSETS` |
| 앱 아이콘, 안드로이드 적응형 아이콘, 웹 파비콘. SVG 원본을 고친 뒤 PNG 를 다시 굽는다 | `assets-source/brand/*.svg`, `apps/mobile/assets/brand/`, `apps/mobile/app.json` |
| 생년월일, 좋아하는 스타일, 온보딩과 처음 둘러보기 상태 | `packages/profile`: T2 에서 new:context 로 만든다 |
| 옷 정보, 옷장 두 칸 「내 옷」 `mine` 과 「담은 옷」 `wanted` | `packages/wardrobe`: T3 에서 new:context 로 만든다 |
| 겹쳐 입히기 순서, 「내 코디」, 최근 입혀 본 코디 | `packages/outfit`: T4 에서 new:context 로 만든다 |
| 룩북과 룩, 입은 옷 사본 | `packages/lookbook`: T5 에서 new:context 로 만든다 |
| 홈 화면 룩(룩북에서 골라 홈 무대에 보이는 룩)과 그 누끼 | 규칙과 글자 `packages/lookbook` 의 `home-look.ts`, 잇기 `apps/mobile/src/composition/lookbook.ts`, 누끼 `apps/mobile/src/adapters/look-cutout.ts` |
| 「이대로 입히기」 화면 글자, 접수 거절 판정, 기기 생성 요청 표, 알림 문구와 읽은 알림 표 | `packages/generation`: T7 에서 new:context 로 만들었다 |
| 「이대로 입히기」 트윈 판 번호 정하기, 꾸민 정면 사진 올리기 | 규칙 `packages/generation` `twin-reference.ts`, 해시 재료 `packages/twin`, 연결 `apps/mobile/src/composition/generation.ts` |
| 남의 프로필, 팔로우, 팔로워 목록 문구와 수 글자, 남의 룩 입혀 보기 문구 | 규칙 `packages/social`(T18 에서 new:context 로 만들었다), 잇기 `apps/mobile/src/composition/social.ts`, 서버 `apps/api/src/social`. 프로필 차단은 `apps/api/src/safety/block-routes.ts` |
| 소셜 알림 문구와 칩, 서버 알림 표와 트리거, 두 알림 목록 합치기 | 규칙 `packages/social` 의 `notification.ts`, 서버 판 `0038_social_notifications.sql` 과 `apps/api/src/social/notification-routes.ts`, 합치기 `apps/mobile/src/composition/notifications.ts` |
| 홈 피드, 게시물 올리기와 상세, 댓글의 문구와 글, 태그 규칙 | 규칙 `packages/feed`(T19 에서 new:context 로 만들었다), 잇기 `apps/mobile/src/composition/feed.ts`, 서버 `apps/api/src/feed` 와 판 `0034_feed_posts.sql` |
| 골드 원장, 묶음 | `apps/api/src/gold`(서버 업무 코드 자리, ADR 0002) |
| 트윈 마켓 상품과 값, 구매 / 장바구니 규칙과 화면 문구 | 서버 `apps/api/src/market` 와 판 `0031_market.sql` / `packages/market`, 잇기 `apps/mobile/src/composition/market.ts` |
| 하단 탭 「탐색」(추천, 코디, 유저)과 탐색 검색, 최근 검색 기기 표 | 서버 `apps/api/src/explore` 와 판 `0035_explore.sql`, 규칙 `packages/feed` 의 `explore.ts` 와 `packages/social` 의 `user-find.ts`, 잇기 `apps/mobile/src/composition/explore.ts` |
| 「검색」 맞춤 규칙, 「유사 상품」 점수 | 규칙은 `packages/wardrobe`, `packages/outfit`, `packages/lookbook` 도메인, 잇기는 `apps/mobile/src/composition/search.ts` |
| 옷장 칸 상한과 「옷장 칸 추가」 | 문구와 자리 검사 `packages/wardrobe`, 주소 `apps/api/src/gold`, 시트 `apps/mobile/src/ui/closet-slot-sheets.tsx` |
| 실제 생성 공급사 목록과 어댑터, 모델 바꿔 끼우기와 기본 모델(같은 공급사 첫 줄), 설정 「생성 공급사」 | 목록 `apps/api/src/generation/provider-catalog.ts`, 어댑터 `apps/api/src/adapters/*-provider.ts`, 열기 `composition/providers.ts`, 시트 `apps/mobile/src/ui/test-provider-sheet.tsx` |
| 「이대로 입히기」 겹침 지시문, 무대 그림을 함께 보내는 지시문, 서버에 옮긴 견본 옷 값 | `apps/api/src/generation/try-on-prompt.ts`, `try-on-layout-prompt.ts`, `try-on-samples.ts`. 입력 목록 자리와 순위는 `apps/mobile/src/ui/use-generate-flow.tsx` |
| 「옷 조정」 「착용 방식」 칩과 서버 착용 방식 문장 | 칩과 읽기 규칙 `packages/outfit` 의 `wear-style.ts`, 칩 줄 `apps/mobile/app/outfit-adjust.tsx`, 문장 `try-on-prompt.ts` 의 `WEAR_STYLE_LINES` |
| 충전, 구매 대조, 웹훅 | `apps/api/src/purchase`. RevenueCat 은 `adapters/revenuecat.ts`, 개발 가짜는 `adapters/fake-purchase-source.ts` |
| 가입, 동의, 계정 삭제 | `apps/api/src/account`(서버 업무 코드 자리, ADR 0002) |
| 약관 주소, 운영자 메일, 사업자 정보 빌드 값과 개발 시험 값 | `apps/mobile/src/adapters/legal-info.ts` |
| 신고, 차단 서버 | `apps/api/src/safety`(ADR 0002). 신고는 `report-routes.ts`, 신고 밀림 예약 단계는 `worker.ts`, 차단은 `block-routes.ts` |
| 운영자 알림 | 포트 `apps/api/src/safety/ports.ts`, 로그 어댑터와 시험 짝 `adapters/operator-alert.ts` |
| 기능 스위치 바꾸기(운영 명령) | `apps/api/src/composition/ops.ts`. `pnpm --filter api ops switch <키> on\|off --reason <까닭>` |
| 운영자 SQL 조회(미처리 신고 등) | `apps/api/ops/sql/`. 관리 계정으로 돌린다 |
| 「신고하기」 시트 사유 문구와 시트 상태 | `packages/safety` |
| 「계정 삭제」 화면 줄, 기기의 삭제 신청 기록 기한 판정, 로그인 결과 알림 | `packages/safety` 의 `account-deletion.ts` |
| 기기 DB 초기화(「이 휴대폰에서도 삭제」) | `packages/device-db` 의 `resetDeviceDb` |
| 설정 「앱 초기화」(시험 빌드 전용) | `apps/mobile/src/composition/app-reset.ts` |
| 사용 이벤트 여덟의 꼴, 기기 `device_events` 표, 가입 뒤 올리기 | `packages/usage`. 서버 받기와 속성 검사는 `apps/api/src/usage` |
| 「공유 링크 만들기」 만료일 칸, 시트 문구, 공유 전 안내 항목과 본 시각 표, 카드 상태와 날짜 글자 | `packages/share`: T9 에서 new:context 로 만들었다. 서버는 `apps/api/src/share`, 복사는 `apps/mobile/src/adapters/clipboard.ts` |
| 찜 목록과 「찜 N」 규칙, 찜 탭 문구 / 서버 찜과 좋아요 | `packages/wishlist`, 잇기 `apps/mobile/src/composition/wishlist.ts` / `apps/api/src/wishlist`, `apps/api/src/feed/likes.ts`, 판 `0036_wishlist_likes.sql` |
| 게시물과 댓글 좋아요 바꾸기, 두 번 누르기 | `packages/feed` 의 `likes.ts`, 하트 `apps/mobile/src/ui/like-button.tsx` |
| 이번 주 챌린지 표와 운영 명령, 챌린지 카드와 「챌린지에 올리기」 | 판 `0037_weekly_challenges.sql`, 주소 `apps/api/src/feed/challenge-routes.ts`, 운영 `composition/ops.ts` / 문구 `packages/feed` `challenge.ts`, 잇기 `apps/mobile/src/composition/challenge.ts` |
| 공유 링크 서버와 받는 화면(웹 HTML, 사본 그림, 웹 신고 양식) | `apps/api/src/share`. 받는 화면은 `public-routes.ts`, `page.ts` |
| 공유 링크 서버 주소, 사본의 「AI 생성」 | `apps/api/src/share`(ADR 0002). 그림 처리 `adapters/jpeg-ai-label.ts` |
| 서버 사진 저장소(로컬 폴더, R2 비공개 버킷)와 고르는 환경 변수 | `apps/api/src/adapters/r2-result-store.ts`, `local-result-store.ts`, 고르기 `apps/api/src/composition/result-store.ts`. 시험 서버 Garage 는 `scripts/garage.mjs` |
| 시계 포트와 한국 날짜 헬퍼, ID 포트(시험용 고정 시계와 순번 ID 포함) | `packages/clock`, `packages/ids` |
| 기기 저장 판과 옮기기 단계 | 각 컨텍스트가 자기 표의 옮기기 단계를 낸다. 순서는 `apps/mobile/src/composition/migrations.ts` 한 곳(T2-1 에서 만든다) |
| 앱 화면과 라우트, 기기 SDK 어댑터, composition | `apps/mobile`. 그 폴더 `AGENTS.md` 를 따른다 |
| API 서버 라우트, 서버 DB 판 옮기기와 역할, 생성 공급사 어댑터 | `apps/api`. 그 폴더 `AGENTS.md` 를 따른다 |
| 기기 DB 포트와 옮기기 실행기 | `packages/device-db` |
| 경계 규칙(무엇이 무엇을 import 하나), 앱 기능 SDK 목록 `FEATURE_SDKS` | `.dependency-cruiser.cjs` |
| 도메인 금지 호출, 시험 린트 | `eslint.config.mjs` |
| AI 도구 호출을 막는 판정(보호 경로, `--no-verify`). 고치기 전에 기획자에게 묻는다 | `.claude/hooks/policy.mjs` |
| 패키지 계층 폴더, 시험 위치, `@nuno/*` 의존 선언 검사 | `scripts/check-packages.mjs` |
| 화면 이름과 코드 이름. 새 이름은 이 표에 먼저 더한다 | `GLOSSARY.md` |
| Task 목록, DoD 문장, Task 상태 | `docs/roadmap.md` |
| DoD 판정 | `docs/plans/plan_<TaskID>.md` 의 판정 표 |
| 되돌리기 어려운 결정 | `docs/adr/` |

## 늘 한다

- Task 는 전역 task-dod-loop 스킬로 한다. 순서는 plan 파일 → 리뷰 → 구현 → 화면 테스트 → DoD 전부 통과다.
- plan 파일은 `docs/plans/plan_<TaskID>.md` 다.
- Claude 세션은 이 저장소 폴더에서 시작한다. 다른 폴더에서 옮겨 오면 `.claude/settings.json` 훅이 실리지 않는다.
- 훅은 PATH 의 node 와 pnpm 을 쓴다. 못 찾으면 Stop 은 알리기만 하고 PreToolUse 는 도구를 모두 막는다. 그때는 사람에게 알린다.
- 컨텍스트끼리 직접 import 하지 않는다. 필요한 쪽 application 에 포트를 두고 앱 composition 이 잇는다.
- 패키지 밖으로는 `src/index.ts` 에서 이름을 하나씩 내보낸다. 시험 대역은 `src/testing/index.ts` 로만 낸다.
- 패키지 `src` 아래에는 `domain`, `application`, `testing`, `index.ts` 만 둔다.
- 패키지가 쓰는 `@nuno/*` 는 `package.json` dependencies 에 `workspace:*` 로 적는다.
- 도메인은 시각과 ID 를 인자로 받는다. 한국 날짜는 `@nuno/clock` 의 `toKstDateString` 으로만 계산한다.
- 시험의 시각은 `fixedClock` 으로만 만든다.
- 끝났다는 판정은 `pnpm verify:fast` 통과로 한다.
- 화면이나 동작에 영향이 갈 만한 작업을 했으면 관련 e2e 파일을 로컬에서 모두 통과시킨다. CI 는 기본 기능 e2e(`e2e/ci-specs.txt`)만 돈다. e2e 를 지우지 않는다.

## 먼저 묻는다

- 이미 main 에 머지된 판의 옮기기 단계를 고치거나 지울 때.
- plan 파일에 적지 않은 의존성을 들일 때. 앱 의존성은 `expo install` 로만 들인다.
- 경계 규칙이나 린트 규칙을 풀 때.
- `docs/roadmap.md` 의 DoD 문장이나 ADR 의 결정을 바꿀 때.
- plan 파일에 적고 리뷰를 거친 새 판과 새 의존성은 묻지 않고 진행한다.

## 하지 않는다

- main 에 직접 push 하지 않고, `--no-verify` 를 쓰지 않는다.
- 실패하는 시험을 skip 하거나 단언을 약하게 하지 않는다. 기대값을 실제 출력에서 베끼지 않는다.
- `export *`, `utils/`, `helpers/`, 쓰지 않는 컨텍스트 폴더를 만들지 않는다. `CLAUDE.local.md` 도 만들지 않는다.
- 공개 저장소라 비밀값, 개인 이름, PRD 원문을 넣지 않는다.
- 훅과 CI 설정(.claude/hooks, .claude/settings.json, .github)을 고치지 않는다. 고쳐야 하면 기획자에게 묻는다.

## 룰 색인

| 파일 | paths | 내용 |
| --- | --- | --- |
| `.claude/rules/domain.md` | `packages/*/src/domain/**`, `packages/*/src/application/**` | 순수 도메인, 포트, 계층별 import 범위 |
| `.claude/rules/mobile-ui.md` | `apps/mobile/**` | 화면 이름, 공개 면 import, 어댑터와 composition |
| `.claude/rules/tests.md` | `**/*.test.ts`, `**/*.test.tsx`, `e2e/**` | 시험을 두는 자리, 대역, 금지 사항 |
