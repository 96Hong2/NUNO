# plan_T16: 출시 범위 스위치, 설정 「사용법 다시 보기」, 액세서리 착용 위치

> 작성 2026-12-05, 상태: 구현과 판정 끝(리뷰 반영)

## 목표

서버 기능 스위치 하나로 앱의 1차 출시와 2차 출시 화면을 나눈다.
설정 「사용법 다시 보기」 로 처음 둘러보기를 다시 연다.
2차 출시 범위에서는 액세서리를 넣을 때 착용 위치(머리, 목, 손, 다리)를 고르고, 코디 무대가 그 자리에 그린다.

## 기획자 지시 원문

「일단 로드맵에서 다음 작업들 해줘. 지금 홈 피팅룸 마이밖에 없는데, 다른 중요 기능들 추가해줘. 키가 반드시 필요한 기능 외에 기능들 얼른 만들어줘.」

## 착수 실측

출시 범위
- 서버 `feature_switches`(판 0001)는 `key`, `enabled` 만 `nuno_api` 가 읽는다. 새 키는 판마다 `INSERT ... enabled false` 로 더해 왔다(판 0010, 0012, 0022).
- `GET /v1/feature-switches`(`apps/api/src/app.ts`)는 로그인 없이 모든 키의 이름과 켜짐을 준다. 새 키는 서버 코드를 고치지 않아도 응답에 든다.
- 로컬 개발 DB(`pnpm api:dev`)와 e2e DB 는 `scripts/e2e-api.mjs` 의 시험용 준비 `UPDATE feature_switches ... WHERE key IN (...)` 가 켠다. 개발 서버 RDS(`--remote`)는 「스위치는 그 DB 운영자가 정한다」 로 닿지 않는다.
- `apps/api/db/dev-grants.sql` 은 시험 장치 GRANT 만 담는다. `api:rds` 가 돌 때마다 다시 적용된다.
- 운영 명령 `pnpm --filter api ops switch <키> on|off --reason <까닭>` 이 `nuno_ops_set_switch` 로 스위치를 바꾸고 기록을 남긴다.
- 앱 `apps/mobile/src/composition/account.ts` 의 `loadSwitches` 가 `/v1/feature-switches` 를 8초 한도로 읽는다. 읽지 못하면 모든 값을 거짓으로 두고 `switchesUnread` 로 알린다. 서버 주소가 없는 빌드는 부르지 않는다(`hasApiServer`).
- 앱에는 2차 출시 화면을 가르는 자리가 아직 없다. 주석으로만 「2차 출시에 연다」 가 있다(`add-garment-sheet.tsx`, `home-reco-strip.tsx`).
- 와이어프레임 v33 「데모 설정」 의 「기능 범위」 는 `scope: 'first' | 'wide'` 이고 기본은 1차 출시다. 1차 출시에서 2차 화면 요소를 숨긴다. 실제 앱에는 데모 설정 화면이 없다.
- `GLOSSARY.md` 에 「1차 출시, 2차 출시」(코드 이름 없음) 줄이 있다.

사용법 다시 보기
- `packages/profile` 의 `profile.tour_seen` 은 `markTourSeen` 으로 1 이 되기만 한다. 되돌리는 유스케이스가 없다.
- 홈(`app/(tabs)/home.tsx`)은 `focused && !profile.tourSeen && 룩 목록을 읽음` 일 때 `FirstTour` 를 연다. 온보딩에서 룩을 저장했으면 `lead` 로 「첫 코디를 룩북에 저장했어요」 장을 앞에 붙인다.
- `FirstTour`(`src/ui/first-tour.tsx`)는 보던 장을 `useState(0)` 으로 든다. 닫혀도 컴포넌트가 남아 있으면 마지막 장 번호가 그대로 남는다.
- 설정(`app/settings.tsx`)은 로그인했을 때와 하지 않았을 때 두 갈래로 그린다. 공통 부품은 `LegalSection` 이다.
- PRD v12 「18 공유 링크와 설정」: 「사용법 다시 보기」 를 누르면 처음 둘러보기가 첫 장부터 다시 열린다.

액세서리 착용 위치
- `packages/outfit` 에 `OutfitSlot`(legwear, shoes, bottom, top, outer, bag, hands, neck, head)과 `slotOf(category, accessorySlot?)` 가 있다. 액세서리 자리를 모르면 머리다.
- 기기 표 `outfit_items` 에 `slot` 칸이 이미 있다. 저장한 코디는 자리를 그대로 남긴다.
- 무대 그림(`src/ui/coordi-stage.tsx`, `stage-preview-drawing.tsx`)은 `piece.slot` 으로 `garmentFrame`, `slotBox` 를 부른다. `stage-layout.ts` 의 `accessoryBox` 가 목, 손, 다리 상자를 이미 잡는다.
- 무대 그림 판정 `src/ui/stage-config.ts` 의 `drawnOnStage` 는 옷장 액세서리(`acc` 이고 `garment`)를 늘 그리지 않는다. `coordi-stage.tsx`, `stage-preview-drawing.tsx`, `outfit-adjust.tsx`, `coordi.tsx`(안내 알림 `hiddenPieces`)가 쓴다. e2e `ux1.spec.ts` U27 이 이 동작(「미리보기에 안 보여요」)을 단언한다.
- 「치수 수정」(`fit.tsx` 의 `edit` 모드)은 저장된 옷에서 form 을 다시 만들고 `slotOf(form.category)` 상자로 placement 를 저장한다.
- `app/generate/[jobId].tsx` 의 `pieceOf` 는 서버 입력 목록 `ManifestGarment`(자리 값 없음)만 받는다. 같은 화면이 옷장 옷 목록(`buildCatalog`)을 따로 읽는다.
- 옷장 옷을 무대 옷으로 바꾸는 자리 넷이 모두 `slotOf(garment.category)` 로 자리를 버린다: `composition/outfit.ts` 의 `wearGarment`, 키 목록으로 입히기, `ui/coordi-catalog.ts` 의 `buildCatalog`, `app/generate/[jobId].tsx` 의 `pieceOf`.
- 옷장 기기 표 `garments`(wardrobe 판 3)에는 자리 칸이 없다. 기기 판 순서는 `composition/migrations.ts` 이고 마지막이 판 15 다.
- 손보던 옷 초안 `garment_drafts.form` 은 JSON 글자다. 칸을 더해도 표를 바꿀 필요가 없다. 읽을 때 `readForm` 이 모르는 값을 기본값으로 바꾼다.
- 옷 넣기 3 / 4(`app/garment/new/info.tsx`)는 종류 칩, 가진 옷인지, 색, 계절, 이름을 받는다. 4 / 4(`fit.tsx`)는 `slotBox(form.category, slotOf(form.category))` 로 트윈 사진 위 기준 상자를 잡는다.
- e2e 는 `page.route("**/v1/feature-switches")` 로 스위치 응답을 바꾸거나 끊는다(`fitting-menu.spec.ts`, `coordi-ux6.spec.ts`).

## 결정

- 결정 1. 출시 범위 스위치 키는 `release_scope_2` 다. 켜면 2차 출시 범위, 끄면 1차 출시 범위다.
  - 새 판 `0029_release_scope_switch.sql` 이 `enabled false` 로 행을 더한다. 출시 DB 는 꺼진 채 시작한다.
  - 로컬 개발 DB 와 e2e DB 는 `scripts/e2e-api.mjs` 시험용 준비의 켜는 키 목록에 더해 켠다.
  - DB 시험 DB 는 판 기본값(꺼짐)을 그대로 두고 그 값을 시험한다. 시험 자리는 기존 `api-db.db.test.ts` 의 기능 스위치 조회 시험과 `scripts/test-db.mjs` 의 `releaseCheck` 한 줄이다.
  - 개발 서버 RDS 는 머지 뒤 메인 세션이 운영 명령 `pnpm --filter api ops switch release_scope_2 on --reason 개발 서버 2차 화면 확인` 으로 한 번 켠다. 기록이 남는다.
- 결정 2. 앱이 출시 범위를 읽는 곳은 하나다.
  - `composition/account.ts` 의 `loadSwitches` 가 `releaseScope: "first" | "second"` 를 함께 낸다. 스위치를 읽지 못했거나 서버 주소가 없으면 `"first"` 다.
  - 같은 파일에 `loadReleaseScope()` 를 둔다. 화면은 `src/ui/use-release-scope.ts` 의 훅 `useReleaseScope()` 로만 받는다.
  - composition 이 마지막으로 읽은 값을 들고 있고, 훅은 그 값으로 시작한다. 앱을 켜고 처음 읽기 전에만 `"first"` 다. 화면이 보일 때(`useFocusEffect`) 다시 읽는다. 스위치는 계정과 상관없는 전역 값이라 `onAccountChange` 로는 다시 읽지 않는다.
  - 2차 출시 화면 요소는 `useReleaseScope() === "second"` 일 때만 그린다.
  - T17, T22 화면은 `release_scope_2` 와 각 기능 스위치(`lookbook_visibility`, `twin_market`)가 둘 다 켜졌을 때만 보인다. 서버 확인은 각 기능 스위치가 계속 맡는다. `release_scope_2` 는 화면만 가리는 스위치다.
  - `release_scope_2` 는 사용자 나이와 상관없는 전역 스위치다. T19 피드 같은 2차 기능은 19세 미만 판정을 그 기능에서 따로 둔다.
- 결정 3. 「사용법 다시 보기」 는 `packages/profile` 에 유스케이스 `resetTourSeen(db)` 를 더하고, composition `replayTour()` 가 부른다.
  - 설정의 그 줄을 누르면 `replayTour()` 뒤 프로필을 다시 읽고, 저장소의 기존 방식대로 `if (router.canDismiss()) router.dismissAll(); router.navigate({ pathname: "/home", params: { tour: "replay" } })` 로 홈에 간다.
  - 홈은 `tour=replay` 이면 `lead` 장 없이 「1 / 3」 부터 연다. PRD 의 「첫 장부터」 를 첫 안내 장으로 읽는다.
  - PRD v12 는 둘러보기를 「1 / 2」 부터라고 적지만 지금 앱은 석 장(「1 / 3」)이다. 앱을 기준으로 삼는다.
  - `FirstTour` 는 `visible` 이 거짓에서 참으로 바뀔 때 보던 장을 0 으로 되돌린다.
  - 둘러보기를 끝내거나 건너뛰면 지금처럼 `markTourSeen` 이 다시 1 로 만든다.
- 결정 4. 「사용법 다시 보기」 줄은 설정 프로필 카드 바로 아래 제목 없는 카드 하나에 둔다. 로그인했을 때와 하지 않았을 때 모두 같은 자리다. 1차 출시 기능이라 범위 스위치와 상관없다.
  - 와이어프레임 v33 은 이 줄을 「사진 보관 안내」 와 같은 목록 맨 위에 둔다. 앱의 그 목록은 「개인정보와 안전」 묶음이라 사용법 줄이 들어가면 묶음 이름과 맞지 않고, 가입 전 설정에는 그 묶음이 없다. 그래서 목록 맨 위라는 자리만 따르고 새 묶음 이름 「도움말」 은 만들지 않는다.
- 결정 5. 착용 위치는 wardrobe 가 따로 갖는다. 컨텍스트끼리 import 하지 않는다.
  - `packages/wardrobe` 도메인에 `AccessorySpot = "head" | "neck" | "hands" | "legwear"` 와 화면 이름 표를 둔다.
  - `Garment.accessorySpot: AccessorySpot | null` 을 더한다. 액세서리가 아니면 늘 null 이다.
  - 기기 판 16 `addGarmentAccessorySpot` 가 `garments` 에 `accessory_spot TEXT` 칸(NULL 허용)을 더한다. 기존 옷은 NULL 로 남는다.
  - 착용 위치가 NULL 인 옷장 액세서리는 지금처럼 무대에 그리지 않고 「미리보기에 안 보여요」 를 띄운다. 1차 출시 동작과 plan_T4 결정 2 「그 전에는 무대에 그리지 않는다」 를 지킨다. 착용 위치가 있는 옷장 액세서리만 그 자리에 그린다.
  - 그리는지는 코디 옷 목록 항목의 `onStage` 로 정한다. `drawnOnStage(piece, catalog)` 가 그 값을 본다. 저장한 코디 줄(`outfit_items.slot`)만으로는 NULL 과 「머리」 를 가를 수 없어서다.
  - composition 한 곳(`composition/outfit.ts` 의 `garmentPiece(garment)`)이 옷장 옷을 무대 옷으로 바꾼다. `slotOf(category, spot)` 을 부르고, 착용 위치가 없으면 머리 자리로 둔다. `wearGarment`, `wearLookItems`, `buildCatalog` 가 이 함수를 쓴다.
  - 완성 룩 결과 화면 `pieceOf` 는 입력 목록에 자리 값이 없어, 같은 화면이 읽은 옷장 옷 목록에서 자리를 가져온다. 서버 꼴은 바꾸지 않는다. 옷장에서 지운 옷은 옷 목록에 없어 무대에 그리지 않는다(지금과 같다).
  - 견본 옷을 옷장에 담는 길(`lookbook.ts` 의 담기, 개발 시험 함수)은 착용 위치를 NULL 로 둔다.
- 결정 6. 옷 넣기 3 / 4 에서 종류가 「액세서리」 이고 출시 범위가 2차일 때만 「착용 위치」 칸이 보인다.
  - 칩은 「머리」, 「목」, 「손」, 「다리」 넷이고 처음에는 「머리」 가 골라져 있다. 값은 초안 `form.accessorySpot` 에 쓴다.
  - 초안의 처음 값은 null 이다. 2차 범위에서 칸이 보인 채 「다음」 을 누르면 고른 값(고르지 않았으면 「머리」)을 초안에 쓴다.
  - 저장 규칙은 하나다: 담을 때 늘 초안 `form.accessorySpot` 을 담고, 종류가 액세서리가 아니면 null 로 담는다(`storedAccessorySpot`).
    - 1차 출시 범위에서는 칸이 없어 null 로 담긴다. 그 옷은 무대에 그리지 않는다.
    - 2차 범위에서 「다리」 를 고른 뒤 망이 끊겨 범위가 1차로 떨어져도 고른 값을 잃지 않는다.
  - 4 / 4 의 기준 상자도 고른 위치로 잡는다. 「치수 수정」(`edit` 모드)도 저장된 `accessorySpot` 을 form 에 실어 같은 상자로 맞춘다.
  - PRD v12 와 와이어프레임 v33 의 옷 넣기 3 / 4 에는 이 칸이 없다. 근거는 로드맵 메모뿐이라 칸 이름, 칩 넷, 처음 값 「머리」 는 기획자 확인 항목으로 남긴다.
- 결정 7. 무대는 출시 범위와 상관없이 저장된 위치로 그린다. 범위를 끄면 새로 고를 수 없을 뿐, 이미 고른 옷의 자리는 바뀌지 않는다.
- 결정 8. 새 DB 시험 파일은 만들지 않는다. 시각을 쓰지 않는 행 하나 읽기라 기존 시험에 더한다. 2039년은 T16 몫으로 `apps/api/AGENTS.md` 해 배정에 적어 두어 T17(2040), T22(2041)의 전제를 지킨다.

버린 안
- 앱 빌드 환경 변수로 범위를 정하는 방식: 출시 뒤 2차를 열 때 앱 심사를 다시 거쳐야 해 버린다.
- 범위 스위치를 `dev-grants.sql` 에서 켜는 방식: `api:rds` 가 돌 때마다 다시 켜서 운영자가 끈 값을 덮고, 이 파일은 GRANT 만 담는 자리라 버린다.
- `tour_seen` 에 「다시 보기 요청」 값 2 를 더하는 방식: 「처음 둘러보기를 본 표시」 의 뜻이 흐려진다. 홈 주소 값으로 충분해 버린다.
- 칸 이름 「두르는 자리」: 구어라 쇼핑 화면의 보편 용어 「착용 위치」 를 쓴다. 로드맵(`docs/roadmap-t16-t23` 브랜치)의 T16 제목 「내가 넣은 액세서리의 두르는 자리」 와 「다음 Task 착수 때 볼 것」 줄은 이 작업에서 고치지 않는다(로드맵은 메인 세션이 고친다). 메인 세션에 「착용 위치」 로 바꾸고 그 줄을 지우도록 알린다.
- 착용 위치를 옷 상세 「수정」 에서 바꾸기: 이번 범위 밖이다. 다음 Task 착수 때 볼 것에 둔다.
- 1차 범위에서 넣은 액세서리를 「머리」 로 담아 머리에 그리기: 목걸이나 양말이 머리 위에 그려진다. 기존 사용자의 옷이 판 16 뒤 갑자기 머리에 그려지는 것도 같은 까닭으로 버린다.
- 완성 룩 입력 목록에 자리 값 싣기: 서버 꼴이 바뀌고 서버가 쓰지 않는 값이라 버린다.

## DoD

- [x] D1 [DB] 판 0029 을 적용한 DB 에서 `GET /v1/feature-switches` 응답에 `{ key: "release_scope_2", enabled: false }` 가 든다(`api-db.db.test.ts` 기능 스위치 조회 시험). 출시 DB 꼴에서 `nuno_api` 로 읽은 그 행이 꺼짐이다(`scripts/test-db.mjs` `releaseCheck` 한 줄). `nuno_api` 가 그 행을 바꾸지 못하는 것은 판 0001 의 칸 단위 GRANT 와 기존 시험(`api-db.db.test.ts` UPDATE, INSERT 권한 없음)이 지킨다.
- [x] D2 [명령] `scripts/e2e-api.mjs` 로 만든 로컬 e2e DB 와 `nuno_dev` 에서 `SELECT enabled FROM feature_switches WHERE key = 'release_scope_2'` 가 참이다.
- [x] D3 [웹화면] 서버 스위치가 켜져 있으면 옷 넣기 3 / 4 에서 종류 「액세서리」 를 고를 때 「착용 위치」 칸이 보인다. e2e 가 스위치 응답을 꺼짐으로 바꾸거나 `/v1/feature-switches` 요청을 끊으면 같은 화면에 그 칸이 없다.
- [x] D4 [웹화면] 로그인한 사용자가 마이에서 「설정」 을 열고 「사용법 다시 보기」 를 누르면 홈으로 가고 처음 둘러보기 「1 / 3」 장이 열린다. 온보딩에서 룩을 저장한 사용자도 「첫 코디를 룩북에 저장했어요」 장 없이 「1 / 3」 부터다.
- [x] D5 [웹화면] 다시 연 둘러보기를 「건너뛰기」 로 닫고 페이지를 새로 고치면 홈에 둘러보기가 다시 뜨지 않는다. 마지막 장 「시작하기」 까지 넘긴 뒤 「사용법 다시 보기」 를 또 누르면 다시 「1 / 3」 부터다. 로그인하지 않은 상태의 설정에도 같은 줄이 있고 같게 동작한다.
- [x] D6 [명령] 판 15 기기 DB 에 액세서리 옷과 상의를 넣고 판 16 을 적용하면 두 옷의 `accessorySpot` 이 null 이고, 그 액세서리의 무대 자리는 `head` 이고 무대에 그리지 않는다. 판 16 뒤 「목」 으로 넣은 액세서리는 다시 읽어도 `neck` 이다. (wardrobe 단위 시험과 outfit 도메인 자리 변환 시험)
- [x] D7 [웹화면] 2차 출시 범위에서 옷 넣기 3 / 4 의 종류 「액세서리」 아래에 「착용 위치」 칩 「머리」, 「목」, 「손」, 「다리」 가 보이고 「머리」 가 골라져 있다. 「목」 을 고르고 「다음」 을 누르면 4 / 4 에서 옷 상자 세로 가운데가 트윈 어깨 y(몸 점 11, 12 평균) ± 사진 높이 5% 안에 놓인다. 종류를 「상의」 로 바꾸면 칸이 사라진다.
- [x] D8 [웹화면] 「머리」, 「목」, 「손」 으로 담은 액세서리를 피팅룸 「코디」 에서 입히면 무대 옷 상자 세로 가운데가 머리 < 목 < 손 순서다. 목은 어깨 y ± 사진 높이 5%, 손은 손목 y(몸 점 15, 16 중 위쪽) ± 5%, 머리는 어깨 y - 5% 보다 위다. 그 코디를 「내 코디」 로 저장하고 다시 불러와도 같은 자리다. 「다리」 는 엉덩이 y 와 발목 y 사이에 그려진다.
- [x] D9 [웹화면] 1차 출시 범위(e2e 가 스위치를 꺼짐으로 바꿈)에서 액세서리를 넣으면 「착용 위치」 칸 없이 담기고, 무대에 그리지 않고 「(이름)는 미리보기에 안 보여요」 를 띄운다. 3 / 4 에서 「다리」 를 고른 뒤 뒤로 갔다가 다시 오면 칩이 「다리」 로 남아 있다(2차 범위). 기존 `ux1.spec.ts` U27 은 1차 범위로 열어 같은 알림을 단언한다.
- [x] D10 [iOS] 판 15 로 액세서리를 넣어 둔 시뮬레이터 앱에 새 빌드를 깔아 열면 옮기기가 끝나고, 그 옷은 지금처럼 무대에 그리지 않고 「미리보기에 안 보여요」 를 띄운다. 새로 넣은 액세서리를 「손」 으로 고르면 손 자리에 그려진다.
- [ ] D11 [명령] `pnpm verify:fast`, `pnpm test:db`, 바꾼 화면과 이웃 화면 e2e 로컬 통과, CI verify 통과. CI 핵심 e2e 목록(`e2e/ci-specs.txt`)에 `accessory-spot.spec.ts` 를 넣어, 2차 범위 화면과 1차 범위(스위치 꺼짐, D3, D9) 화면을 CI 가 함께 지킨다.

## 바꿀 파일과 새 파일

- 서버(T16-1): 새 판 `apps/api/db/migrations/0029_release_scope_switch.sql`, `scripts/e2e-api.mjs`(켜는 키 목록과 머리 주석), `apps/api/src/db/api-db.db.test.ts`(기대 행 하나), `scripts/test-db.mjs`(`releaseCheck` 한 줄), `apps/api/AGENTS.md`(해 배정 한 줄).
- 앱 범위 읽기(T16-1): `apps/mobile/src/composition/account.ts`(`releaseScope`, `loadReleaseScope`), 새 `apps/mobile/src/ui/use-release-scope.ts`, `GLOSSARY.md`(「출시 범위」 코드 이름 `releaseScope`, 스위치 키).
- 사용법 다시 보기(T16-2): `packages/profile/src/application/profile-store.ts`(`resetTourSeen`)와 시험, `packages/profile/src/index.ts`, `apps/mobile/src/composition/profile.ts`(`replayTour`), `apps/mobile/app/settings.tsx`(프로필 카드 아래 줄), `apps/mobile/app/(tabs)/home.tsx`(`tour=replay`), `apps/mobile/src/ui/first-tour.tsx`(장 되돌리기), `GLOSSARY.md`, 새 e2e `e2e/tour-replay.spec.ts`.
- 착용 위치(T16-3): `packages/wardrobe` 도메인 `garment.ts`(`AccessorySpot`), `garment-attributes.ts`(칩 이름 표), `garment-draft.ts`(`form.accessorySpot`), application `garment-store.ts`(판 16 단계, 읽기와 쓰기), `index.ts`, 시험. `apps/mobile/src/composition/migrations.ts`(판 16), `composition/outfit.ts`(`garmentPiece`), `composition/wardrobe.ts`(담기), `composition/lookbook.ts`(견본 옷 담기 NULL), `ui/coordi-catalog.ts`(`onStage`), `ui/stage-config.ts`(`drawnOnStage`)와 그 호출 넷(`coordi-stage.tsx`, `stage-preview-drawing.tsx`, `outfit-adjust.tsx`, `coordi.tsx`), `app/generate/[jobId].tsx`, `app/garment/new/info.tsx`, `app/garment/new/fit.tsx`(새로 넣기와 「치수 수정」), `GLOSSARY.md`(「착용 위치」), 새 e2e `e2e/accessory-spot.spec.ts`, 시험 도우미 `e2e/release-scope.ts`, `e2e/ux1.spec.ts` U27(1차 범위로 열기), `e2e/ci-specs.txt`.

## subtask 순서

- T16-1 서버 판 0029, 로컬 DB 켜기, DB 시험, 앱 출시 범위 읽기 한 곳 (D1, D2)
- T16-2 설정 「사용법 다시 보기」 (D4, D5)
- T16-3 기기 판 16 착용 위치, 옷 넣기 3 / 4 와 4 / 4, 무대 자리, 범위 스위치 뒤에 두기 (D3, D6~D10)
- D11 은 PR 마다 본다.

## 화면 테스트 시나리오

- D3: e2e 서버(스위치 켜짐)로 피팅룸 「옷장」 → 「옷 추가」 → 앨범에서 견본 사진 → 2 / 4 「다음」 → 3 / 4 종류 「액세서리」 → 「착용 위치」 칸 확인, 스크린숏. 같은 흐름을 스위치 응답 꺼짐, 요청 끊김으로 두 번 더 해 칸이 없음을 본다.
- D4: 온보딩에서 룩을 저장한 시험 사용자로 로그인 → 홈 둘러보기 「건너뛰기」 → 마이 → 「설정」 → 「사용법 다시 보기」 → 홈 「1 / 3」 장과 밝힌 「코디」 단추 스크린숏.
- D5: D4 이어서 「건너뛰기」 → 새로 고침 → 둘러보기 없음 → 설정 → 「사용법 다시 보기」 → 「다음」 두 번 → 「시작하기」 → 다시 「사용법 다시 보기」 → 「1 / 3」. 로그아웃한 설정에서 한 번 더.
- D7: D3 흐름에서 「목」 → 「다음」 → 4 / 4 의 옷 상자 위치를 트윈 그림 상자 기준으로 잰다. 「상의」 로 바꿔 칸이 사라지는 것도 본다.
- D8: 「목」, 「손」, 「다리」, 「머리」 액세서리를 하나씩 넣고 피팅룸 「코디」 에서 입혀 각 옷 그림 상자의 세로 가운데를 잰다. 기대 순서는 머리 < 목 < 손 < 다리 이고, 트윈 몸 점(landmarks.json)에서 계산한다. 「내 코디」 저장 뒤 다시 불러와 같은지 본다.
- D9: 스위치 응답을 꺼짐으로 바꾸고 액세서리를 넣어 칸이 없고 무대 머리 자리인지 본다. 스위치 켜짐에서 「다리」 → 뒤로 → 다시 3 / 4 → 칩 확인.
- D10: main 빌드로 시뮬레이터에 액세서리를 넣고, 이 브랜치 빌드를 덮어 깔아 코디 무대를 본다.

## 위험과 되돌리는 법

- T17, T22 도 기기 판을 더하면 판 16 이 겹친다. 먼저 머지한 쪽이 16 을 갖고, 나중 쪽이 머지 전에 번호를 올린다. main 에 머지된 판은 고치지 않는다.
- e2e DB 가 2차 범위로 켜지면 다른 e2e 의 액세서리 넣기 화면에 칸이 하나 더 생기고, 담은 액세서리가 「머리」 로 무대에 그려진다. 액세서리를 넣는 기존 e2e 는 `ux1.spec.ts` U27 하나이고, 「미리보기에 안 보여요」 를 보려는 시험이라 1차 범위로 연다.
- 앱을 켜고 처음 3 / 4 를 열 때만 범위 값이 서버 응답 뒤 2차로 바뀌어 칸이 늦게 나타날 수 있다. 그 뒤로는 마지막으로 읽은 값으로 그린다.
- 범위를 아직 못 읽은 채 액세서리로 「다음」 을 누르면 착용 위치 없이 저장돼 되돌릴 길이 없다. 그래서 「다음」 은 범위를 읽을 때까지 기다리고, 2차로 드러나면 넘어가지 않고 칸을 보인다. 한 번 읽은 뒤에는 읽기가 실패해도 1차로 되돌리지 않는다. 앱을 켠 뒤 한 번도 읽지 못한 망에서는 1차로 저장한다.
- 서버 판은 #142 가 0028(`0028_dev_provider_choices.sql`)을 먼저 머지해 0029 로 올렸다. T17, T22 가 같은 번호를 쓰면 나중에 머지하는 쪽이 올린다. 같은 번호의 다른 판이 이미 적용된 DB 에서는 `migrate` 가 건너뛰지 않고 멈춘다(`renamedMigration`).
- 기기 판 16 은 T22 계획(`plan_T22.md`)도 쓴다. 먼저 머지한 쪽이 16 을 갖고 나중 쪽이 번호를 올린다. 메인 세션에 알린다.
- 심사를 마친 빌드에서 서버 스위치로 피드, 마켓 같은 큰 기능을 여는 것은 App Store 심사 지침 2.3.1(숨긴 기능 금지)에 걸릴 수 있다. 2차를 열 때는 그 기능이 든 새 빌드를 심사에 내거나 심사 메모로 스위치와 2차 화면을 알린다.
- 판 0029 은 행 하나를 더할 뿐이다. 되돌리려면 운영 명령으로 끈다. 행을 지우지 않는다(`moderation_events` 가 키를 참조한다).

## 리뷰 반영

- 1 무대가 옷장 액세서리를 그리지 않는 동작: 반영. 착용 위치가 있는 옷장 액세서리만 그리고 NULL 은 지금처럼 숨긴다(결정 5). 1차 범위의 새 액세서리는 NULL 로 담는다(결정 6). `drawnOnStage` 와 호출 넷을 바꿀 파일에 넣었다.
- 2 `ux1.spec.ts` U27: 반영. 1차 범위로 열어 같은 알림을 단언하게 바꾸고 D9 에 적었다.
- 3 「치수 수정」: 반영. edit 모드도 `garment.accessorySpot` 을 form 에 싣는다(결정 6).
- 4 완성 룩 결과 화면 `pieceOf`: 반영. 같은 화면이 읽는 옷장 옷 목록에서 자리를 가져오고, 지운 옷은 그리지 않는다(결정 5). 서버 꼴은 바꾸지 않는다.
- 5 로드맵 이름: 반영 안 함. 이 작업은 `docs/roadmap.md` 를 고치지 않기로 했다(메인 세션 몫). 버린 안에 적고 PR 본문으로 알린다.
- 6 D7 판정 기준: 반영. 어깨 y ± 사진 높이 5% 로 적었다.
- 7 D1 판정 자리: 반영. `releaseCheck` 한 줄과 기존 권한 시험으로 나눴다.
- 8 CI 몫: 반영. `accessory-spot.spec.ts`(1차 범위 D3, D9 포함)를 `e2e/ci-specs.txt` 에 넣었다.
- 9 새 DB 시험 파일: 반영. 기존 시험에 더했다. 해 배정 줄은 T17, T22 전제를 지키려고 남겼다(결정 8).
- 10 `onAccountChange` 다시 읽기: 반영. 뺐다.
- 11 저장 규칙 하나로: 반영. 늘 초안 값을 담는다. 다만 1차 범위에서 NULL 로 담아야 하므로 초안 처음 값은 null 이고, 2차 범위에서 칸이 보일 때 「머리」 로 채운다.
- 12 깜빡임: 반영. composition 의 마지막 값으로 시작한다.
- 13 판 0029 권한, 기기 판 16 겹침: 반영. GRANT 를 더하지 않았다. T22 와 판 16 이 겹치는 일은 위험에 적고 메인 세션에 알린다.
- 14 스위치 묶기 문장: 반영(결정 2).
- 15 설정에서 홈으로 가는 방식: 반영. `dismissAll` 뒤 `navigate` 다.
- 16 착용 위치 칸 근거: 반영. 기획자 확인 항목으로 남겼다(결정 6).
- 17 설정 자리: 반영. 「도움말」 묶음을 빼고 프로필 카드 아래 목록 맨 위에 둔 까닭을 적었다(결정 4).
- 18 PRD 「1 / 2」: 반영(결정 3).
- 19 나이 판정: 반영(결정 2).
- 20 심사 지침 2.3.1: 반영(위험).

## 구현 중 바뀐 것

- 시험 도우미 `e2e/release-scope.ts` 의 `pinReleaseScope` 를 더했다. 서버 응답에서 `release_scope_2` 만 바꾸거나 요청을 끊는다. 새 e2e 와 U27 이 쓴다.
- 옷장 옷을 무대 옷으로 바꾸는 규칙(`closetGarmentPiece`, `closetGarmentOnStage`)은 outfit 도메인에, 「착용 위치」 칸을 보이는 규칙(`asksAccessorySpot`, `shownAccessorySpot`)은 wardrobe 도메인에 두었다. D6 의 「무대 자리는 head」 는 outfit 도메인 단위 시험이 본다.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | `api-db.db.test.ts` 응답 단언, `pnpm test:db` 316건 통과와 `releaseCheck` 「꺼짐」 줄(`evidence/T16/commands.md`) |
| D2 | 통과 | `nuno_e2e` 조회 `release_scope_2\|t`. `nuno_dev` 는 격리 컨테이너(포트 54481)에 같은 순서(setup, 판 옮기기, dev-grants, 스크립트의 UPDATE)로 만들어 `release_scope_2\|t`. 사용자 개발 DB(54329)는 건드리지 않았다 |
| D3 | 통과 | `accessory-spot.spec.ts` D3 셋, `D3-scope-second-spot-field.png`, `D3-scope-first-no-field.png`, `D3-scope-unread-no-field.png` |
| D4 | 통과 | `tour-replay.spec.ts`, `D4-replay-1of3.png`(저장 안내 장 없이 1 / 3, 「코디」 밝힘) |
| D5 | 통과 | `tour-replay.spec.ts`, `D5-after-skip-reload.png`, `D5-replay-again-1of3.png`, `D5-signed-out-settings.png`, `D5-signed-out-1of3.png` |
| D6 | 통과 | `packages/wardrobe/src/application/accessory-spot.test.ts` 두 건, `packages/outfit/src/domain/closet-garment.test.ts` 세 건(위치 없음은 head, 그리지 않음) |
| D7 | 통과 | `accessory-spot.spec.ts` D7(어깨 y ± 5%), `D7-info-neck.png`, `D7-fit-neck.png`, `D7-info-top-no-field.png` |
| D8 | 통과 | `accessory-spot.spec.ts` D8 둘, `D8-stage-head-neck-hands.png`, `D8-stage-saved-reloaded.png`, `D8-stage-legwear.png`, 만드는 중 화면 `D8-making-neck.png`, 「치수 수정」 `D8-fit-edit-neck.png` |
| D9 | 통과 | `accessory-spot.spec.ts` D9 둘과 `ux1.spec.ts` U27, `D9-scope-first-hidden.png`, `D9-spot-kept-after-back.png` |
| D10 | 통과(12/23 시뮬레이터) | 9d61107(기기 판 15) 앱 코드에서 액세서리 하나를 담고 지금 앱을 덮어 깔았다. 기기 판이 15 에서 23 으로 옮겨지고 옷이 남는다. 그 옷을 입히면 무대에 그리지 않고 「레드 액세서리는 미리보기에 안 보여요」 가 뜬다. 새로 넣은 액세서리를 「손」 으로 고르면 손 자리에 그려진다. `evidence/T16/D10-ios-old-accessory.png`, `D10-ios-hand.png` |
| D11 | 통과(로컬) | 리뷰 반영과 main(#142) 위로 다시 올린 뒤 `verify:fast` 통과(단위 427건), `test:db` 321건 두 번 통과, 관련 e2e 31개 파일 127건 통과. CI 결과는 PR 에서 본다 |
