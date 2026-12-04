# plan_UX4: 설정 「앱 초기화」

> 로드맵 밖 작업: 기획자가 2026-12-05 「설정에서 앱 초기화 가능하게 해줘. 처음부터 테스트해야할 때도 많으니까」 라고 지시했다.
> 작성 2026-12-05, 상태: 진행 중

## 목표

시험 빌드에서 설정의 「앱 초기화」 한 번으로 이 휴대폰을 새로 설치한 상태(첫 실행 간편 가입부터)로 되돌린다.

## DoD

- [ ] Z1 [웹화면] 개발 빌드와 시험 빌드(`EXPO_PUBLIC_DEV_SIGN_IN=1`)의 설정 맨 아래 「시험 도구」 묶음에 「앱 초기화」 가 있다. 로그인 전후 둘 다 보인다. 출시 빌드에는 없다.
- [ ] Z2 [웹화면] 「앱 초기화」 를 누르면 확인 시트(제목 「앱 초기화」, 지우는 것 한 줄, 빨간 「초기화」 버튼)가 뜬다. ×나 바깥을 눌러 닫으면 아무것도 지우지 않는다.
- [ ] Z3 [웹화면] 「초기화」 를 누르면 옷 그림 파일, 기기 DB 모든 표, 로그인 세션, 시험 로그인 값, 간편 가입 기억이 지워지고 첫 실행 「간편 가입」 화면으로 간다. 다시 가입하면 옷장, 코디, 룩, 트윈 꾸미기가 비어 있다. 서버 계정과 서버 룩북은 지우지 않는다(로그인돼 있었으면 먼저 로그아웃을 시도한다).
- [ ] Z4 [명령] `pnpm verify:fast` 와 CI `verify` 통과.
- [ ] Z5 [iOS] 기획자 아이폰에 다시 설치한다.

## 바꿀 곳

- 새 `apps/mobile/src/composition/app-reset.ts`: `canResetApp()`, `resetApp()`. account, outfit, profile, twin, wardrobe composition 을 묶는 자리라 account.ts 에 두면 순환 import 가 생겨 따로 둔다.
- `outfit.ts` `forgetOutfitMemory`, `wardrobe.ts` `forgetGarmentMemory`, `twin.ts` `twinStorageReset`: 실행 동안의 기억(되돌리기 기록, 남긴 알림, 무대 트윈, 옷 초안, 옷장 칸 상한)을 비우고 듣는 화면이 다시 읽게 한다.
- `adapters/session-store.ts`: 기기 시험 빌드의 시험 로그인 subject 를 보안 저장소에 두고, 초기화 때 새 값을 적어 다음 시험 로그인이 새 서버 계정이 되게 한다. 저장한 값이 없으면 예전 고정 값 「ios-dev」 로 이전 시험 계정을 잇는다.
- `apps/mobile/src/composition/profile.ts`: 간편 가입 기억 비우기 함수.
- `apps/mobile/app/settings.tsx`: 「시험 도구」 묶음, 확인 시트, 초기화 뒤 프로필 다시 읽기.
- `GLOSSARY.md`: 「앱 초기화」, 「시험 도구」.
- `e2e/app-reset.spec.ts`(새).

## 설계 결정

- 지우는 범위는 계정 삭제 뒤 「이 휴대폰에서도 삭제」 와 같다. 같은 함수를 써 지우는 목록이 갈라지지 않게 한다.
- 출시 빌드에서는 숨긴다. 사용자가 실수로 옷장을 날리는 길을 만들지 않는다.
- 확인 시트 제목은 묻는 문장 대신 「앱 초기화」 로 쓴다.

## DoD 판정

| DoD | 판정 | 근거 |
| --- | --- | --- |
| Z1 | 통과 | 개발 빌드 웹에서 가입 전, 로그인 뒤 모두 「시험 도구」 가 보임(`e2e/app-reset.spec.ts`, `evidence/UX4/z2-confirm-sheet.png`). 출시 빌드는 `canResetApp()` 이 거짓 |
| Z2 | 통과 | 닫으면 홈 그대로, 「초기화」 버튼 rgb(196, 49, 75) |
| Z3 | 통과 | 초기화 뒤 「카카오로 시작하기」, 다시 가입하면 생년월일 단계부터, 로그인한 기기는 세션 값이 비워짐(`evidence/UX4/z3-after-reset-signup.png`) |
| Z4 | 통과(로컬) | `pnpm verify:fast`, e2e app-reset, twin-entry-settings, ux3-frame, account-deletion 17건 통과 |
| Z5 | 남음 | 머지 뒤 아이폰 설치 |

## 리뷰 반영

| 지적 | 판정 |
| --- | --- |
| 초기화 뒤 코디 되돌리기 기록, 남긴 알림, 옷 초안 같은 메모리 상태가 남아 이전 코디가 되살아남 | 반영. 모듈마다 비우는 함수를 두고 초기화 때 부른다. 화면 시험은 온보딩을 다시 끝까지 가야 해 코드로만 막았다 |
| 아이폰 시험 빌드는 시험 계정 subject 가 고정이라 다시 로그인하면 이전 서버 계정 | 반영. subject 를 저장하고 초기화 때 새 값으로 |
| 로그인 기기 시험의 세션 단언이 비어도 통과 | 반영. 토큰 키와 subject 키를 직접 단언 |
| 컨텍스트가 아닌 composition 파일이 plan 과 AGENTS 표에 없음 | 반영. plan 바꿀 곳과 루트 AGENTS 표에 더함 |
