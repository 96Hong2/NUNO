# plan_T14: 카카오, Google 간편 가입을 실제 로그인과 서버 계정으로 잇기

> 작성 2026-12-05, 상태: 진행 중

## 목표

간편 가입 화면의 「카카오로 시작하기」, 「Google로 시작하기」 가 실제 로그인으로 서버 계정을 만들고, 닉네임 화면의 「중복 확인」 과 「다음」 이 서버의 닉네임을 확인하고 저장한다.

## 기획자 지시 원문

「일단 세컨브레인 갱신하고, 로드맵도 갱신한 후 다음 개발 작업해줘. 다음 작업은 뭐야?」

## 착수 실측

- 앱 `apps/mobile/src/adapters/social-signup.ts` 의 `fakeSocialSignup` 은 SDK 를 부르지 않고 성공만 돌려준다. 서버 계정을 만들지 않는다.
- 앱 `apps/mobile/src/adapters/nickname-availability.ts` 의 `fakeNicknameAvailability` 는 앱 안 고정 목록으로 중복을 판정한다.
- 서버 `apps/api/src/account/routes.ts` 에는 `/v1/auth/apple` 만 있다. 신원 검증은 포트 `AppleAuth` 로 받고, 계정은 `signIn(db, provider, subject, now)` 와 DB 함수 `nuno_sign_in` 이 만든다. `auth_identities` 의 고유 키는 (provider, subject) 다.
- `users.nickname` 칸은 판 0002 에 있으나 고유 제약이 없고 앱이 쓰지 않는다.
- 개발과 e2e 는 `POST /v1/dev/login` 시험 계정으로 로그인한다.

## 결정

- 결정 1. 서버는 카카오 액세스 토큰과 Google ID 토큰을 받아 직접 검증한다. 앱이 보낸 사용자 ID 는 믿지 않는다.
  - 카카오: `GET https://kapi.kakao.com/v1/user/access_token_info` 로 토큰의 앱 ID 가 우리 앱(`KAKAO_APP_ID`)인지 보고, `id` 를 subject 로 쓴다.
  - Google: Google 공개 키(JWKS)로 ID 토큰 서명, `iss`, `exp`, `aud`(우리 클라이언트 ID 목록 `GOOGLE_CLIENT_IDS`)를 보고 `sub` 를 subject 로 쓴다.
- 결정 2. 검증은 포트 둘(`KakaoAuth`, `GoogleAuth`)로 두고, 실제 어댑터와 가짜 짝을 `apps/api/src/adapters/` 에 둔다. 가짜는 `NUNO_DEV_ROUTES=1` 일 때만 꽂는다. 키가 없고 개발 주소도 꺼져 있으면 그 주소는 503 이다(Apple 과 같다).
- 결정 3. 닉네임은 서버 `users.nickname` 에 저장한다. 새 판에서 대소문자를 가리지 않는 고유 색인을 단다. 「중복 확인」 은 `GET /v1/nicknames/availability?name=` 이고, 「다음」 은 `PUT /v1/me/nickname` 이다. 저장 순간 다른 사람이 먼저 가져갔으면 409 `nickname_taken` 이다.
- 결정 4. 앱 SDK 는 카카오 `@react-native-seoul/kakao-login`, Google `@react-native-google-signin/google-signin` 을 쓴다. 둘 다 Expo 설정 플러그인이 있어 prebuild 로 들어간다. 판은 Expo SDK 58 과 맞는 판 가운데 나온 지 두 주 넘은 판으로 `expo install` 로 들인다.
- 결정 5. 웹(개발과 e2e)은 SDK 대신 가짜 토큰(`dev-kakao:<subject>`, `dev-google:<subject>`)을 서버로 보낸다. 서버 가짜 검증기가 이것만 받는다. 아이폰 빌드도 키가 없으면 같은 가짜를 쓰고, 키를 넣은 빌드만 실제 SDK 를 부른다.
- 결정 6. 개발자 콘솔 앱 만들기(카카오 디벨로퍼스, Google Cloud OAuth 클라이언트)와 약관 동의는 기획자 몫이다. 키가 오기 전까지 실제 어댑터는 시험 서버 대역으로 검증하고, 실기기 로그인은 「iOS 와 사람 확인 대기」 에 둔다.

버린 안
- 앱이 카카오, Google 에서 받은 사용자 ID 를 그대로 서버에 보내는 방식: 누구나 남의 ID 로 로그인할 수 있어 버린다.
- Firebase Auth 같은 외부 인증 서비스: 서버 세션 구조(ADR 0002)와 겹치고 의존이 커져 버린다.

## DoD

- [ ] D1 [명령] `POST /v1/auth/kakao` 에 검증된 카카오 토큰을 보내면 세션 토큰과 사용자 ID 가 오고, 같은 카카오 계정으로 다시 로그인하면 같은 사용자다. 앱 ID 가 다르거나 만료된 토큰은 401 `invalid_access_token` 이다. (DB 시험)
- [ ] D2 [명령] `POST /v1/auth/google` 에 서명, 발급자, 대상, 만료가 맞는 ID 토큰을 보내면 세션이 오고, 하나라도 틀리면 401 `invalid_identity_token` 이다. 키가 없고 개발 주소가 꺼진 서버에서 두 주소는 503 이다. (단위 시험과 DB 시험)
- [ ] D3 [명령] 삭제 기한이 지난 계정으로 카카오나 Google 로그인을 하면 409 `account_deleted` 이고, 기한 안이면 삭제가 취소된다(Apple 과 같다).
- [ ] D4 [명령] 닉네임 「중복 확인」 은 다른 사용자가 쓰는 닉네임(대소문자 무시)이면 쓸 수 없다고 답한다. 두 사람이 같은 닉네임을 동시에 저장하면 한 사람만 성공하고 다른 사람은 409 `nickname_taken` 이다. (DB 시험)
- [ ] D5 [웹화면] 새 기기에서 간편 가입 화면의 「카카오로 시작하기」 를 누르면 서버 계정이 생겨 로그인 상태가 되고, 닉네임 화면에서 이미 있는 닉네임은 「이미 쓰고 있는 닉네임이에요」, 새 닉네임은 「사용할 수 있는 닉네임이에요」 가 보인다. 「다음」 뒤 마이 프로필 이름이 그 닉네임이고 서버 `users.nickname` 에도 있다.
- [ ] D6 [웹화면] 「Google로 시작하기」 도 D5 와 같다. 앱 초기화 뒤 같은 가짜 계정으로 다시 가입하면 같은 서버 사용자로 들어가 이미 정한 닉네임이 채워져 있다.
- [ ] D7 [웹화면] 서버에 닿지 못하면 간편 가입 버튼을 눌렀을 때 「서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요」 가 보이고 다음 화면으로 넘어가지 않는다.
- [ ] D8 [명령] 출시 설정(`NUNO_RELEASE=1`)은 가짜 검증기가 꽂히면 시작하지 않는다. `releaseConfigErrors` 시험으로 본다.
- [ ] D9 [iOS] 키를 넣은 아이폰 빌드에서 카카오톡 앱 로그인과 Google 로그인으로 가입하고, 다시 열어도 로그인이 남는다. 환경 대기(카카오, Google 콘솔 키).
- [ ] D10 [명령] `pnpm verify:fast`, CI verify 통과, 관련 e2e(간편 가입, 앱 초기화, 계정 삭제, 로그인) 로컬 통과, PR squash 머지.

## 바꿀 파일과 새 파일

- 서버: `apps/api/src/account/routes.ts`(주소 둘과 닉네임 주소), 새 `apps/api/src/account/kakao.ts`, `google.ts`(포트와 검증 규칙), 새 `apps/api/src/adapters/kakao-auth.ts`, `google-auth.ts`, `fake-social-auth.ts`, `apps/api/src/composition/`(꽂기), `release-config.ts`, 새 판 `apps/api/db/migrations/0027_nickname_unique.sql`, DB 시험.
- 앱: `apps/mobile/src/adapters/social-signup.ts`(실제 SDK 와 가짜), `nickname-availability.ts`(서버 호출), `apps/mobile/src/composition/profile.ts`, `account.ts`, `app.json` 설정 플러그인, `GLOSSARY.md`, e2e `signup` 관련 spec.

## subtask 순서

- T14-1 서버 카카오, Google 로그인 주소와 검증 포트, 가짜 짝, 출시 설정 검사 (D1, D2, D3, D8)
- T14-2 서버 닉네임 고유 판과 중복 확인, 저장 주소 (D4)
- T14-3 앱 간편 가입과 닉네임 화면을 서버로 잇기, SDK 어댑터와 설정 플러그인 (D5, D6, D7)
- T14-4 키를 받은 뒤 실기기 확인 (D9)

## 화면 테스트 시나리오

- D5: 웹 새 창에서 첫 화면 「카카오로 시작하기」 → 닉네임 칸에 다른 시험 계정이 쓰는 닉네임 입력 → 「중복 확인」 → 빨간 안내 → 새 닉네임 → 초록 안내 → 「다음」 → 생년월일 → … → 마이에서 이름 확인, DB 조회.
- D6: 같은 흐름을 Google 로, 그 뒤 설정 「앱 초기화」 → 같은 가짜 계정 → 닉네임 칸이 채워진 것 확인.
- D7: 서버 주소를 막고 「카카오로 시작하기」 → 알림 문구, 화면 그대로.

## 위험과 되돌리는 법

- 카카오, Google SDK 가 Expo SDK 58 에서 prebuild 되지 않을 수 있다. 그때는 SDK 어댑터만 빼고 웹 가짜와 서버 몫을 먼저 머지한다.
- 닉네임 고유 색인은 이미 같은 닉네임이 둘 있는 DB 에서 판 적용이 실패한다. 판은 중복을 먼저 비우지 않고, 개발 DB 에서 중복을 찾아 알린다.
