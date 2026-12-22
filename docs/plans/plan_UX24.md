# plan_UX24: 한국어 아이폰에서 영어로 나오는 메뉴와 화면 읽어 주기 고치기

> 로드맵 밖 작업. 작성 2026-12-23, 상태: 완료(PR 190, main aacb21c)

## 무엇이 어긋나나

한국어로 쓰는 아이폰(시뮬레이터 `ko-KR`)에서 확인했다.

- 검색 칸의 글자를 두 번 누르면 「Cut」, 「Copy」, 「AutoFill」, 「Look Up」 메뉴가 영어로 뜬다. 고치기 전 그림은 `evidence/UX24/before-menu.png` 다.
- 화면 읽어 주기(VoiceOver)가 켜고 끄는 버튼 34곳의 상태를 읽지 않는다. 좋아요를 눌러도 눌렀는지 알 수 없다. 저장, 찜, 즐겨찾기, 필터 칩이 모두 같다.
- 「게시물 올리기」 의 「협찬이에요」 스위치에 이름이 없다.
- 진행 표시는 「알림을 불러오는 중」 대신 영어 「In progress」 로 읽힌다.
- 피팅룸 「룩북」 의 「홈 화면 룩」 시트 첫 칸에서 「기본 코디」 글자가 트윈의 검은 부츠와 겹쳐 읽히지 않는다.

- 「찜」 을 열면 목록을 읽는 동안 찜한 옷이 있어도 「옷 0」 칸 하나가 화면 폭 전체로 보인다. 읽고 나면 「옷」, 「꾸미기」 두 칸으로 바뀌어, 그 사이에 누르면 다른 칸이 눌린다. PR 188 의 CI 에서 `wishlist-likes.spec.ts` D12 가 이 때문에 한 번 실패한 것으로 본다.

사진 고르기 창과 권한 묻는 창은 아이폰이 따로 그려 지금도 한국어다.

## 원인과 결정

- 앱의 개발 언어가 Expo 기본값 `en` 이다. `app.json` 의 `ios.infoPlist` 에 한국어 앱으로 적는다. 화면 글자가 한국어뿐이라 다른 언어는 적지 않는다.
- react-native 는 `aria-pressed` 를 아이폰에 넘기지 않는다. 웹은 그대로 `aria-pressed`, 아이폰은 「선택됨」 으로 읽히는 `aria-selected` 를 주는 함수 `pressedState` 로 바꾼다. 린트가 `aria-pressed` 를 직접 쓰지 못하게 막는다.
- react-native 의 `Switch` 와 `ActivityIndicator` 는 `aria-label` 을 아이폰에 넘기지 않는다. 이름을 넘기는 부품 둘로 감싸고, 린트가 원래 부품을 막는다. 진행 표시는 이름을 직접 받지 못해, 이름을 단 칸으로 감싼다.
- 「기본 코디」 는 그림 아래 자기 줄을 갖는다.
- Face ID 안내 문구는 앱이 Face ID 를 쓰지 않는데 영어 기본 문장으로 들어가 있다. 넣지 않게 끈다.
- 「찜」 의 칸 줄은 목록을 읽은 뒤에 그린다. 자리는 비워 두어 아래 내용이 움직이지 않는다.
- 버린 안: `Pressable` 을 통째로 감싸기. 쓰는 곳이 수백 군데라 바뀌는 범위가 크다.

## DoD

- [x] R1 [iOS] 검색 칸의 편집 메뉴가 「오려두기」, 「복사하기」 처럼 한국어로 뜬다.
- [x] R2 [iOS] 좋아요를 누른 버튼과 고른 필터 칩이 접근성 정보에 선택됨으로 나온다. 누르지 않은 것은 나오지 않는다.
- [x] R3 [iOS] 「협찬이에요」 스위치와 진행 표시가 한국어 이름으로 읽힌다.
- [x] R4 「홈 화면 룩」 시트의 「기본 코디」 글자가 트윈 그림과 겹치지 않는다.
- [x] R5 웹의 접근성 값은 전과 같다. `aria-pressed` 를 직접 쓰거나 원래 `Switch`, `ActivityIndicator` 를 쓰면 린트가 막는다.
- [x] R6 「찜」 은 목록을 읽는 동안 「옷 0」 을 보이지 않는다. 읽은 뒤에는 칸과 수가 전과 같다.
- [x] R7 [명령] `pnpm verify:fast` 와 전체 e2e 가 통과한다.

## 바꿀 파일

- `apps/mobile/app.json`: 앱 언어, Face ID 문구 끄기.
- `apps/mobile/src/ui/pressed-state.ts`, `spinner.tsx`, `switch.tsx`(새 부품).
- `aria-pressed`, `ActivityIndicator`, `Switch` 를 쓰는 화면들: 이름만 바꾼다.
- `apps/mobile/src/ui/home-look-picker-sheet.tsx`, `eslint.config.mjs`.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| R1 | 통과(시뮬레이터) | 고치기 전 `evidence/UX24/before-menu.png`, 고친 뒤 `after-ios.png` 첫 칸 |
| R2 | 통과(시뮬레이터) | `a11y-after.txt`. 고른 칩 「전체」 와 누른 좋아요에 `Selected` 가 붙고, 누르지 않은 즐겨찾기에는 없다 |
| R3 | 통과(시뮬레이터) | `a11y-after.txt` 의 「협찬이에요」, 「룩북을 불러오는 중」 |
| R4 | 통과(시뮬레이터) | `after-ios.png` 둘째 칸 |
| R5 | 통과 | `aria-pressed`, 원래 `Switch`, `ActivityIndicator` 를 쓴 파일에서 린트 오류 셋을 확인했다. 웹 상태는 기존 e2e 가 `aria-pressed` 로 본다 |
| R6 | 통과 | `e2e/wishlist-likes.spec.ts` 「찜 목록을 읽는 동안에는」 |
| R7 | 통과 | `verify:fast` 통과. 전체 e2e 88파일 383건 가운데 381건이 바로 통과했다. 2건은 앱 밖의 까닭으로 실패해 파일째 다시 돌려 통과했다 |

## 전체 e2e 에서 다시 돌린 2건

- `garment-look-count.spec.ts`: 시험용 개발 서버가 무대 그림 코드를 처음 묶는 데 5.4초 걸려 기다림 5초를 넘겼다. 네 번 되풀이해 모두 통과했다. 출시 앱은 미리 묶여 있어 이 단계가 없다.
- `twin-reference.spec.ts` D14: 시험 도중 맥이 잠들어 네트워크가 멈췄다. 잠든 시각과 멈춘 시각이 같다. 다시 돌려 통과했다.
