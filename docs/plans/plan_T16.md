# plan_T16: 출시 범위 스위치, 설정 「사용법 다시 보기」, 액세서리 착용 위치

> 작성 2026-12-05, 상태: 계획(리뷰 전)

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
- 옷장 옷을 무대 옷으로 바꾸는 자리 넷이 모두 `slotOf(garment.category)` 로 자리를 버린다: `composition/outfit.ts` 의 `wearGarment`, 키 목록으로 입히기, `ui/coordi-catalog.ts` 의 `buildCatalog`, `app/generate/[jobId].tsx` 의 `pieceOf`.
- 옷장 기기 표 `garments`(wardrobe 판 3)에는 자리 칸이 없다. 기기 판 순서는 `composition/migrations.ts` 이고 마지막이 판 15 다.
- 손보던 옷 초안 `garment_drafts.form` 은 JSON 글자다. 칸을 더해도 표를 바꿀 필요가 없다. 읽을 때 `readForm` 이 모르는 값을 기본값으로 바꾼다.
- 옷 넣기 3 / 4(`app/garment/new/info.tsx`)는 종류 칩, 가진 옷인지, 색, 계절, 이름을 받는다. 4 / 4(`fit.tsx`)는 `slotBox(form.category, slotOf(form.category))` 로 트윈 사진 위 기준 상자를 잡는다.
- e2e 는 `page.route("**/v1/feature-switches")` 로 스위치 응답을 바꾸거나 끊는다(`fitting-menu.spec.ts`, `coordi-ux6.spec.ts`).

## 결정

- 결정 1. 출시 범위 스위치 키는 `release_scope_2` 다. 켜면 2차 출시 범위, 끄면 1차 출시 범위다.
  - 새 판 `0028_release_scope_switch.sql` 이 `enabled false` 로 행을 더한다. 출시 DB 는 꺼진 채 시작한다.
  - 로컬 개발 DB 와 e2e DB 는 `scripts/e2e-api.mjs` 시험용 준비의 켜는 키 목록에 더해 켠다.
  - DB 시험 DB 는 판 기본값(꺼짐)을 그대로 두고 그 값을 시험한다.
  - 개발 서버 RDS 는 머지 뒤 메인 세션이 운영 명령 `pnpm --filter api ops switch release_scope_2 on --reason 개발 서버 2차 화면 확인` 으로 한 번 켠다. 기록이 남는다.
- 결정 2. 앱이 출시 범위를 읽는 곳은 하나다.
  - `composition/account.ts` 의 `loadSwitches` 가 `releaseScope: "first" | "second"` 를 함께 낸다. 스위치를 읽지 못했거나 서버 주소가 없으면 `"first"` 다.
  - 같은 파일에 `loadReleaseScope()` 를 둔다. 화면은 `src/ui/use-release-scope.ts` 의 훅 `useReleaseScope()` 로만 받는다.
  - 훅은 처음에 `"first"` 를 내고, 화면이 보일 때(`useFocusEffect`)와 `onAccountChange` 때 다시 읽는다.
  - 2차 출시 화면 요소는 `useReleaseScope() === "second"` 일 때만 그린다. T17, T22 의 스위치도 머지 뒤 이 훅으로 묶는다.
- 결정 3. 「사용법 다시 보기」 는 `packages/profile` 에 유스케이스 `resetTourSeen(db)` 를 더하고, composition `replayTour()` 가 부른다.
  - 설정의 그 줄을 누르면 `replayTour()` 뒤 프로필을 다시 읽고 `router.replace({ pathname: "/home", params: { tour: "replay" } })` 로 홈에 간다.
  - 홈은 `tour=replay` 이면 `lead` 장 없이 「1 / 3」 부터 연다. PRD 의 「첫 장부터」 를 첫 안내 장으로 읽는다.
  - `FirstTour` 는 `visible` 이 거짓에서 참으로 바뀔 때 보던 장을 0 으로 되돌린다.
  - 둘러보기를 끝내거나 건너뛰면 지금처럼 `markTourSeen` 이 다시 1 로 만든다.
- 결정 4. 「사용법 다시 보기」 줄은 설정의 새 묶음 「도움말」 카드에 둔다. 로그인했을 때와 하지 않았을 때 모두 「이용약관」 묶음 위에 보인다. 1차 출시 기능이라 범위 스위치와 상관없다.
- 결정 5. 착용 위치는 wardrobe 가 따로 갖는다. 컨텍스트끼리 import 하지 않는다.
  - `packages/wardrobe` 도메인에 `AccessorySpot = "head" | "neck" | "hands" | "legwear"` 와 화면 이름 표를 둔다.
  - `Garment.accessorySpot: AccessorySpot | null` 을 더한다. 액세서리가 아니면 늘 null 이다. 액세서리인데 null 이면 머리로 본다.
  - 기기 판 16 `addGarmentAccessorySpot` 가 `garments` 에 `accessory_spot TEXT` 칸(NULL 허용)을 더한다. 기존 옷은 NULL 로 남아 머리로 그려진다.
  - composition 한 곳(`composition/outfit.ts` 의 `garmentPiece(garment)`)이 옷장 옷을 무대 옷으로 바꾼다. `slotOf(category, spot)` 을 부른다. 자리를 버리던 자리 넷이 모두 이 함수를 쓴다.
- 결정 6. 옷 넣기 3 / 4 에서 종류가 「액세서리」 이고 출시 범위가 2차일 때만 「착용 위치」 칸이 보인다.
  - 칩은 「머리」, 「목」, 「손」, 「다리」 넷이고 처음 값은 「머리」 다. 값은 초안 `form.accessorySpot` 에 쓴다.
  - 1차 출시 범위에서는 칸이 없고 머리로 담는다. 종류를 다른 것으로 바꾸면 칸이 사라지고 null 로 담는다.
  - 4 / 4 의 기준 상자도 고른 위치로 잡는다.
- 결정 7. 무대는 출시 범위와 상관없이 저장된 위치로 그린다. 범위를 끄면 새로 고를 수 없을 뿐, 이미 고른 옷의 자리는 바뀌지 않는다.
- 결정 8. 새 DB 시험은 2039년 시각을 쓴다. `apps/api/AGENTS.md` 해 배정에 T16 줄을 더한다.

버린 안
- 앱 빌드 환경 변수로 범위를 정하는 방식: 출시 뒤 2차를 열 때 앱 심사를 다시 거쳐야 해 버린다.
- 범위 스위치를 `dev-grants.sql` 에서 켜는 방식: `api:rds` 가 돌 때마다 다시 켜서 운영자가 끈 값을 덮고, 이 파일은 GRANT 만 담는 자리라 버린다.
- `tour_seen` 에 「다시 보기 요청」 값 2 를 더하는 방식: 「처음 둘러보기를 본 표시」 의 뜻이 흐려진다. 홈 주소 값으로 충분해 버린다.
- 칸 이름 「두르는 자리」: 구어라 쇼핑 화면의 보편 용어 「착용 위치」 를 쓴다.
- 착용 위치를 옷 상세 「수정」 에서 바꾸기: 이번 범위 밖이다. 다음 Task 착수 때 볼 것에 둔다.

## DoD

- [ ] D1 [DB] 판 0028 을 적용한 DB 에서 `feature_switches` 의 `release_scope_2` 행이 꺼짐이다. `GET /v1/feature-switches` 응답에 `{ key: "release_scope_2", enabled: false }` 가 든다. 출시 DB 꼴에서 `nuno_api` 는 그 행을 바꾸지 못한다. (DB 시험)
- [ ] D2 [명령] `scripts/e2e-api.mjs` 로 만든 로컬 e2e DB 와 `nuno_dev` 에서 `SELECT enabled FROM feature_switches WHERE key = 'release_scope_2'` 가 참이다.
- [ ] D3 [웹화면] 서버 스위치가 켜져 있으면 옷 넣기 3 / 4 에서 종류 「액세서리」 를 고를 때 「착용 위치」 칸이 보인다. e2e 가 스위치 응답을 꺼짐으로 바꾸거나 `/v1/feature-switches` 요청을 끊으면 같은 화면에 그 칸이 없다.
- [ ] D4 [웹화면] 로그인한 사용자가 마이에서 「설정」 을 열고 「사용법 다시 보기」 를 누르면 홈으로 가고 처음 둘러보기 「1 / 3」 장이 열린다. 온보딩에서 룩을 저장한 사용자도 「첫 코디를 룩북에 저장했어요」 장 없이 「1 / 3」 부터다.
- [ ] D5 [웹화면] 다시 연 둘러보기를 「건너뛰기」 로 닫고 페이지를 새로 고치면 홈에 둘러보기가 다시 뜨지 않는다. 마지막 장 「시작하기」 까지 넘긴 뒤 「사용법 다시 보기」 를 또 누르면 다시 「1 / 3」 부터다. 로그인하지 않은 상태의 설정에도 같은 줄이 있고 같게 동작한다.
- [ ] D6 [명령] 판 15 기기 DB 에 액세서리 옷과 상의를 넣고 판 16 을 적용하면 두 옷의 `accessorySpot` 이 null 이고, 그 액세서리의 무대 자리는 `head` 다. 판 16 뒤 「목」 으로 넣은 액세서리는 다시 읽어도 `neck` 이다. (wardrobe 단위 시험과 composition 자리 변환 시험)
- [ ] D7 [웹화면] 2차 출시 범위에서 옷 넣기 3 / 4 의 종류 「액세서리」 아래에 「착용 위치」 칩 「머리」, 「목」, 「손」, 「다리」 가 보이고 「머리」 가 골라져 있다. 「목」 을 고르고 「다음」 을 누르면 4 / 4 에서 옷이 트윈 어깨선 근처에 놓인다. 종류를 「상의」 로 바꾸면 칸이 사라진다.
- [ ] D8 [웹화면] D7 에서 「목」 으로 담은 액세서리를 피팅룸 「코디」 에서 입히면 무대에서 머리 자리 액세서리보다 아래, 어깨선 근처에 그려진다. 그 코디를 「내 코디」 로 저장하고 다시 불러와도 같은 자리다. 「손」, 「다리」 도 각 자리에 그려진다.
- [ ] D9 [웹화면] 1차 출시 범위(e2e 가 스위치를 꺼짐으로 바꿈)에서 액세서리를 넣으면 「착용 위치」 칸 없이 담기고 무대 머리 자리에 그려진다. 3 / 4 에서 「다리」 를 고른 뒤 뒤로 갔다가 다시 오면 칩이 「다리」 로 남아 있다(2차 범위).
- [ ] D10 [iOS] 판 15 로 액세서리를 넣어 둔 시뮬레이터 앱에 새 빌드를 깔아 열면 옮기기가 끝나고, 그 옷이 코디 무대 머리 자리에 그려진다. 새로 넣은 액세서리를 「손」 으로 고르면 손 자리에 그려진다.
- [ ] D11 [명령] `pnpm verify:fast`, `pnpm test:db`, 바꾼 화면과 이웃 화면 e2e 로컬 통과, CI verify 통과.

## 바꿀 파일과 새 파일

- 서버(T16-1): 새 판 `apps/api/db/migrations/0028_release_scope_switch.sql`, `scripts/e2e-api.mjs`(켜는 키 목록과 머리 주석), DB 시험 `apps/api/src/db/release-scope.db.test.ts`(2039년), `apps/api/AGENTS.md`(해 배정 한 줄).
- 앱 범위 읽기(T16-1): `apps/mobile/src/composition/account.ts`(`releaseScope`, `loadReleaseScope`), 새 `apps/mobile/src/ui/use-release-scope.ts`, `GLOSSARY.md`(「출시 범위」 코드 이름 `releaseScope`, 스위치 키).
- 사용법 다시 보기(T16-2): `packages/profile/src/application/profile-store.ts`(`resetTourSeen`)와 시험, `packages/profile/src/index.ts`, `apps/mobile/src/composition/profile.ts`(`replayTour`), `apps/mobile/app/settings.tsx`(「도움말」 묶음), `apps/mobile/app/(tabs)/home.tsx`(`tour=replay`), `apps/mobile/src/ui/first-tour.tsx`(장 되돌리기), `GLOSSARY.md`, 새 e2e `e2e/tour-replay.spec.ts`.
- 착용 위치(T16-3): `packages/wardrobe` 도메인 `garment.ts`(`AccessorySpot`), `garment-attributes.ts`(칩 이름 표), `garment-draft.ts`(`form.accessorySpot`), application `garment-store.ts`(판 16 단계, 읽기와 쓰기), `index.ts`, 시험. `apps/mobile/src/composition/migrations.ts`(판 16), `composition/outfit.ts`(`garmentPiece`), `composition/wardrobe.ts`(담기), `ui/coordi-catalog.ts`, `app/generate/[jobId].tsx`, `app/garment/new/info.tsx`, `app/garment/new/fit.tsx`, `GLOSSARY.md`(「착용 위치」), 새 e2e `e2e/accessory-spot.spec.ts`.

## subtask 순서

- T16-1 서버 판 0028, 로컬 DB 켜기, DB 시험, 앱 출시 범위 읽기 한 곳 (D1, D2)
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
- e2e DB 가 2차 범위로 켜지면 다른 e2e 의 액세서리 넣기 화면에 칸이 하나 더 생긴다. 처음 값이 「머리」 라 담는 결과는 같다. 화면 스크린숏을 비교하는 시험이 있으면 그 시험에서 칸이 보이는지 확인한다.
- 범위 훅은 처음에 1차를 내고 서버 응답 뒤 2차로 바뀐다. 3 / 4 에서 칸이 늦게 나타날 수 있다. e2e 는 칸이 보일 때까지 기다린다.
- 판 0028 은 행 하나를 더할 뿐이다. 되돌리려면 운영 명령으로 끈다. 행을 지우지 않는다(`moderation_events` 가 키를 참조한다).

## 리뷰 반영

(리뷰 뒤 채운다)

## 구현 중 바뀐 것

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
