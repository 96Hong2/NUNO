# plan_T14: 카카오, Google 간편 가입을 실제 로그인과 서버 계정으로 잇기

> 작성 2026-12-05, 상태: 키 대기(T14-1~T14-3 머지, T14-4 와 D9 는 카카오, Google 콘솔 키를 받은 뒤)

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
  - Google: Google 공개 키(JWKS)로 ID 토큰 서명, `iss`, `exp`, `aud`(`GOOGLE_CLIENT_IDS`, iOS 와 웹 클라이언트 ID 둘 다)를 보고 `sub` 를 subject 로 쓴다. 키 목록은 응답의 `Cache-Control: max-age` 동안 두고, 모르는 kid 로 다시 받는 것은 마지막으로 받은 뒤 일정 시간(`JWKS_REFETCH_MIN_MS`) 안에는 하지 않는다.
- 결정 2. 검증은 포트 둘(`KakaoAuth`, `GoogleAuth`)로 두고, 실제 어댑터와 가짜 짝을 `apps/api/src/adapters/` 에 둔다.
  - 가짜 검증기는 `NUNO_DEV_ROUTES=1` 일 때만 꽂고, `dev-kakao:`, `dev-google:` 로 시작하는 토큰만 받는다. 다른 토큰은 키가 있으면 실제 어댑터로 넘긴다. 그래서 개발 서버(api:rds)에서도 키를 넣은 아이폰의 실제 로그인(D9)을 볼 수 있다.
  - 가짜 검증기가 낸 신원은 실제 공급자 이름으로 저장하지 않는다. 기존 시험 계정과 같은 `dev` 신원(`signIn(db, "dev", "kakao:<subject>")`, DB 함수 `nuno_dev_sign_in`)으로만 들어간다. 이 함수는 판 21 에 따라 출시 DB 에서 권한이 없다.
  - 키가 없고 개발 주소도 꺼져 있으면 그 주소는 503 `kakao_not_configured`, `google_not_configured` 이다(Apple 과 같다).
- 결정 3. 닉네임은 서버 `users.nickname` 에 저장한다.
  - 새 판 0027 이 `lower(btrim(nickname))` 고유 색인과 SECURITY DEFINER 함수 둘(쓸 수 있는지 보기, 사용자 행을 잠그고 저장하기)을 만들고 `nuno_api` 에 실행 권한만 준다. 표 권한은 주지 않는다.
  - 서버도 앞뒤 공백을 빼고 1~20자인지 본다. 어긋나면 400 `invalid_nickname` 이다.
  - 「중복 확인」 은 로그인한 사용자의 `GET /v1/nicknames/availability?name=` 이다. 자기 닉네임은 쓸 수 있다고 답한다. 「다음」 은 `PUT /v1/me/nickname` 이다. 저장 순간 다른 사람이 먼저 가져갔으면 409 `nickname_taken` 이다. `GET /v1/me` 는 `nickname` 을 함께 준다.
  - 마이 「프로필 편집」 의 이름 저장도 같은 주소를 거친다. 서버 닉네임과 마이 이름이 어긋나지 않게 한다.
- 결정 4. 앱 SDK(카카오 `@react-native-seoul/kakao-login` 6.0.4, Google `@react-native-google-signin/google-signin` 17.0.0)와 설정 플러그인은 키를 받은 뒤 T14-4 에서 들인다. Google 플러그인은 키가 없으면 prebuild 를 멈추고, 카카오 플러그인은 잘못된 URL 스킴을 써 넣기 때문이다. 그때 `app.config.ts` 가 키가 있을 때만 플러그인을 넣고, 키는 저장소 밖에서 읽는다. 두 SDK 는 `FEATURE_SDKS` 에 더한다.
- 결정 5. T14-3 의 앱은 SDK 대신 가짜 토큰(`dev-kakao:<subject>`, `dev-google:<subject>`)을 서버로 보낸다. subject 는 기기마다 한 번 만들어 기기 저장소 `nuno.social-dev-subject` 에 둔다. 「앱 초기화」 는 이 값을 지우지 않는다(같은 휴대폰의 같은 카카오 계정과 같다). 서버 주소가 없는 빌드는 지금처럼 서버 계정 없이 기기 안에서 다음 화면으로 간다.
- 결정 6. 개발자 콘솔 앱 만들기(카카오 디벨로퍼스, Google Cloud OAuth 클라이언트)와 약관 동의는 기획자 몫이다. 실기기 로그인은 「iOS 와 사람 확인 대기」 에 둔다.
- 결정 7. e2e 준비 단계(온보딩 setup)는 가입으로 생긴 세션 토큰을 지운 뒤 storageState 를 담는다. 그래야 다른 시험이 지금처럼 로그인하지 않은 상태에서 시작한다. `passSignup` 은 부를 때마다 다른 닉네임을 쓴다.
- 결정 8. 새 DB 시험은 2036년 시각을 쓴다(apps/api/AGENTS.md 해 배정에 더한다).

버린 안
- 앱이 카카오, Google 에서 받은 사용자 ID 를 그대로 서버에 보내는 방식: 누구나 남의 ID 로 로그인할 수 있어 버린다.
- Firebase Auth 같은 외부 인증 서비스: 서버 세션 구조(ADR 0002)와 겹치고 의존이 커져 버린다.
- 가짜 신원을 `kakao`, `google` 이름으로 저장하는 방식: 실제 회원번호와 같은 칸에 섞여 실제 사용자가 시험 계정으로 들어갈 수 있어 버린다.

## DoD

- [x] D1 [명령] `POST /v1/auth/kakao` 에 검증된 카카오 토큰을 보내면 세션 토큰과 사용자 ID 가 오고, 같은 카카오 계정으로 다시 로그인하면 같은 사용자다. 앱 ID 가 다르거나 만료된 토큰은 401 `invalid_access_token` 이다. 실제 어댑터 `kakao-auth.ts` 는 로컬 HTTP 대역이 준 응답으로 앱 ID 대조를 시험한다.
- [x] D2 [명령] `POST /v1/auth/google` 에 서명, 발급자, 대상, 만료가 맞는 ID 토큰을 보내면 세션이 오고, 하나라도 틀리면 401 `invalid_identity_token` 이다. 실제 어댑터 `google-auth.ts` 는 시험 키로 서명한 토큰과 로컬 JWKS 로 시험하고, 모르는 kid 를 연달아 보내도 키 목록을 최소 간격 안에 다시 받지 않는다. 키가 없고 개발 주소가 꺼진 서버에서 두 주소는 503 이다.
- [x] D3 [명령] 삭제 기한이 지난 계정으로 카카오나 Google 로그인을 하면 409 `account_deleted` 이고, 기한 안이면 삭제가 취소된다(Apple 과 같다).
- [x] D4 [명령] 닉네임 「중복 확인」 은 다른 사용자가 쓰는 닉네임(대소문자, 앞뒤 공백 무시)이면 쓸 수 없다고 답하고, 자기 닉네임은 쓸 수 있다고 답한다. 두 사람이 같은 닉네임을 동시에 저장하면 한 사람만 성공하고 다른 사람은 409 `nickname_taken` 이다. 빈 값이나 21자 넘는 닉네임은 400 이다. 출시 DB 꼴에서 `nuno_api` 는 두 함수만 부를 수 있다. (DB 시험)
- [x] D5 [웹화면] 새 기기에서 간편 가입 화면의 「카카오로 시작하기」 를 누르면 서버 계정이 생겨 로그인 상태가 되고, 닉네임 화면에서 다른 계정이 쓰는 닉네임은 「이미 사용 중인 닉네임이에요」, 새 닉네임은 「사용할 수 있는 닉네임이에요」 가 보인다. 「다음」 뒤 마이 프로필 이름이 그 닉네임이고 서버 `users.nickname` 에도 있다.
- [x] D6 [웹화면] 「Google로 시작하기」 도 D5 와 같다. 「앱 초기화」 뒤 같은 기기에서 다시 가입하면 같은 서버 사용자로 들어가 닉네임 칸에 서버 닉네임이 채워져 있다. 마이 「프로필 편집」 에서 다른 계정의 닉네임으로 바꾸면 「이미 사용 중인 닉네임이에요」 가 보이고 저장되지 않는다.
- [x] D7 [웹화면] 서버에 닿지 못하면 간편 가입 버튼을 눌렀을 때 「서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요」 가 보이고 다음 화면으로 넘어가지 않는다.
- [x] D8 [명령] 출시 설정(`NUNO_RELEASE=1`)에서 카카오, Google 실제 검증기가 없으면(키 누락) API 가 시작하지 않는다. `releaseConfigErrors` 시험으로 본다.
- [ ] D9 [iOS] 키를 넣은 아이폰 빌드에서 카카오톡 앱 로그인과 Google 로그인으로 가입하고, 다시 열어도 로그인이 남는다. 환경 대기(카카오, Google 콘솔 키).
- [ ] D10 [명령] `pnpm verify:fast`, CI verify 통과, 전체 e2e(`pnpm verify:full` 의 e2e) 로컬 통과, PR squash 머지.

## 바꿀 파일과 새 파일

- 서버(T14-1, T14-2): `apps/api/src/account/routes.ts`, 새 `apps/api/src/account/kakao.ts`, `google.ts`(포트와 검증 규칙), 새 `apps/api/src/adapters/kakao-auth.ts`, `google-auth.ts`, `fake-social-auth.ts`, `apps/api/src/composition/`(꽂기), `release-config.ts`, 새 판 `apps/api/db/migrations/0027_nickname_unique.sql`, `db/dev-grants.sql`(필요하면), DB 시험(2036년), `apps/api/src/safety/blocks.db.test.ts`(실행마다 다른 닉네임), `apps/api/AGENTS.md`(환경 변수 표, 로그인 절, 해 배정).
- 앱(T14-3): `apps/mobile/src/adapters/social-signup.ts`(가짜 토큰으로 서버 호출), `nickname-availability.ts`(서버 호출), 서버 닉네임 저장과 읽기 포트(`packages/profile` application), `apps/mobile/src/composition/profile.ts`, `account.ts`, 마이 「프로필 편집」, `GLOSSARY.md`, e2e `e2e/signup.ts`(닉네임), 온보딩 setup(세션 지우기), `e2e/blocks.spec.ts` 닉네임, 새 e2e.
- 키 뒤(T14-4): SDK 두 개, `apps/mobile/app.config.ts`, `.dependency-cruiser.cjs` 의 `FEATURE_SDKS`, 실제 SDK 어댑터.

## subtask 순서

- T14-1 서버 카카오, Google 로그인 주소와 검증 포트, 가짜 짝, 출시 설정 검사 (D1, D2, D3, D8)
- T14-2 서버 닉네임 고유 판과 중복 확인, 저장 주소 (D4)
- T14-3 앱 간편 가입과 닉네임 화면, 프로필 편집을 서버로 잇기, e2e 준비 단계 (D5, D6, D7)
- T14-4 키를 받은 뒤 SDK 와 설정 플러그인, 실기기 확인 (D9)

## 화면 테스트 시나리오

- D5: 시험이 먼저 다른 가짜 계정으로 닉네임을 저장해 둔다. 웹 새 창에서 첫 화면 「카카오로 시작하기」 → 닉네임 칸에 그 닉네임 입력 → 「중복 확인」 → 빨간 안내 → 새 닉네임 → 초록 안내 → 「다음」 → 생년월일 → … → 마이에서 이름 확인, DB 조회.
- D6: 같은 흐름을 Google 로, 그 뒤 설정 「앱 초기화」 → 「Google로 시작하기」 → 닉네임 칸이 서버 닉네임으로 채워진 것 확인 → 마이 「프로필 편집」 에서 다른 계정 닉네임으로 저장 시도.
- D7: 서버 주소를 막고 「카카오로 시작하기」 → 알림 문구, 화면 그대로.

## 위험과 되돌리는 법

- 카카오 SDK 는 새 아키텍처 전용 모듈이 아니라 호환 층으로 돈다. T14-4 에서 키 없는 개발 빌드로 모듈이 뜨는지 먼저 본다. 안드로이드 빌드는 이번 범위가 아니다.

- 카카오, Google SDK 가 Expo SDK 58 에서 prebuild 되지 않을 수 있다. 그때는 SDK 어댑터만 빼고 웹 가짜와 서버 몫을 먼저 머지한다.
- 닉네임 고유 색인은 이미 같은 닉네임이 둘 있는 DB 에서 판 적용이 실패한다. 판은 중복을 먼저 비우지 않고, 개발 DB 에서 중복을 찾아 알린다.

## 리뷰 반영

관점 넷(보안, 경계와 구조, DoD 와 시험, SDK 호환)으로 리뷰했다. 보안 관점은 계획 파일을 찾지 못해 기존 코드만 보고 지적했다.

- 반영: 가짜 신원은 `dev` 신원으로만 저장(결정 2), 가짜는 접두어 토큰만 받고 실제 키와 함께 둠(결정 2), 닉네임 DB 함수와 권한, 서버 형식 검사, `/v1/me` 닉네임, 자기 닉네임 허용(결정 3, D4), 프로필 편집도 서버로(결정 3, D6), SDK 와 설정 플러그인은 키 뒤로(결정 4), 가짜 subject 자리와 초기화 규칙, 서버 없는 빌드(결정 5), e2e 준비 단계 세션 지우기와 닉네임(결정 7), 시험 해 2036(결정 8), D5 문구를 지금 화면 문구로, D8 을 키 누락 검사로, D1, D2 에 실제 어댑터 시험, JWKS 재조회 최소 간격(결정 1), blocks 시험 닉네임, AGENTS.md 갱신.
- 반영 안 함: Apple 키 재조회 간격도 함께 바꾸기. 이번 Task 범위 밖이라 다음 Task 착수 때 볼 것에 둔다.

## 구현 중 바뀐 것

- 닉네임 함수는 둘이 아니라 셋이다. `GET /v1/me` 가 닉네임을 읽을 길이 없어 읽기 함수 `nuno_user_nickname` 을 더했다. 표 권한은 여전히 주지 않는다.
- 개발 전용 시험 로그인(`/v1/dev/login`)은 `kakao:`, `google:` 으로 시작하는 subject 를 400 으로 막는다. 가짜 간편 가입 신원과 겹치지 않게 하려는 것이다.
- e2e 준비 단계는 세션 토큰과 함께 가짜 subject 를 지우고, 사용 이벤트 올리기(`/v1/events`)를 막는다. 간편 가입이 로그인까지 해 준비 단계 이벤트가 서버로 올라갔기 때문이다.
- 홈의 「처음 둘러보기」 는 홈이 보일 때만 띄운다. 웹에서 다른 탭으로 가면 그 탭 위에 카드가 남던 것을 함께 고쳤다.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | DB 시험 `account/social-login.db.test.ts`, 단위 시험 `adapters/kakao-auth.test.ts`(로컬 HTTP 대역으로 앱 ID 대조) (PR 135) |
| D2 | 통과 | 단위 시험 `adapters/google-auth.test.ts`(시험 RSA 키와 로컬 JWKS, 동시 요청 재조회 간격), 503 시험 (PR 135) |
| D3 | 통과 | `social-login.db.test.ts` 의 기한 지난 계정 409, 기한 안 취소 (PR 135) |
| D4 | 통과 | `account/nickname.db.test.ts`(동시 저장 5회, 400, 자기 닉네임), 출시 DB 꼴 권한 확인 (PR 135) |
| D5 | 통과 | e2e `social-signup.spec.ts`, `evidence/T14/d5-*.png` (PR 136) |
| D6 | 통과 | 같은 e2e, `d6-prefilled.png`, `d6-profile-edit-taken.png` (PR 136) |
| D7 | 통과 | 같은 e2e, `d7-unreachable.png` (PR 136). 아이폰 시뮬레이터에서도 같다. `ios-d7-unreachable.jpg` |
| D8 | 통과 | `release-config.test.ts` 키 누락과 가짜 검증기 (PR 135) |
| D9 | 키 대기 | 카카오 디벨로퍼스 앱과 Google OAuth 클라이언트를 기획자가 만든 뒤 T14-4 에서 판정 |
| D10 | 통과 | PR 135, 136 CI verify 통과, 앱 PR 은 전체 e2e 201건 로컬 통과 뒤 squash 머지 |
