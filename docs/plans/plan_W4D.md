# plan_W4D: 피팅룸과 설정 문구를 와이어프레임 v34 에 맞추기

> 작성 2026-12-06, 상태: 구현 완료, DoD 판정은 맨 아래 표
> 머지: 3774e9c (PR #159)

## 목표

피팅룸, 트윈 마켓, 설정, 마이 시트에 남은 와이어프레임 v34 와의 차이 아홉 가지를 없앤다.
코디 옷 시트 「최근 입혀 본 코디」 탭, 트윈 마켓 「전후 비교」 와 「되돌리기」, 「담은 옷」 카드의 「<닉네임> 피드에서」 를 맞춘다.
「계정 삭제」 화면의 공유 링크 줄, 「구매 내역 복원」 설명, 「프로필 편집」 의 닉네임 겹침 표시도 맞춘다.
충전 시트를 닫을 때의 알림, 「비공개 베타 테스트 초대」 줄의 출시 범위, 「생성 공급사」 문구 셋도 맞춘다.
서버 판은 없고 기기 판 20 하나를 더한다.

## 지시 원문

워크플로 작업 지시(2026-12-06)의 묶음 W4D 줄:
「묶음 W4D: 피팅룸과 설정 문구 맞추기. 남은 차이 조사 1장 「묶음 D」 아홉 항목 전부.
2번(트윈 마켓 「전후 비교」, 「되돌리기」)은 plan_T22 결정 9 와 부딪치면 계획에 까닭을 적고 와이어프레임 쪽으로 맞춘다.
3번 「<닉네임> 피드에서」 는 기기 판 20 으로 출처 칸을 더하고, 게시물 화면에서 담기를 부르는 호출 한 줄만 고친다
(게시물 상세 파일은 묶음 E 도 고치니 그 한 줄 외에는 건드리지 않는다). 서버 판 없음.」
같은 지시가 정한 것: 화면 문구는 와이어프레임 v34 낱말 그대로, 2차 출시 화면은 출시 범위 스위치 뒤, 1차 출시 화면은 바꾸지 않되 묶음 D 의 1차 문구 항목은 예외.
남의 글이 보이는 화면은 차단, 공개 범위, 신고, 19세 미만 보호를 그대로 따른다.
기획자 결정(12/6): 「AI 생성」 큰 딱지는 쓰지 않고 큰 사진 아래 회색 「AI로 만든 이미지」 한 줄만(`AI_IMAGE_NOTE`) 둔다.

## 기준 문서

- 남은 차이 조사 `남은 차이 v2.md` 1장 「묶음 D」 항목 1~9. 출처 줄은 피팅룸 1-1, 1-2, 1-3, 마이 A1, A3, A4, A5, B2, B3 이다.
- 와이어프레임 v34 `NUNO 모바일 와이어프레임 v34.html` 과 빌드 원본 `v34_빌드원본/layer34.js`.
- 와이어프레임 화면 증거 `wf-v34/shots34/`: `11_coordi_recent_tab.png`(코디 「최근 입혀 본 코디」), `17_settings_tools.png`(설정 계정 칸과 시험 도구),
  `18_prov_sheet.png`(「생성 공급사」 시트), `22_profile_dup.png`(닉네임 겹침), `23_result_provider.png`(완성 룩 공급사 줄).
- 증거가 없는 화면(트윈 마켓 입어 보는 중, 「계정 삭제」, 충전 시트 닫기, 「담은 옷」 카드)은 구현 첫 단계에서 빌드 원본 `cap.mjs` 로 찍어 `docs/plans/evidence/W4D/wf/` 에 둔다.
- plan_T8 결정 44(계정 삭제 줄, 「공유 링크」 줄은 T9 에서 더한다고 적음), plan_T22 결정 9(트윈 마켓 화면), plan_T18(계획 꼴).

## 착수 실측

- 코디 옷 시트 `apps/mobile/src/ui/coordi-garment-sheet.tsx`
  - `const tab = recents.length === 0 ? "reco" : props.tab;` 로 최근 코디가 0건이면 탭을 「추천 코디」 로 묶는다.
  - 「최근 입혀 본 코디」 단추는 `recents.length > 0` 일 때만 그린다. 0건 글은 없다.
  - 탭 상태는 `app/(tabs)/fitting/coordi.tsx` 의 `useState<StripTab>("reco")` 다. 와이어프레임 첫 탭도 `coTab: 'reco'` 다.
- 트윈 마켓 `apps/mobile/app/twin-market/index.tsx`
  - 입어 보는 상태는 `trying`(헤어, 메이크업 각 상품 ID)이다. 무대 그림은 `stageParams` 가 `trying` 을 얹어 만든다.
  - 무대에는 왼쪽 위 「<트윈 이름> ▾」 하나만 있다. 「전후 비교」, 「되돌리기」 는 없다.
  - 화면은 `twin_market` 스위치 뒤에 있고, 들어오는 카드는 2차 출시 범위에서만 보인다.
- plan_T22 결정 9: 「카드를 누르면 무대 트윈에 입어 보고, 같은 카드를 다시 누르면 벗는다. 입어 본 것은 저장하지 않는다.」
  두 단추를 막는 줄은 없다. 두 단추는 입어 보기 위에 얹는 것이라 결정 9 와 부딪치지 않는다(결정 2).
- 「담은 옷」 출처
  - 기기 표 `garment_sources(garment_id, method, had_person, created_at, sample_key)` 다. 판 5 가 `sample_key` 를 더했다. 기기 판은 main 에 19 까지 있다.
  - 게시물의 입은 옷 시트는 `src/ui/public-worn-sheet.tsx` 의 `usePublicWornSheet` 이고, 「옷장에 담기」 는 `composition/lookbook.ts` 의 `keepSamplesInCloset` 을 부른다.
  - 게시물 상세 `app/post/[postId].tsx` 142줄이 `worn.open(post.wornItems, { title, section, pickAll: true })` 로 시트를 연다. 글쓴이는 `post.author.userId`, `post.author.name`, `post.author.isMe` 다.
  - 옷장 카드 판매처 자리는 `app/(tabs)/fitting/closet.tsx` 의 `seller` 이고 `garment.brand ?? linkHost(garment.linkUrl)` 다. 견본 옷은 둘 다 비어 판매처 자리가 비어 있다.
  - 남의 프로필(`app/user/[userId]`)도 같은 시트를 쓴다. 이번 출처는 게시물에서 담을 때만 남긴다(결정 3).
- 「계정 삭제」 `app/account-deletion.tsx` 는 `deletionNoticeRows(paidBalance, retentionDays)`(`packages/safety`) 줄을 그린다. 줄은 「완성 룩과 룩북」, 「완성 룩을 만들 때 올린 옷 사진」, 「충전한 골드 N」, 「AI 업체에 보낸 기록」 이다.
  - 서버는 계정 삭제 신청 때 그 사용자의 공유 링크를 `revoke_reason = 'deletion'` 으로 닫는다(판 17 434줄). 그래서 「바로 공유 종료돼요」 는 사실이다.
  - 열린 링크 수는 `composition/share.ts` 의 `loadMyShareLinks` 와 `openLinkCount` 로 센다. 설정 「내 공유 링크」 줄이 이미 쓴다.
- 설정 `app/settings.tsx`
  - 「구매 내역 복원」 줄은 제목만 있다. 설명 줄과 오른쪽 `›` 가 없다.
  - 「비공개 베타 테스트 초대」 줄은 상수 `PRIVATE_BETA = true` 이면 가입 뒤 늘 보인다. 출시 범위를 보지 않는다. 와이어프레임은 `first()` 일 때만 그린다.
  - 출시 범위는 `src/ui/use-release-scope.ts` 의 `useReleaseScope()` 다.
- 「프로필 편집」 `src/ui/use-profile-editor.tsx` 는 `submitProfileEdit` 가 `taken` 이면 토스트 「이미 사용 중인 닉네임이에요」 를 띄운다. 시트(`src/ui/profile-sheets.tsx` 의 `ProfileEditSheet`) 이름 칸에는 표시가 없다. 마이와 설정이 이 훅을 같이 쓴다.
- 충전 `src/ui/gold-charge.tsx` 의 `close()` 는 `end({ kind: "closed" }, null)` 이라 알림이 없다. 옷장 칸 시트와 마켓 골드 시트는 `closed` 를 받으면 앞 시트를 다시 연다.
- 「생성 공급사」 `packages/generation/src/domain/provider-choice.ts`
  - `PROVIDER_SHEET_NOTE = "고른 공급사는 다음 「이대로 입히기」부터 써요"`, `PROVIDER_CHOSEN = "생성 공급사를 바꿨어요"`, `providerDisplayName` 이 가짜를 「가짜 공급사」 로 낸다.
  - `generatedByNote` 는 가짜 공급사여도 「생성 공급사: 가짜 공급사」 를 낸다. 완성 룩 화면 `app/generate/[jobId].tsx` 395줄이 `AI_IMAGE_NOTE` 아래에 그린다. 시험 빌드 조건은 `canChooseTestProvider()` 다.
  - e2e `provider-choice.spec.ts` P1, P3 가 옛 문구를 본다. P3 는 「생성 공급사: 가짜 공급사」 가 보이는지 본다.
- 이번 결정으로 바뀌는 기존 시험: `provider-choice.spec.ts`(P1 문구, P3 반대로), `provider-choice.test.ts`(가짜 이름, 가짜 줄 없음), `twin-entry-settings.spec.ts` D10(「비공개 베타 테스트 초대」 는 `first` 범위에서만), `account-deletion.test.ts`(줄 수).

## 와이어프레임 v34 화면 구성과 문구

### 1. 코디 옷 시트의 코디 묶음(`11_coordi_recent_tab.png`, `layer34.js` `coordiStrip`)

- 탭 줄 「추천 코디」, 「최근 입혀 본 코디」 두 개가 늘 있다. 고른 탭은 굵은 글자와 밑줄이다. 처음은 「추천 코디」 다.
- 「최근 입혀 본 코디」 가 0건이면 카드 자리에 회색 13px 글 「아직 입혀 본 코디가 없어요」 한 줄이다.

### 2. 트윈 마켓 무대(빌드 원본 `mk.hasTry` 덮개)

- 입어 보는 상품이 하나라도 있으면 무대 오른쪽 아래에 알약 단추 둘: 「전후 비교」, 「되돌리기」.
- 「전후 비교」 를 누르면 무대가 입어 보기 전 모습이 되고 단추 글자가 「적용 보기」 로 바뀐다. 다시 누르면 입어 본 모습과 「전후 비교」 로 돌아온다.
- 「되돌리기」 를 누르면 입어 보는 상품이 모두 벗겨지고 알림 「되돌렸어요」 가 뜬다. 두 단추가 사라진다.
- 칩을 바꾸면 「전후 비교」 상태가 풀린다(`mkCmp:false`).

### 3. 「담은 옷」 카드(빌드 원본 `sn:by?by+' 피드에서'`)

- 피드에서 담은 옷 카드의 판매처 자리에 「<아이디> 피드에서」. 앱은 아이디가 없어 「<닉네임> 피드에서」 다(plan_T18 결정 8).
- 피드 출처가 있으면 브랜드보다 앞선다.

### 4. 「계정 삭제」(빌드 원본 `v24row`)

- 줄 「공유 링크 1개」, 배지 「바로 공유 종료돼요」. 골드 줄과 이미지 줄 사이에 있다.

### 5, 8. 설정 「계정」 칸(`17_settings_tools.png`)

- 「비공개 베타 테스트 초대」, 설명 「초대 코드로 들어왔어요」, 배지 「참여 중」. 1차 출시 범위일 때만 있다.
- 「구매 내역 복원」, 설명 「휴대폰을 바꿨거나 충전한 골드가 안 보일 때 눌러요」, 오른쪽 `›`.

### 6. 「프로필 편집」 닉네임 겹침(`22_profile_dup.png`)

- 이름 칸 테두리가 빨강(#B42318)이고, 칸 바로 아래에 빨간 13px 글 「이미 사용 중인 닉네임이에요」. 토스트는 없다.
- 이름 칸에 글자를 고치면 빨간 테두리와 글이 사라진다.

### 7. 충전 시트 닫기(빌드 원본 `gc.close`)

- 「얼마나 충전할까요?」 시트를 결제 없이 닫으면 알림 「결제하지 않았어요」.

### 9. 「생성 공급사」(`18_prov_sheet.png`, `23_result_provider.png`)

- 시트 제목 「생성 공급사」, 설명 「「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요」.
- 가짜 공급사 이름 「개발 서버 가짜 공급사」. 고른 뒤 알림 「다음 완성 룩부터 ○○로 만들어요」.
- 완성 룩 화면은 「AI로 만든 이미지」 아래에 「생성 공급사: ○○」 를 둔다. 가짜 공급사면 이 줄이 없다.

## 결정과 버린 안

- 결정 1. 코디 옷 시트는 「추천 코디」, 「최근 입혀 본 코디」 두 탭을 늘 그린다.
  - `tab` 을 `props.tab` 그대로 쓴다. 최근 코디가 0건이고 「최근 입혀 본 코디」 를 고르면 목록 자리에 「아직 입혀 본 코디가 없어요」 를 보인다.
  - 0건 글은 `packages/outfit` 에 상수 `RECENT_OUTFITS_EMPTY` 로 둔다. 1차 출시 화면이지만 묶음 D 문구 항목이라 바꾼다.
- 결정 2. 트윈 마켓 무대에 「전후 비교」 와 「되돌리기」 를 더한다. plan_T22 결정 9 와 부딪치지 않는다.
  - 까닭: 결정 9 는 「같은 카드를 다시 누르면 벗는다, 저장하지 않는다」 만 정했다. 두 단추는 그 위에 한 번에 보기와 한 번에 벗기를 더한다. 이 계획이 결정 9 의 화면 목록에 두 단추를 더한다.
  - 상태 `comparing`(참, 거짓)을 화면에 둔다. 참이면 `stageParams` 가 `trying` 을 얹지 않은 `viewing.params` 다.
  - `trying` 이 비면 두 단추를 그리지 않고 `comparing` 을 거짓으로 돌린다. 칩을 바꾸거나 카드를 눌러도 `comparing` 을 거짓으로 돌린다.
  - 「되돌리기」 는 `trying` 을 비우고 알림 「되돌렸어요」 를 띄운다. 장바구니와 찜은 그대로다.
  - 문구 상수 `MARKET_COMPARE`(「전후 비교」), `MARKET_COMPARE_OFF`(「적용 보기」), `MARKET_TRY_RESET`(「되돌리기」), `MARKET_TRY_RESET_DONE`(「되돌렸어요」)는 `packages/market` 에 둔다.
- 결정 3. 게시물에서 담은 「담은 옷」 의 출처를 기기 판 20 으로 남긴다.
  - 판 20 `addGarmentFeedSource`(`packages/wardrobe`): `garment_sources` 에 `feed_user_id TEXT`, `feed_nickname TEXT` 두 칸을 더한다. 옛 줄은 빈 값이다.
  - `NewGarment` 에 `feedSource?: { userId: string; nickname: string }` 을 더하고 `insertGarment` 가 `sample_key` 처럼 적는다.
  - 새 `listGarmentFeedSources(db, ids)` 가 옷 ID 별 출처를 읽는다. `Garment` 꼴은 바꾸지 않는다. 옷을 쓰는 곳이 많아서다.
  - `keepSamplesInCloset(picked, feedSource?)` 가 출처를 넘긴다. 이미 옷장에 있던 견본 옷은 출처를 바꾸지 않는다.
  - `PublicWornSheetOptions` 에 `fromFeed?: { userId; nickname }` 를 더한다. 남의 프로필과 대표 룩 화면은 넘기지 않는다.
  - 게시물 상세는 142줄 한 문장만 고친다: `fromFeed: post.author.isMe ? undefined : { userId: post.author.userId, nickname: post.author.name }`. 그 밖의 줄은 묶음 E 가 고치므로 건드리지 않는다.
  - 판매처 글은 도메인 함수 `wantedSellerLabel({ brand, linkUrl, feedNickname })` 이 정한다. 피드 출처가 있으면 「<닉네임> 피드에서」, 없으면 브랜드, 그다음 링크 주소, 모두 없으면 null 이다.
  - 숨기기: 옷 목록을 먼저 그리고, 출처 글은 글쓴이 프로필(`/v1/users/:userId/profile`)을 글쓴이마다 한 번 읽어 늦게 붙인다. 프로필을 볼 수 있을 때만 그 프로필의 지금 닉네임을 쓴다. 어느 쪽이든 차단한 사이, 계정 삭제, 비공개 전환, 읽기 실패나 시간 초과면 글을 숨긴다.
  - 출시 범위가 `second` 가 아니면 피드 출처 글을 그리지 않는다. 출처 칸은 그대로 남아 다시 2차가 되면 보인다.
  - 기기에 적어 둔 닉네임은 화면에 쓰지 않는다. 글쓴이가 닉네임을 바꾸면 새 닉네임이 보이고, 옛 닉네임을 다른 사람이 가져가도 그 사람을 가리키지 않는다.
- 결정 4. 「계정 삭제」 에 「공유 링크 N개」 줄과 배지 「바로 공유 종료돼요」 를 더한다.
  - `deletionNoticeRows(paidBalance, retentionDays, openLinks)` 셋째 인자를 더한다. 열린 링크가 1개 이상일 때만 줄을 넣고, 0 이거나 읽지 못하면(null) 넣지 않는다.
  - 자리는 와이어프레임처럼 골드 줄 다음, 「AI 업체에 보낸 기록」 앞이다. 앱에는 「완성 룩 이미지와 옷 이미지」 줄이 따로 없어 이 자리가 가장 가깝다.
  - 화면은 `loadMyShareLinks()` 와 `openLinkCount` 를 다른 두 값과 함께 읽는다.
- 결정 5. 설정 「구매 내역 복원」 줄에 설명 「휴대폰을 바꿨거나 충전한 골드가 안 보일 때 눌러요」 와 `›` 를 더한다. 접근 이름은 「구매 내역 복원」 으로 둔다. 기존 e2e 가 이 이름으로 찾는다.
- 결정 6. 「프로필 편집」 닉네임 겹침은 시트 안에서 알린다.
  - `useProfileEditor` 가 `nameTaken` 상태를 둔다. `taken` 이면 토스트를 띄우지 않고 `nameTaken = true` 로 시트에 넘긴다.
  - `ProfileEditSheet` 는 `nameError` 가 있으면 이름 칸 테두리를 `#B42318` 로 바꾸고 칸 바로 아래에 「이미 사용 중인 닉네임이에요」 를 `role="alert"` 로 보인다.
  - 이름 칸 글자가 바뀌거나 시트를 닫으면 `nameTaken` 을 거짓으로 돌린다. 문구는 `packages/profile` 상수 `NICKNAME_TAKEN` 으로 둔다.
- 결정 7. 충전 시트(「얼마나 충전할까요?」)를 결제 없이 닫으면 알림 「결제하지 않았어요」 를 띄운다.
  - `close()` 가 지금 단계가 `pick` 이면 `end({ kind: "closed" }, CHARGE_NOT_PAID)` 를 부른다. 가입 시트(`join`)를 닫을 때는 알림이 없다.
  - 부르는 쪽 `onEnd` 가 `false` 를 내면 알림을 띄우지 않는 규칙은 그대로다. 옷장 칸과 마켓 시트는 앞 시트를 다시 열고 알림도 보인다.
  - `CHARGE_NOT_PAID = "결제하지 않았어요"` 를 `packages/generation` 의 `gold-charge.ts` 에 둔다. 「결제가 취소됐어요. 골드는 그대로예요」 는 결제 창에서 취소한 때의 문구로 그대로 둔다.
- 결정 8. 설정 「비공개 베타 테스트 초대」 줄은 `PRIVATE_BETA` 가 참이고 `useReleaseScope().scope === "first"` 일 때만 그린다. 2차 출시 범위에서는 숨긴다.
- 결정 9. 「생성 공급사」 문구 셋과 완성 룩 줄
  - `PROVIDER_SHEET_NOTE` 를 「「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요」 로 바꾼다.
  - `PROVIDER_CHOSEN` 상수를 함수 `providerChosenMessage(name)` 로 바꾼다. 값은 `다음 완성 룩부터 ${name}로 만들어요` 다.
  - `providerDisplayName("fake")` 를 「개발 서버 가짜 공급사」 로 바꾼다.
  - `generatedByNote` 는 공급사가 `fake` 이면 null 이다. 완성 룩 화면은 그대로 null 이면 줄을 그리지 않는다.
  - 시험 빌드 조건(`canChooseTestProvider()`)과 「AI로 만든 이미지」(`AI_IMAGE_NOTE`) 한 줄은 그대로다. 「AI 생성」 딱지는 만들지 않는다.

버린 안
- 「최근 입혀 본 코디」 가 0건이면 탭을 숨기기(지금 앱): 와이어프레임과 다르고 사용자가 이 기능이 있는지 모른다.
- 트윈 마켓 「되돌리기」 를 카드 하나씩 벗기기로 만들기: 카드를 다시 누르면 이미 하나씩 벗는다. 와이어프레임은 모두 벗기다.
- 와이어프레임 무대 왼쪽 아래 「입어 보는 중 N」 알약과 「입어 보는 중」 시트도 더하기: 남은 차이 조사 항목에 없다. 이번 묶음에서 빼고 위험 5 에 적는다.
- 「담은 옷」 출처를 `garments` 표에 두기: 출처는 넣은 길 정보라 `garment_sources` 가 맞다. 옷을 옮기거나 고쳐도 남는다.
- 출처를 서버에 두기: 옷장은 기기 정본이고 지시가 서버 판 없음이다.
- `Garment` 꼴에 출처 칸 더하기: 옷 꼴을 만드는 시험과 화면이 많아 바꿀 곳이 커진다. 옷장 칸만 출처를 쓴다.
- 차단한 사용자의 출처도 그대로 보이기: 남의 이름이 보이는 자리라 차단을 따른다.
- 「○○으로」 받침에 따라 고르기: 와이어프레임 문구가 「로」 로 고정이고, 공급사 이름이 모두 라틴 글자라 받침 판정이 맞지 않는다.
- 가짜 공급사 줄 설명을 「코디 무대 그림을 그대로 결과로 돌려줘요」 로 바꾸기: 조사 항목은 문구 셋이다. 지금 줄 설명 「한 장 약 N원」 은 공급사 값 비교에 쓰여 그대로 둔다.
- 설정 「개인정보 처리방침」 설명, 간편 가입 제목: 기획자 결정으로 앱 문구를 둔다.

## 판정 가능한 DoD

- [x] D1 [단위] `packages/wardrobe`: 판 20 뒤 `insertGarment` 에 `feedSource` 를 주면 `listGarmentFeedSources` 가 그 옷의 사용자 ID 와 닉네임을 돌려주고, 주지 않은 옷과 판 20 전 옷은 출처가 없다. `wantedSellerLabel` 은 피드 출처를 브랜드와 링크보다 먼저 「리아 피드에서」 로 내고, 모두 없으면 null 이다.
- [x] D2 [단위] `packages/safety`: `deletionNoticeRows(1200, 30, 2)` 는 「충전한 골드 1,200」 다음, 「AI 업체에 보낸 기록」 앞에 「공유 링크 2개」 와 「바로 공유 종료돼요」 줄을 둔다. 셋째 값이 0 이거나 null 이면 그 줄이 없다.
- [x] D3 [단위] `packages/generation`: `providerDisplayName("fake", …)` 는 「개발 서버 가짜 공급사」, `providerChosenMessage("Google Gemini")` 는 「다음 완성 룩부터 Google Gemini로 만들어요」, `generatedByNote("fake", …)` 는 null, `generatedByNote("seedream", "BytePlus Seedream")` 는 「생성 공급사: BytePlus Seedream」 이다.
- [x] D4 [웹화면] 새 기기(최근 코디 0건)에서 피팅룸 「코디」 옷 시트를 목록 전체로 올리면 「추천 코디」 와 「최근 입혀 본 코디」 탭이 둘 다 보이고 「추천 코디」 가 켜져 있다. 「최근 입혀 본 코디」 를 누르면 카드 자리에 「아직 입혀 본 코디가 없어요」 가 보인다. 추천 코디 카드 하나를 누른 뒤 「최근 입혀 본 코디」 를 누르면 그 코디 카드가 보인다. `11_coordi_recent_tab.png` 와 비교한다.
- [x] D5 [웹화면] 트윈 마켓에서 헤어 카드 하나를 눌러 입어 보면 무대 오른쪽 아래에 「전후 비교」 와 「되돌리기」 가 보인다. 「전후 비교」 를 누르면 무대 머리가 입어 보기 전으로 돌아가고 단추가 「적용 보기」 가 된다. 「적용 보기」 를 누르면 입어 본 머리와 「전후 비교」 로 돌아온다.
- [x] D6 [웹화면] 트윈 마켓에서 헤어와 메이크업을 하나씩 입어 본 뒤 「되돌리기」 를 누르면 알림 「되돌렸어요」 가 뜨고, 두 카드의 「입어 보는 중」 꼬리표와 두 단추가 사라지며, 장바구니 아래 줄은 그대로다. 아무것도 입어 보지 않은 처음 화면에는 두 단추가 없다.
- [x] D7 [웹화면] 2차 출시 범위에서 계정 A 가 계정 B(「리아」)의 게시물 상세 「이 사진의 옷」 시트에서 「옷장에 담기」 를 누르고 옷장 「담은 옷」 으로 가면, 담은 견본 옷 카드의 판매처 자리에 「리아 피드에서」 가 보인다. 기기 판이 20 이다.
- [x] D8 [웹화면] D7 뒤 A 가 B 를 차단하고 옷장 「담은 옷」 을 다시 열면 그 카드에 「리아 피드에서」 가 없다. 차단을 풀면 다시 보인다. e2e 가 출시 범위를 `first` 로 주면 글이 없다. 룩북 크게 보기와 남의 프로필 시트에서 담은 견본 옷 카드에는 출처 글이 없다.
- [x] D9 [웹화면] 공유 링크를 둘 만든 계정이 설정 「계정 삭제」 를 열면 「공유 링크 2개」 줄과 배지 「바로 공유 종료돼요」 가 보인다. 링크를 모두 공유 중지한 계정에는 그 줄이 없다.
- [x] D10 [웹화면] 가입한 계정의 설정 「계정」 칸 「구매 내역 복원」 아래에 「휴대폰을 바꿨거나 충전한 골드가 안 보일 때 눌러요」 와 오른쪽 `›` 가 보이고, 누르면 지금처럼 복원한다. `17_settings_tools.png` 와 비교한다.
- [x] D11 [웹화면] 「프로필 편집」 이름 칸에 이미 쓰는 닉네임을 넣고 「저장」 을 누르면 시트가 열린 채 이름 칸 테두리가 빨강이 되고 칸 바로 아래에 「이미 사용 중인 닉네임이에요」 가 보이며, 토스트는 뜨지 않는다. 이름 칸 글자를 하나 지우면 빨간 테두리와 글이 사라진다. 마이와 설정 프로필 카드 두 길 모두 같다. `22_profile_dup.png` 와 비교한다.
- [x] D12 [웹화면] 가입한 계정이 마이 「충전」 으로 「얼마나 충전할까요?」 시트를 열고 「닫기」 를 누르면 알림 「결제하지 않았어요」 가 뜨고 골드가 그대로다. 가입 전 「결제하려면 가입해요」 시트를 닫을 때는 이 알림이 없다.
- [x] D13 [웹화면] 가입한 계정의 설정에서 e2e 가 출시 범위를 `first` 로 주면 「비공개 베타 테스트 초대」, 「초대 코드로 들어왔어요」, 「참여 중」 이 보이고, `second` 면 그 줄이 없다.
- [x] D14 [웹화면] 시험 빌드 설정 「생성 공급사」 줄과 시트에 「개발 서버 가짜 공급사」 와 설명 「「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요」 가 보인다. 가짜 공급사를 고르면 알림 「다음 완성 룩부터 개발 서버 가짜 공급사로 만들어요」 가 뜬다. `18_prov_sheet.png` 와 비교한다.
- [x] D15 [웹화면] 가짜 공급사로 만든 완성 룩 화면 사진 아래에 「AI로 만든 이미지」 한 줄만 있고 「생성 공급사:」 로 시작하는 줄은 없다. 「AI 생성」 딱지도 없다.
- [x] D16 [명령] `pnpm verify:fast` 통과. 관련 e2e(`coordi`, `coordi-v27`, `coordi-ux6`, `outfit-adjust`, `twin-market`, `feed-posts`, `closet`, `closet-v27`, `closet-slots`, `account-deletion`, `gold-charge`, `profile-edit`, `twin-entry-settings`, `provider-choice`, `generate`, `blocks`, 새 `e2e/fitting-settings-w4d.spec.ts`) 로컬 통과. 서버를 바꾸지 않아 `test:db` 는 돌지 않는다. PR CI `verify` 통과.

## 바꿀 파일과 새 파일

- 기기 판과 옷장: `packages/wardrobe/src/application/garment-store.ts`(판 단계 `addGarmentFeedSource`, `feedSource` 쓰기, `listGarmentFeedSources`), `packages/wardrobe/src/domain/closet.ts`(`wantedSellerLabel`), 둘의 시험, `packages/wardrobe/src/index.ts`, `apps/mobile/src/composition/migrations.ts`(판 20), `apps/mobile/src/composition/wardrobe.ts`(`loadCloset` 이 출처와 차단을 붙임), `apps/mobile/src/composition/lookbook.ts`(`keepSamplesInCloset` 출처 인자), `apps/mobile/src/ui/public-worn-sheet.tsx`(`fromFeed`), `apps/mobile/app/(tabs)/fitting/closet.tsx`(판매처 글), `apps/mobile/app/post/[postId].tsx`(142줄 한 문장만).
- 피팅룸: `apps/mobile/src/ui/coordi-garment-sheet.tsx`, `packages/outfit`(0건 문구), `apps/mobile/app/twin-market/index.tsx`, `packages/market`(문구 넷).
- 설정과 마이: `apps/mobile/app/settings.tsx`, `apps/mobile/app/account-deletion.tsx`, `packages/safety/src/domain/account-deletion.ts`와 시험, `apps/mobile/src/ui/use-profile-editor.tsx`, `apps/mobile/src/ui/profile-sheets.tsx`, `packages/profile`(문구), `apps/mobile/src/ui/gold-charge.tsx`, `packages/generation/src/domain/gold-charge.ts`, `packages/generation/src/domain/provider-choice.ts`와 시험, `apps/mobile/src/ui/test-provider-sheet.tsx`.
- 기존 e2e 고치기: `e2e/provider-choice.spec.ts`(P1 문구, P3 를 「가짜면 줄 없음」 으로), `e2e/twin-entry-settings.spec.ts` D10(`first` 범위를 주고 본다).
- 새 e2e `e2e/fitting-settings-w4d.spec.ts`(D4~D15). 증거 `docs/plans/evidence/W4D/`, 와이어프레임 증거 `docs/plans/evidence/W4D/wf/`.
- `GLOSSARY.md`: 「전후 비교」, 「적용 보기」, 「되돌리기」(트윈 마켓), 「<닉네임> 피드에서」(`feed_nickname`), 「결제하지 않았어요」 줄을 구현 첫 커밋에 먼저 더한다.
- 서버, `docs/roadmap.md`, 훅과 CI 설정은 고치지 않는다.

## subtask 순서

- W4D-1 GLOSSARY 와 와이어프레임 증거 찍기(`cap.mjs` 로 트윈 마켓 입어 보는 중, 「계정 삭제」, 「담은 옷」 카드, 충전 닫기 알림).
- W4D-2 문구만 바꾸는 항목: 4, 5, 6, 7, 8, 9 와 단위 시험, 기존 e2e 고치기 (D2, D3, D9~D15).
- W4D-3 피팅룸: 1, 2 (D4~D6).
- W4D-4 기기 판 20 과 「<닉네임> 피드에서」, 차단 숨김 (D1, D7, D8).
- 마감: 새 e2e 와 관련 e2e 전부, 증거 판정 (D16). 바꾼 줄이 300줄을 넘으면 PR 본문에 아홉 항목을 한 묶음으로 낸 까닭을 쓴다.

## 화면 테스트 시나리오

- 준비: 이 worktree 에서 `COMPOSE_FILE="docker-compose.yml:<scratchpad>/compose-bridge.yml" COMPOSE_PROJECT_NAME=nuno-w4d NUNO_E2E_PORT=8871 NUNO_E2E_API_PORT=9571 NUNO_DB_PORT=54771 NUNO_TEST_DB_PORT=54772 NUNO_TEST_RESTORE_PORT=54773 NUNO_TEST_S3_PORT=39371` 로 e2e 서버를 띄운다. 8787, 54329, 8090 은 쓰지 않는다. 8871 이 쓰이면 다른 빈 포트를 고른다.
- D4: 새 저장소로 「코디」 → 옷 시트 목록 전체 → 두 탭 → 「최근 입혀 본 코디」 → 0건 글 → 「추천 코디」 카드 → 「최근 입혀 본 코디」 → 카드 하나.
- D5, D6: 피팅룸 「트윈」 → 「트윈 마켓」 카드 「둘러보기」 → 두 단추 없음 → 헤어 카드 → 「전후 비교」 → 「적용 보기」 → 「메이크업」 칩, 카드 → 「되돌리기」 → 알림, 꼬리표와 단추 사라짐, 아래 줄 그대로.
- D7, D8: 계정 B 로 견본 옷 룩 게시물을 올려 둔다 → A 로 그 게시물 상세 → 「이 사진의 옷」 → 「옷장에 담기」 → 「옷장에서 보기」 → 카드 「리아 피드에서」 → 게시물 「⋯」 차단 → 옷장 다시 열기 → 글 없음 → 설정 「차단 목록」 해제 → 글 다시 보임 → 출시 범위 `first` → 글 없음. 룩북 크게 보기 「옷장에 담기」 로 담은 옷에 글이 없는지 본다. 글쓴이가 닉네임을 바꾸면 새 닉네임, 글쓴이가 나를 차단하거나 계정 삭제를 신청하면 글 없음을 본다. 남의 프로필 대표 룩의 입은 옷 시트로 담은 옷에도 글이 없는지 본다.
- D9: 공유 링크 둘 → 설정 「계정 삭제」 → 줄과 배지 → 「내 공유 링크」 에서 둘 다 공유 중지 → 「계정 삭제」 다시 → 줄 없음.
- D10, D13: 가입 → 설정 → 계정 칸 → 범위 `first`, `second` 각각 스크린숏.
- D11: 둘째 계정으로 닉네임 「하린」 을 차지해 둔다 → 첫 계정 마이 「프로필 편집」 → 이름 「하린」 → 「저장」 → 빨간 테두리와 글 → 한 글자 지우기 → 사라짐 → 설정 프로필 카드로 한 번 더.
- D12: 가입 → 마이 「충전」 → 「닫기」 → 알림과 골드. 로그아웃 상태에서 「골드 충전」 → 가입 시트 닫기 → 알림 없음.
- D14, D15: 시험 빌드 설정 「생성 공급사」 → 시트 → 가짜 공급사 → 알림 → 「이대로 입히기」 로 완성 룩 → 사진 아래 줄.
- 매 항목 스크린숏을 `docs/plans/evidence/W4D/` 에 두고 Read 로 열어 `wf-v34/shots34/` 와 `evidence/W4D/wf/` 의 와이어프레임 화면과 비교해 판정한다. 콘솔과 네트워크 오류도 본다.

## 위험과 되돌리는 법

- 1. 기기 판 20 은 되돌릴 수 없다. 빈 칸 둘만 더해 옛 줄과 옛 앱 동작에 영향이 없다. 다른 갈래가 20 을 먼저 머지하면 다음 빈 번호로 옮기고 PR 본문에 적는다.
- 2. 출처 글은 글쓴이 프로필을 읽을 수 있어야 보인다. 글쓴이가 비공개로 바꾸면 출처 글도 숨는다.
- 3. 피드 출처 옷이 있으면 「담은 옷」 칸을 열 때 글쓴이 수만큼 프로필을 서버에서 읽는다. 옷 목록은 기다리지 않고, 오프라인이면 출처 글만 숨는다(닫힘 쪽으로 실패).
- 4. 충전 시트를 닫은 뒤 옷장 칸이나 마켓 골드 시트가 다시 열리면서 「결제하지 않았어요」 알림이 함께 뜬다. 와이어프레임 흐름과 같지만 두 겹으로 보이면 그 두 호출만 `onEnd` 에서 `false` 를 내게 바꾼다.
- 5. 와이어프레임 트윈 마켓의 「입어 보는 중 N」 알약과 「입어 보는 중」 시트는 이번 묶음에 없다. 남은 차이로 메인 세션에 알린다.
- 6. 게시물 상세 파일은 묶음 E 도 고친다. 이 묶음은 142줄 한 문장만 바꿔 충돌을 줄인다. 충돌이 나면 나중에 머지하는 쪽이 그 한 문장을 다시 얹는다.
- 7. 다른 worktree 와 함께 돌릴 때 위 포트, `COMPOSE_PROJECT_NAME=nuno-w4d`, bridge 파일을 반드시 붙인다. e2e 가 덮어쓴 다른 Task 증거 그림은 `git checkout` 으로 되돌리고, 추적되지 않던 증거 png 는 지우지도 커밋하지도 않는다.

## 구현 중 바뀐 것

- 다각도 계획 리뷰는 하지 않고 구현했다. 대신 착수 때 와이어프레임 v34 빌드 원본과 다시 대조했다.
  - 아홉 항목의 문구와 자리가 계획과 같았다. 빠진 항목은 없었다.
  - 증거가 없던 네 화면은 `cap.mjs` 로 찍어 `evidence/W4D/wf/` 에 두었다. 트윈 마켓 입어 보는 중과 전후 비교, 되돌린 뒤 알림, 「계정 삭제」, 충전 시트다.
  - 「담은 옷」 칸은 v34 화면에서 피드 출처 카드가 첫 화면에 보이지 않아, 빌드 원본의 `sn: by + ' 피드에서'` 를 기준으로 삼았다.
  - 충전 시트를 닫은 뒤 알림은 찍는 사이에 사라져 그림이 없다. 빌드 원본 `gc.close` 의 `toast('결제하지 않았어요')` 를 기준으로 삼았다.
- `deletionNoticeRows` 의 셋째 인자는 기본값 null 로 두었다. 기존 호출과 시험은 그대로 두 인자다.
- 「구매 내역 복원」 줄은 접근 이름을 「구매 내역 복원」 으로 고정했다. 복원 중에는 `›` 자리에 도는 표시가 온다.
- 이번 결정으로 깨진 기존 e2e 두 개를 더 고쳤다.
  - `ux3-frame.spec.ts` Y24, Y25: 「비공개 베타 테스트 초대」 줄을 보려고 출시 범위를 `first` 로 준다.
  - `account-deletion.spec.ts` D24: 뒤에 남은 설정 「구매 내역 복원」 설명에도 「충전한 골드」 가 있어, 줄 머리(`/^충전한 골드/`)로 찾는다.
- 새 e2e 는 `e2e/ci-specs.txt` 에 넣지 않았다. 문구와 표시를 맞춘 화면이고, 돈과 안전의 핵심 흐름은 이미 목록의 `gold-charge`, `account-deletion`, `blocks`, `feed-posts` 가 덮는다.
- 시험에서 쓰는 닉네임은 뒤에 임의 꼬리가 붙어 길다. 그래서 D7 그림의 「리아-… 피드에서」 는 한 줄로 잘려 보인다. 실제 닉네임 길이(20자 이내)에서는 와이어프레임처럼 한 줄에 들어간다.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | `packages/wardrobe/src/application/feed-source.test.ts` 넷: 판 20 뒤 출처 읽기, 판 20 전 옷 출처 없음, 「리아 피드에서」 가 브랜드보다 먼저, 브랜드, 링크, null 순서 |
| D2 | 통과 | `account-deletion.test.ts` 「열린 공유 링크가 있으면…」, 「0개이거나 읽지 못하면…」 |
| D3 | 통과 | `provider-choice.test.ts`: 「개발 서버 가짜 공급사」, 「다음 완성 룩부터 Google Gemini로 만들어요」, 가짜면 null, Seedream 줄 |
| D4 | 통과 | 새 e2e D4. `D4-1-two-tabs`, `D4-2-recent-empty`, `D4-3-recent-one` 을 와이어프레임 `11_coordi_recent_tab` 과 비교: 두 탭, 굵은 글자, 회색 0건 글이 같다 |
| D5 | 통과 | 새 e2e D5, D6. `D5-1-trying`, `D5-2-compare` 를 `wf-market-trying`, `wf-market-compare` 와 비교: 무대 오른쪽 아래 흰 알약 둘, 「적용 보기」 로 바뀜, 무대 머리가 입기 전 모습 |
| D6 | 통과 | `D6-0-no-buttons`(단추 없음), `D6-1-two-trying`, `D6-2-reset`(알림 「되돌렸어요」, 꼬리표와 단추 없음, 「장바구니 1개 20골드」 그대로)를 `wf-market-reset` 과 비교 |
| D7 | 통과 | 새 e2e D7, D8 둘. `D7-1-closet-feed-source` 에 「리아-… 피드에서」. `/dev/storage` 「판 번호: 20」. `D7-2-renamed-source`: 글쓴이가 닉네임을 바꾸면 새 닉네임이 보인다(출처 글은 글쓴이 프로필의 지금 닉네임을 늦게 붙인다) |
| D8 | 통과 | `D8-1-blocked`(내가 차단하면 없음), `D8-2-unblocked`(차단 해제 뒤 다시 보임), `D8-3-first-scope`(1차 범위 없음), `D8-4-lookbook-no-source`(룩북 크게 보기에서 담은 옷 없음), `D8-5`, `D8-6-profile-no-source`(남의 프로필 대표 룩의 입은 옷 시트에서 담은 옷 없음), `D8-7-blocked-by-author`(글쓴이가 나를 차단하면 없음), `D8-8-author-deleted`(글쓴이가 계정 삭제를 신청하면 없음) |
| D9 | 통과 | 새 e2e D9. `D9-1-links-two` 를 `wf-delete-account` 와 비교: 「공유 링크 2개」 와 배지 「바로 공유 종료돼요」, AI 업체 줄 앞. `D9-2-links-none` 은 줄 없음 |
| D10 | 통과 | 새 e2e D10, D13. `D10-D13-1-first-scope` 를 `17_settings_tools` 와 비교: 설명 줄과 `›`. 누르면 「구매 내역을 확인했어요. 빠진 골드는 없어요」 |
| D11 | 통과 | 새 e2e D11. `D11-1-my-taken`, `D11-3-settings-taken` 을 `22_profile_dup` 과 비교: 빨간 테두리(`rgb(180, 35, 24)`), 칸 바로 아래 빨간 글, 토스트 없음. `D11-2`, `D11-4` 는 한 글자 지운 뒤 사라짐 |
| D12 | 통과 | 새 e2e D12. `D12-2-not-paid` 에 알림 「결제하지 않았어요」, 「내 골드 1골드」 그대로. 가입 시트를 닫을 때는 알림 0건 |
| D13 | 통과 | `D10-D13-1-first-scope`(1차 범위: 줄, 설명, 「참여 중」), `D13-2-second-scope`(2차 범위: 줄 없음). `twin-entry-settings.spec.ts` D10, `ux3-frame.spec.ts` Y24 도 1차 범위로 통과 |
| D14 | 통과 | 새 e2e D14, D15, `provider-choice.spec.ts` P1. `D14-1-provider-sheet` 를 `18_prov_sheet` 와 비교: 제목, 설명, 「개발 서버 가짜 공급사」 가 같다. 가짜 줄 설명은 결정 9 버린 안대로 「한 장 약 N원」 이다. `D14-2-provider-chosen` 알림 |
| D15 | 통과 | `D15-result-fake`, `provider-choice.spec.ts` P3: 「AI로 만든 이미지」 한 줄, 「생성 공급사:」 줄과 「AI 생성」 딱지 없음 |
| D16 | 통과(로컬) | `pnpm verify:fast` 통과(단위 시험 93개 파일 578건). 관련 e2e 20개 파일 98건 중 96건 통과, 깨진 2건(`account-deletion` D24, `ux3-frame` Y24)은 위 「구현 중 바뀐 것」 대로 고쳐 재실행 통과. 영향 확인 e2e 7개 파일 40건 통과. 서버를 바꾸지 않아 `test:db` 는 돌지 않았다. PR CI `verify` 는 PR 에서 본다 |
