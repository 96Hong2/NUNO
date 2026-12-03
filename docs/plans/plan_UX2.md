# plan_UX2: 완성 룩 화면, 공유, 피팅룸 무대 정리

> 로드맵 밖 작업: 기획자가 2026-12-04 아이폰 시뮬레이터 화면을 보고 직접 지시했다.
> 작성 2026-12-04, 상태: 완료(X15 기획자 확인 대기)

## 목표

완성 룩 화면과 공유 단계를 줄여 한 번에 공유되게 하고, 피팅룸 무대를 크게 보여 준다.
법적 의무가 아닌 표시는 모든 화면에서 지운다.

## 법적 판단 (2026-12-04 조사, 반증 한 번)

| 표시 | 판단 | 근거와 남기는 최소 표시 |
| --- | --- | --- |
| 「AI 생성」 | 필수 | 인공지능 기본법 제31조(2026-01-22 시행). 큰 딱지는 빼고 사진 바로 아래 작은 글자 「AI로 만든 이미지」 한 줄만 둔다. 공유로 밖에 나가는 사진은 서버가 사본에 굽는 작은 표시를 그대로 둔다 |
| 「안전 확인 완료」 | 필수 아님 | 모든 화면에서 지운다. 서버 접수 거절 판정은 그대로 둔다 |
| 결과 화면 「신고」 | 필수 아님 | Apple 심사 지침 1.2 는 신고 수단만 요구한다. 「결과가 이상해요」 에 「불쾌하거나 부적절해요」 사유를 더하고, 이 사유는 운영자 신고로 접수한다 |
| 공유 받는 화면의 신고와 차단 | 남김 | 공유 링크는 남이 보는 공개 화면이라 삭제 요청 경로(정보통신망법 제44조의2)와 차단(Apple 1.2)이 필요하다. 웹은 맨 아래 작은 글자 링크로 줄인다 |
| 공유 링크 만료 | 필수 아님 | 만료를 없앤다. 「공유 중지」 와 계정 삭제 때 사본 파기는 그대로 둔다 |

## 기획자 지시와 DoD

환경: 웹 화면은 Expo 웹(390x844), [iOS] 는 iPhone 18 Pro 시뮬레이터, 마지막에 기획자 아이폰에 다시 설치한다.

완성 룩 화면 (`app/generate/[jobId].tsx`)
- [ ] X1 [웹화면] 앱 어느 화면에도 「안전 확인 완료」 와 「✦ AI 생성」 딱지가 없다(`grep -rn "AI 생성\|안전 확인 완료" apps/mobile` 0건). 완성 룩, 홈 카드, 룩북 크게 보기, 룩북 전체 보기를 화면으로 본다. 완성 룩 사진과 룩북 크게 보기 사진 바로 아래에 회색 작은 글자 「AI로 만든 이미지」 한 줄이 있다.
- [ ] X2 [웹화면] 완성 룩 화면에 「신고」 버튼이 없다. 「결과가 이상해요」 는 「입은 옷」 목록이 다 나온 뒤 맨 아래 왼쪽에 있다.
- [ ] X3 [웹화면] 「결과가 이상해요」 시트에 「불쾌하거나 부적절해요」 가 있다. 이것을 골라 보내면 앱이 기존 `POST /v1/reports` 를 사유 `other` 로 불러 신고 표에 그 결과의 신고가 1건 생긴다(결과는 숨기지 않고, 운영자 알림은 기존 신고 경로). 다른 사유는 지금처럼 의견 표에만 남는다. 의견 표와 판 0023 은 바꾸지 않는다.
- [ ] X4 [웹화면] 아래 막대에 「저장한 룩은 나만 볼 수 있어요」, 「내 룩북에 저장하면 링크를 만들 수 있어요」 가 없다. 버튼 글자는 「룩북에 저장」, 「공유하기」 다. 다른 화면의 「내 룩북에 저장」 도 「룩북에 저장」 이고, 룩북 크게 보기의 공유 버튼과 「내 공유 링크」 빈 화면 글도 「공유하기」 다.

공유 (`share-link-button.tsx`, `app/share/*`, `packages/share`, `apps/api/src/share`)
- [ ] X5 [웹화면] 저장하지 않은 완성 룩에서 「공유하기」 를 누르면 「모든 룩」 에 저장된 뒤 바로 링크가 만들어진다. 룩북 칸이 다 차 저장이 막히면 기존 저장 실패 알림이 뜨고 링크는 만들지 않는다. 「링크를 만들기 전에 꼭 알아 두세요」, 만료일 칸, 「링크를 만들까요?」 는 나오지 않는다. `app/share/notice.tsx`, `app/share/[lookId].tsx`, `src/ui/share-confirm-sheet.tsx` 가 없다. 웹은 링크를 복사하고 「링크를 복사했어요」 알림을 띄운다.
- [ ] X6 [iOS] 시뮬레이터에서 「공유하기」 를 누르면 시스템 공유 시트가 열리고, 시트에 완성 룩 사진과 링크가 실린다(카카오톡, 링크 복사, 이미지 저장을 고를 수 있는 시트).
- [ ] X7 [DB] 새로 만든 공유 링크는 만료 시각이 없고, 만든 지 30일이 지나도 열린다. 이미 열려 있던 링크도 새 판에서 만료 시각을 지워 계속 열린다. 「공유 중지」 한 링크와 계정 삭제한 사용자의 링크는 닫힌다. 판 0017, 0019 는 고치지 않고 새 판 0024 로 바꾼다.
- [ ] X8 [웹화면] 공유 받는 웹 화면과 앱 안 받는 화면에 그림 밖에 따로 얹은 「AI 생성」 딱지와 만료일이 없다(사본 그림 안에 구운 작은 표시는 법적 의무라 남는다). 웹 화면 맨 아래에 작은 글자 「AI로 만든 이미지」 와 「신고」 링크가 있다. 「내 공유 링크」 카드에 만료일이 없고, 입은 옷은 쉼표마다 줄을 바꿔 한 줄에 하나씩 보이며 넷을 넘으면 「…」 로 줄인다.

피팅룸 코디 (`app/(tabs)/fitting/coordi.tsx`)
- [ ] X9 [웹화면] 피팅룸을 처음 열면 무대 높이가 지금보다 15% 크다(아래로 늘어남).
- [ ] X10 [웹화면] 아래 옷 목록을 누르거나 스크롤하면 무대가 지금 높이로 줄고, 무대(아바타 영역) 어디를 눌러도 다시 커진다. 무대의 옷을 누르면 옷 고르기 동작도 함께 일어난다. 손잡이로 옷 목록을 끝까지 올리는 동작은 그대로다.
- [ ] X11 [웹화면] 무대 버튼 글자는 「코디 추천」 이다. 누르면 「내 옷으로만 추천」, 「전체 옷장 추천」 을 고르는 시트가 뜬다. 「내 옷으로만 추천」 은 옷장 「내 옷」 에서만 고르고, 내 옷이 없으면 그렇다는 알림이 맨 앞 층에 뜬다. 내 옷을 모두 입고 있으면 「더 추천할 내 옷이 없어요」 알림이 「옷 추가」 없이 뜬다. 「전체 옷장 추천」 은 내 옷, 기본 제공 옷에서 고른다.
- [ ] X12 [웹화면] 추천 칸에 「기본 제공 옷에서 골랐어요」 가 없다.

공통
- [ ] X13 [명령] `pnpm verify:fast` 와 CI 필수 검사 `verify` 가 통과한다.
- [ ] X14 [사람] 와이어프레임 v32 에 X1~X12 가 반영된다(`~/Documents/부가업무/NUNO/2_와이어프레임/`).
- [ ] X15 [iOS] 머지한 main 을 빌드해 기획자 아이폰에 다시 설치하고 X1, X5, X9 화면이 바뀐 것을 본다.
- [ ] X16 [명령] PR A1, A2, B 를 squash 로 머지한다.

## 바꿀 것과 PR 단위

- PR A1 완성 룩 화면 정리(X1~X4, 판 없음): `app/generate/[jobId].tsx`, `src/ui/book-look-image.tsx`, `look-card.tsx`, `app/lookbook/[id].tsx`, `app/lookbook-grid/[id].tsx`, `generate-sheets.tsx`, `look-save-sheet.tsx`, `onboarding/look.tsx`, `packages/generation` 의견 사유 글자, `composition/generation.ts`, `GLOSSARY.md`. 시험: `result-feedback.spec.ts`, `make-look-v27.spec.ts`, `generate-upload.spec.ts`, `lookbook-worn.spec.ts`, `account-switch.spec.ts`, `main-flow.spec.ts`, `shell-v27`, `twin-reference`, `ux1.spec.ts` 의 「✦ AI 생성」 대기와 「내 룩북에 저장」 이름.
- PR A2 공유 한 번에(X5~X8, 새 판 0024): `share-link-button.tsx`, `composition/share.ts`, 새 어댑터 `adapters/share-sheet.ts`(웹 짝은 클립보드 복사), `app/share/*` 삭제, `share-confirm-sheet.tsx` 삭제, `packages/share`, `apps/api/src/share`(routes, public-routes, page), `app/l/[token].tsx`, `share-links.tsx`. 시험: `share-list.spec.ts`, `share-links.spec.ts`, `share-web.spec.ts`, `release-flow.spec.ts`, `release-attacks.spec.ts`, `share-link.test.ts`, `page.test.ts`, `share.db.test.ts`, `share-api.db.test.ts`.
- PR B 피팅룸(X9~X12): `coordi.tsx`, `coordi-garment-sheet.tsx`, `coordi-catalog.ts`, `packages/outfit` `suggest.ts`, `suggest-panel.tsx`, `GLOSSARY.md`. 시험: `coordi-v27.spec.ts`, `coordi.spec.ts`, `suggest.test.ts`.
- 와이어프레임 v32 는 저장소 밖이라 PR 이 없다.
- `GLOSSARY.md` 는 셋이 함께 고친다. 뒤에 머지하는 쪽이 앞 머지에 맞춰 고친다.

## 설계 결정

- 「이 화면 자체 필요없어」 는 공유 전 안내, 「여기서도」 는 공유 링크 만들기 화면이다. 「단계가 많으면 누가 써」 에 따라 두 화면을 모두 없앤다. 그래서 그 화면 카드의 쉼표 줄바꿈 지시는 「내 공유 링크」 카드에 옮겨 지킨다.
- 공유하려면 서버 룩이 있어야 한다. 그래서 저장하지 않은 룩은 「공유하기」 를 누를 때 「모든 룩」 에 먼저 저장한다.
- 공유는 새 의존성 없이 React Native `Share` 를 쓴다. 어댑터 `share-sheet.ts` 가 `expo-file-system` 으로 `/l/<토큰>/image.jpg`(서버가 표시를 구운 사본)를 캐시에 받아 `Share.share({ url: 파일, message: 링크 })` 를 부른다. 원격 주소를 넘기면 iOS 시트가 사진을 싣지 않기 때문이다. 화면은 `composition/share.ts` 함수만 부른다.
- 판 0024: `share_links.expires_at` 의 NOT NULL 을 풀고, 열린 링크의 만료 시각을 지운다. `nuno_create_share_link` 는 서명을 그대로 두고 일수 NULL 을 「만료 없음」 으로 받는다. `nuno_open_share_link` 는 `expires_at IS NULL OR expires_at > p_now` 로 연다. 서버 코드의 `expiresAt` 은 `Date | null` 이다.
- 부적절 신고는 의견 표를 바꾸지 않고 앱이 기존 신고 주소를 부른다. `packages/generation` 은 `packages/safety` 를 import 하지 않는다.
- 「내 옷으로만 추천」: `packages/outfit` `suggestionPool` 이 범위(`mine` 또는 `all`)와 후보마다 `owned` 를 받는다. `coordi-catalog.ts` 가 옷장 칸 값을 `owned` 로 싣는다. 범위 판정은 화면에 두지 않는다.
- 기기 표 「공유 전 안내 본 시각」 의 옮기기 단계는 머지된 판이라 지우지 않고 쓰지 않는다.
- T9 의 만료일 DoD 는 고치지 않고, 로드맵 T9 절에 「UX2 에서 만료를 없앰」 한 줄을 더한다.

## 위험과 되돌리는 법

- 공유 사본은 그대로 서버에 남는다. 만료가 없어 사본이 쌓이므로 「공유 중지」 와 계정 삭제 정리는 시험으로 지킨다.
- 개인정보 처리방침의 공유 링크 보유기간 문장은 「공유를 멈추거나 계정을 삭제할 때까지」 로 바꿔야 한다. 처리방침 원문은 저장소 밖이라 기획자 몫으로 남긴다.

## DoD 판정

| DoD | 판정 | 근거 |
| --- | --- | --- |
| X1 | 통과 | `grep -rn "AI 생성\|안전 확인 완료" apps/mobile` 0건. `make-look-v27.spec.ts` 가 완성 룩과 룩북 크게 보기의 「AI로 만든 이미지」 를, `ux1.spec.ts` 가 홈 카드와 기기 룩에 표시가 없음을 본다. `evidence/UX2/x1-x2-result-screen.png` |
| X2 | 통과 | `make-look-v27.spec.ts` 가 「신고」 없음과 입은 옷 목록 아래 왼쪽 「결과가 이상해요」 를 잰다 |
| X3 | 통과 | `result-feedback.spec.ts` 「불쾌하거나 부적절해요」 시험: 신고 표 1건(other), 의견 표 0건, 숨김 없음. `evidence/UX2/x3-*.png` |
| X4 | 통과 | 막대 안내 글 없음, 「룩북에 저장」, 「공유하기」 를 `make-look-v27.spec.ts`, `share-links.spec.ts` 가 본다 |
| X5 | 통과 | `share-links.spec.ts`: 저장하지 않은 룩의 「공유하기」 가 저장 뒤 링크 복사, 저장 실패면 링크 0건, 안내와 시트 없음. 세 파일 삭제. `evidence/UX2/x5-*.png` |
| X6 | 통과 (2026-12-04, iPhone 18 Pro 시뮬레이터) | main 958ad7e Release 빌드의 룩북 크게 보기에서 「공유하기」 를 누르면 시스템 공유 시트에 「1개의 이미지 및 1개의 링크」 가 실리고 「Copy」, 「Save Image」 가 보인다(`evidence/UX2/x6-ios-share-sheet.png`). 카카오톡은 시뮬레이터에 깔려 있지 않아 실기기에서 본다 |
| X7 | 통과 | `share.db.test.ts`: 일수를 비운 링크는 만료 없음, 30일과 3년 뒤에도 열림, 중지와 삭제 신청이면 닫힘, 판 24 적용 때 열린 링크만 만료 시각을 지움. `pnpm test:db` 통과 |
| X8 | 통과 | `share-web.spec.ts`, `share-page.db.test.ts`, `page.test.ts`: 딱지와 만료일 없음, 맨 아래 「AI로 만든 이미지」 와 「신고」. `share-list.spec.ts`: 카드 만료일 없음과 입은 옷 한 줄씩, 넷 뒤 「…」. `evidence/UX2/x8-*.png` |
| X9 | 통과 | Expo 웹 390x844 에서 무대 높이 354(전 308). `coordi-v27.spec.ts`, `evidence/UX2/X9-big-stage.png` |
| X10 | 통과 | 옷 칩을 누르면 308, 무대를 누르면 354 로 돌아옴을 화면에서 재고 `coordi-v27.spec.ts` 가 본다. `evidence/UX2/X10-base-stage.png` |
| X11 | 통과 | 범위 시트, 내 옷 없음 알림, 내 옷을 모두 입었을 때 알림을 `coordi.spec.ts`, `ux1.spec.ts` 와 화면으로 확인. `evidence/UX2/X11-*.png` |
| X12 | 통과 | 추천 칸 부제는 「전체 옷장에서 골랐어요」 또는 「내 옷에서 골랐어요」 뿐이다(화면 확인) |
| X13 | 통과 | PR 100, 101, 102 의 CI 필수 검사 `verify` 통과, 로컬 `pnpm verify:fast` 통과 |
| X14 | 통과 | `~/Documents/부가업무/NUNO/2_와이어프레임/NUNO 모바일 와이어프레임 v32.html`, html-wrapcheck 1440, 1640 통과 |
| X15 | 설치 완료, 기획자 확인 대기 | main 958ad7e Release 빌드를 기획자 아이폰(iPhone 17 Pro)에 `devicectl` 로 설치했다. 화면은 기획자가 본다 |
| X16 | 통과 | PR 100(32b9679), PR 102(f5ae878), PR 101(958ad7e) squash 머지 |
