# plan_T17: 룩북 공개 범위와 대표 룩, 설정 「공개 범위」

> 작성 2026-12-05, 상태: 계획(리뷰 전)

## 목표

룩북마다 「전체 공개」, 「일부 공개」, 「비공개」 를 고르고, 피팅룸 「룩북」 칸 맨 위 대표 룩 무대에서 대표 룩을 고른다.
설정 「공개 범위」 가 「나만 보기」 이면 룩북 설정과 상관없이 아무에게도 보이지 않는다.
남의 프로필 화면은 T18 이 만든다. 이번에는 서버가 「남에게 보일 룩」 을 고르는 DB 함수까지 만들고 DB 시험으로 판정한다.
모두 기능 스위치 `lookbook_visibility` 뒤에 둔다.

## 기획자 지시 원문

「일단 로드맵에서 다음 작업들 해줘. 지금 홈 피팅룸 마이밖에 없는데, 다른 중요 기능들 추가해줘. 키가 반드시 필요한 기능 외에 기능들 얼른 만들어줘.」

## 기준 문서

- PRD v12 「13 룩북 탭과 대표 룩」 화면 설계 6, 「14 룩 크게 보기와 입은 옷」 칩 줄, 「18 공유 링크와 설정」 설정 3번.
- Confirmation C40~C46, C49. C47, C48 은 이미 만든 기능이고 이번에는 「옮기기」 안내 한 줄만 더한다.
- 와이어프레임 v33 숨김 층(2차 출시): `lb25Tab`(무대와 표지 알약), `pub25V`(공개 범위 시트), `rp25V`(대표 룩 고르기), `lb25Book`(크게 보기 칩), 설정 「공개 범위」 줄.
- PRD 06장 등급 표: 가입하면 자수정 등급이고 대표 룩은 3개다.
- `docs/roadmap.md` 에는 아직 T15~T23 절이 없다. 메인 세션이 더한다. 이 계획의 DoD 를 그 절에 옮긴다.

## 착수 실측

- 서버 표: 판 0003 의 `lookbooks`(id, user_id, title, sort_order, created_at, 판 0025 의 tags)와 `looks`(lookbook_id 가 빈 줄은 「모든 룩」 저장 줄)다. 같은 결과(result_id)가 여러 룩북에 줄로 든다.
- 권한: 판 0003 이 `lookbooks`, `looks` 에 `nuno_api` 의 SELECT, INSERT, UPDATE, DELETE 를 표 전체로 줬다. 그래서 지금은 API 가 어느 칸이든 직접 쓸 수 있다.
- 서버 라우트 `apps/api/src/lookbook/routes.ts`: 책장(`GET /v1/lookbooks`), 만들기, 이름과 태그 고치기, 룩 목록(`GET /v1/looks`, all 이면 결과마다 한 줄), 별, 복사, 옮기기. 옮기기는 `UPDATE looks SET lookbook_id` 를 직접 한다.
- 계정 삭제 확정 함수(판 0014)는 `looks`, `lookbooks`, `generation_results` 를 지운 뒤 `users` 를 지운다. 결과를 가리키는 새 표는 결과 FK 에 `ON DELETE CASCADE` 를 걸면 삭제 함수를 고치지 않아도 된다.
- 차단(판 0008)은 `blocks(blocker_id, blocked_id)` 이고 표 권한이 없다. 사용자 상태는 `users.status`(active, suspended, deletion_pending)다.
- 기능 스위치: 판에서 `false` 로 넣고, `scripts/e2e-api.mjs` 가 개발 DB(api:dev, api:rds)와 e2e DB 에서 켠다. 앱은 `composition/account.ts` 의 `loadSwitches` 로 `/v1/feature-switches` 를 읽는다.
- 판 번호: main 은 0027 까지다. 이 Task 는 0029 를 쓴다(0028 은 다른 Task 몫).
- 앱 책장 `app/(tabs)/fitting/lookbook.tsx` 는 「모든 룩」 표지, 서버 룩북 표지(`BookCover`), 태그 필터 칩 줄이다. 무대 자리는 없다.
- 룩북 크게 보기 `app/lookbook/[id].tsx`(737줄) 사진 아래 줄은 「룩북에 추가」 와 공유 링크 칩이다. 머리 줄 ⋯ 는 「룩북 편집」 이다.
- 설정 `app/settings.tsx` 「개인정보와 안전」 묶음은 「완성 룩 만들기 동의」, 「사진 보관 안내」, 「내 공유 링크」, 「차단 목록」, 「개인정보 처리방침」 이다.
- 생년월일은 기기 `packages/profile` 에 `YYYY-MM-DD` 문자열로 있고 서버에는 없다. 나이 계산 함수는 아직 없다.
- 기기 저장 룩(온보딩 「첫 코디」)은 서버 행이 없어 공개할 수 없다.
- 와이어프레임 설정 「공개 범위」 줄은 오른쪽 값 「나만 보기」 만 있고 누른 뒤 화면이 없다. 글 올리기의 범위 칩은 「전체 공개」, 「팔로워만」, 「나만 보기」 셋이지만 팔로우는 아직 없다.

## 결정

- 결정 1. 공개 범위는 서버에 둔다. 판 0029 가 칸 셋과 표 하나를 더한다.
  - `lookbooks.visibility text NOT NULL DEFAULT 'private' CHECK IN ('public', 'partial', 'private')`. 이미 있는 룩북도 비공개가 된다.
  - `looks.is_public boolean NOT NULL DEFAULT false`. 「일부 공개」 룩북에서 고른 줄이다. 다른 범위에서는 보지 않는다.
  - `users.profile_visibility text NULL CHECK IN ('public', 'only_me')`. 빈 값은 아직 정하지 않은 상태이고, 남에게 보일 룩을 고를 때 「나만 보기」 로 본다.
  - 대표 룩 표 `featured_looks(user_id, result_id, position, PRIMARY KEY (user_id, result_id), UNIQUE (user_id, position))`. 결과 FK `(user_id, result_id) → generation_results` 에 `ON DELETE CASCADE` 를 건다.
- 결정 2. 룩 하나가 남에게 보이는 조건은 한 곳(DB 함수 `nuno_look_row_public`)에서 정한다.
  - 줄이 서버 룩북에 들고(lookbook_id 가 있다), 그 룩북이 전체 공개이거나 일부 공개이면서 `is_public` 이 참이다.
  - 결과가 지워지거나 숨겨지지 않았다(`storage_state <> 'deleted'`, `hidden_at IS NULL`).
  - 결과 하나는 그 결과의 줄 가운데 하나라도 공개이면 공개다. 「모든 룩」 줄만 있는 결과는 공개할 수 없다.
- 결정 3. 대표 룩은 결과 단위로 고른다. 「대표 룩 고르기」 시트는 같은 사진(결과)을 한 장만 보인다(PRD).
- 결정 4. 바꾸는 쓰기는 SECURITY DEFINER 함수로만 한다. `nuno_api` 에는 실행 권한만 준다.
  - `nuno_set_lookbook_visibility(user, lookbook, visibility, look_ids uuid[])`: 범위를 바꾸고, 일부 공개면 고른 줄만 `is_public` 을 켠다. 공개가 아니게 된 대표 룩을 빼고 뺀 수를 돌려준다.
  - `nuno_set_look_public(user, look, on)`: 크게 보기 「이 룩 비공개」 칩. 일부 공개 룩북 줄에만 받는다. 대표 룩에서 뺐는지 돌려준다.
  - `nuno_publish_look(user, look)`: 「공개하기」(대표 룩 시트와 크게 보기 알림). 비공개 룩북이면 일부 공개로 바꾸고 그 줄만 켠다. 일부 공개면 그 줄을 켠다. 룩북 이름을 돌려준다.
  - `nuno_set_featured_looks(user, result_ids uuid[], max int)`: 순서대로 통째로 저장한다. 내 결과가 아니거나 공개가 아니면 거절, 수가 max 를 넘거나 같은 결과가 두 번이면 거절한다.
  - `nuno_prune_featured_looks(user)`: 공개가 아니게 된 대표 룩을 빼고 뺀 수를 준다. 옮기기 라우트가 옮긴 뒤 부른다.
  - `nuno_user_visibility(user)`, `nuno_set_user_visibility(user, visibility)`, `nuno_init_user_visibility(user, visibility)`. 마지막은 빈 값일 때만 쓴다. 사용자가 고른 값을 기본값 정하기가 덮지 않는다.
- 결정 5. 판 0029 는 새 칸을 API 가 직접 쓰지 못하게 표 권한을 칸 단위로 다시 준다.
  - `lookbooks`: UPDATE 를 거두고 `UPDATE (title, tags, sort_order)` 만 준다. INSERT 는 `INSERT (user_id, title, sort_order, created_at, tags)` 만 준다.
  - `looks`: UPDATE 를 거두고 `UPDATE (lookbook_id, is_favorite)` 만 준다. INSERT 는 `is_public` 을 뺀 칸만 준다.
  - `featured_looks` 는 표 권한을 주지 않는다. 읽기도 함수로 한다(`nuno_featured_looks(user)`).
  - `users.profile_visibility` 도 표 권한이 없다(판 0002 와 같다).
- 결정 6. 「남에게 보일 룩」 은 DB 함수 둘이 고른다. API 주소는 T18 이 만든다.
  - `nuno_visible_lookbook_looks(owner, viewer)`: 남이 볼 룩북과 룩 줄(룩북 ID, 이름, 줄 ID, 결과 ID, 그림 키, 저장 시각).
  - `nuno_visible_featured_looks(owner, viewer)`: 남이 볼 대표 룩을 순서대로.
  - 둘 다 빈 결과를 내는 조건: 스위치 `lookbook_visibility` 꺼짐, 주인 `status <> 'active'`, 주인 `profile_visibility` 가 `'public'` 이 아님(빈 값 포함), 보는 사람과 주인 사이에 어느 쪽이든 차단 줄이 있음. 보는 사람은 빈 값(로그인 안 함)도 받는다.
- 결정 7. 주소. 스위치가 꺼져 있으면 쓰기 주소는 503 `switch_off` 다(`charge_gold` 와 같다). 남의 줄은 404 다.
  - `PUT /v1/lookbooks/:id/visibility` 본문 `{ visibility, lookIds? }`. 일부 공개에 고른 줄이 없으면 400 `no_looks_picked`, 그 룩북 줄이 아니면 400 `invalid_look`. 답 `{ visibility, publicCount, unfeatured }`.
  - `PUT /v1/looks/:lookId/public` 본문 `{ on }`. 일부 공개 룩북 줄이 아니면 409 `not_partial`. 답 `{ on, unfeatured }`.
  - `POST /v1/looks/:lookId/publish`. 「모든 룩」 줄이면 그 결과가 든 가장 먼저 저장한 룩북 줄을 쓰고, 룩북에 든 적이 없으면 409 `not_in_lookbook`. 답 `{ lookbookId, lookbookTitle }`.
  - `GET /v1/featured-looks` 답 `{ max, looks: [...] }`, `PUT /v1/featured-looks` 본문 `{ resultIds }`. 400 `too_many_featured`, `duplicate_look`, 409 `look_not_public`.
  - `GET /v1/me` 에 `visibility`(`public`, `only_me`, 빈 값)를 더한다. `PUT /v1/me/visibility`, `POST /v1/me/visibility/initial`.
  - 책장 답의 룩북마다 `visibility` 를, 룩 목록 줄마다 `isPublic`(그 줄), `resultPublic`(그 결과), `featured` 를 더한다. 스위치가 꺼져도 칸은 늘 준다. 앱이 숨긴다.
  - 옮기기는 옮긴 줄의 `is_public` 을 끄고(옮긴 룩은 고른 룩북의 범위를 따른다), `nuno_prune_featured_looks` 를 불러 답에 `unfeatured` 를 더한다. 복사는 `is_public` 기본값(꺼짐)으로 넣는다.
- 결정 8. 대표 룩 수 상한은 3 이다. 등급 기능이 아직 없어 자수정 등급 값으로 고정한다. 서버 상수 `FEATURED_LOOKS_MAX`(라우트)와 앱 상수가 같다. 등급 Task 가 서버에서 사용자별 상한을 내면 이 상수를 그 값으로 바꾼다.
  - 무대 안내 글은 등급이 없으니 「내 프로필에 먼저 보이는 룩이에요」 로 쓴다. 와이어프레임의 맨 위 등급 문구와 같다. 「등급이 오르면 더 추가할 수 있어요」 는 등급 Task 에서 붙인다.
  - 상한을 넘겨 누르면 「지금 등급에서는 대표 룩을 3개까지 추가할 수 있어요」 다(PRD).
- 결정 9. 19세 미만 기본값. 서버에 생년월일과 나이를 보내지 않는다. 앱이 기기 생년월일로 계정 공개 범위의 첫 값만 정해 보낸다.
  - 앱은 스위치가 켜져 있고 로그인했고 서버 `visibility` 가 빈 값이면 `POST /v1/me/visibility/initial` 을 부른다. 만 19세 미만이거나 생년월일이 없으면 `only_me`, 아니면 `public` 이다.
  - 계산은 `packages/profile` 도메인 `defaultProfileVisibility(birthDate, today)` 하나다. today 는 `toKstDateString` 으로 만든다.
  - 서버 빈 값은 「나만 보기」 로 본다(결정 6). 앱이 첫 값을 보내지 못해도 열리지 않는다.
  - 19세 미만도 설정에서 「전체 공개」 로 바꿀 수 있다. 지시가 「기본을 닫는다」 이기 때문이다.
- 결정 10. 설정 「공개 범위」 는 화면이 아니라 시트다. 줄 오른쪽 값은 지금 계정 범위다.
  - 선택지는 「전체 공개」(「룩북마다 정한 공개 범위대로 보여요」)와 「나만 보기」(「룩북 공개 범위와 상관없이 아무에게도 보이지 않아요」) 둘이다. 「팔로워만」 은 팔로우가 생기는 Task 에서 더한다.
  - 계정이 「나만 보기」 이면 룩북 공개 범위 시트 선택지 아래에 「계정 공개 범위가 나만 보기라 지금은 아무에게도 보이지 않아요」 를 보인다. PRD 에 없는 한 줄이라 리뷰에서 본다.
- 결정 11. 화면과 글자는 PRD 와 와이어프레임을 따른다.
  - 책장 표지 아래 공개 범위 알약(「전체 공개」, 「일부 공개」, 「비공개」). 「모든 룩」 표지에는 없다. 누르면 공개 범위 시트다.
  - 공개 범위 시트: 제목 「「<이름>」 공개 범위」, 선택지 설명 「이 룩북의 모든 룩을 내 프로필에 보여요」, 「고른 룩만 내 프로필에 보여요」, 「나만 봐요」. 「전체 공개」 와 「비공개」 는 누르면 바로 저장한다. 「일부 공개」 는 룩 칸을 열고 「공개할 룩 N / M」, 「전체 선택」, 고정 버튼 「고른 N개 공개하기」(고르기 전 회색 「공개할 룩을 골라 주세요」)로 저장한다.
  - 저장 알림: 「「겨울 출근」을 전체 공개로 바꿨어요」, 「…을 비공개로 바꿨어요」(을/를 은 받침으로 고른다), 「「겨울 출근」에서 룩 3개를 공개했어요」. 대표 룩을 뺐으면 끝에 「. 대표 룩에서도 N개 해제했어요」. 실패하면 「저장하지 못했어요. 다시 시도해 주세요」 와 「다시 시도」.
  - 룩북 크게 보기: 머리 줄 아래 칩 줄(「전체」, 「즐겨찾기만」) 옆에 그 룩북의 공개 범위 알약. 사진 아래 줄에 「대표 룩에 추가」/「대표 룩이에요」 칩, 일부 공개 룩북이면 「이 룩 비공개」/「이 룩 공개 중」 칩.
  - 「이 룩 비공개」 를 누르면 「이 룩을 내 프로필에 보여요」, 다시 누르면 「이 룩은 나만 봐요」. 대표 룩이던 룩이면 「이 룩은 나만 봐요. 대표 룩에서도 해제했어요」.
  - 비공개 룩에 「대표 룩에 추가」 를 누르면 「비공개 룩이에요. 공개하면 대표 룩에 추가할 수 있어요」 와 「공개하기」. 「공개하기」 뒤 「「겨울 출근」에서 이 룩을 공개하고 대표 룩에 추가했어요」. 룩북에 든 적 없는 룩이면 「룩북에 담은 룩만 공개할 수 있어요」 만 뜨고 「공개하기」 가 없다.
  - 무대: 「대표 룩 N / 3」, 「대표 룩 고르기」, 사진 왼쪽 위 「AI 생성」, 왼쪽 아래 룩 제목, 「입은 옷 N」(입은 옷 시트), 점 표시(켜진 점만 체리색으로 길다), 안내 글, 「내 룩북 전체 보기 >」(책장으로 스크롤). 0개면 점선 칸에 「아직 대표 룩이 없어요」, 「내 프로필에 먼저 보이는 룩이에요」, 검은 「대표 룩 고르기」.
  - 「대표 룩 고르기」 시트: 제목 아래 「N / 3. 고른 순서대로 내 프로필 맨 위에 보여요」. 고른 룩은 체리색 테두리와 순서 번호, 다시 누르면 빠진다. 비공개 룩은 「비공개」 배지. 「선택 완료」 로 저장한다. 고른 상태는 저장 전까지 시트에만 둔다.
  - 「룩북에 추가」 시트 안내 끝에 「옮긴 룩은 「<룩북>」의 공개 범위를 따라요」 를 붙인다(스위치가 켜졌을 때만).
- 결정 12. 스위치가 꺼지면 1차 출시 화면 그대로다. 무대, 알약, 칩, 설정 줄, 안내 한 줄이 모두 숨는다. 가입 전(서버 룩북이 없음)에도 무대와 알약은 숨는다.
- 결정 13. 순수 규칙은 패키지 도메인에 둔다. 경계 규칙은 풀지 않는다.
  - `packages/lookbook` 도메인: 공개 범위 글자와 알림 문구, 공개 범위 시트 상태(고른 수, 버튼 글자), 대표 룩 고르기 토글(순서, 상한, 비공개 막기), 무대 글자. 단위 시험을 붙인다.
  - `packages/profile` 도메인: `defaultProfileVisibility`, 만 나이 계산. 경계 날짜 단위 시험.
  - 잇기는 `composition/lookbook.ts`, `composition/account.ts`(스위치 `lookbookVisibilityOn`, 계정 범위)다. 새 컨텍스트 패키지는 만들지 않는다.
- 결정 14. 새 DB 시험은 2040년 시각을 쓴다. `apps/api/AGENTS.md` 해 배정에 T16 2039, T17 2040, T22 2041 줄을 더한다.

버린 안
- 대표 룩 순서를 `looks` 칸으로 두는 방식: 같은 결과가 여러 룩북 줄에 있어 어느 줄에 순서를 적을지 정할 수 없고, 옮기기와 복사마다 순서가 흩어진다. 결과 단위 표로 바꿨다.
- 생년월일이나 「19세 미만」 표시를 서버에 보내는 방식: 서버에 새 개인정보가 생기고 동의 문구를 다시 봐야 한다. 앱이 첫 값만 정하고 서버는 빈 값을 닫힌 것으로 본다.
- 서버 기본값을 모두 「전체 공개」 로 두는 방식: 앱이 첫 값을 못 보낸 19세 미만 계정이 열린다.
- 공개 범위 칸을 API 가 표 권한으로 직접 쓰는 방식(기존 룩북 칸과 같은 꼴): 대표 룩 빼기를 빠뜨린 쓰기가 생기면 감춘 룩이 프로필 맨 위에 남는다. 함수 안에서 함께 바꾼다.
- 대표 룩 고르기를 누를 때마다 바로 저장하는 방식: PRD 가 「선택 완료」 로 저장한다.
- 설정 「공개 범위」 를 새 화면으로 만드는 방식: 선택지가 둘이라 시트로 충분하다.

## DoD

- [ ] D1 [DB] 판 0029 뒤 이미 있던 룩북과 새로 만든 룩북은 `visibility = 'private'` 다. `PUT /v1/lookbooks/:id/visibility` 로 전체 공개, 일부 공개(고른 줄), 비공개를 저장하고, 남의 룩북은 404, 일부 공개에 고른 줄이 없으면 400 `no_looks_picked`, 다른 룩북 줄을 보내면 400 `invalid_look` 이다. 일부 공개를 다시 저장하면 이번에 고른 줄만 켜진다.
- [ ] D2 [DB] `nuno_visible_lookbook_looks` 는 전체 공개 룩북의 모든 룩, 일부 공개 룩북의 고른 룩만 내고, 비공개 룩북, 「모든 룩」 줄, 숨기거나 지운 결과는 내지 않는다. 주인 계정 범위가 「나만 보기」 이거나 빈 값, 주인 상태가 active 가 아님, 어느 쪽이든 차단, 스위치 꺼짐 가운데 하나면 빈 결과다. 로그인 안 한 보는 사람(빈 값)도 같은 규칙이다.
- [ ] D3 [DB] `PUT /v1/featured-looks` 는 순서대로 저장하고 `nuno_visible_featured_looks` 가 그 순서로 낸다. 4개는 400 `too_many_featured`, 같은 결과 두 번은 400 `duplicate_look`, 공개가 아닌 결과나 남의 결과는 409 `look_not_public` 이다. 대표 룩이 든 룩북을 비공개로 바꾸면 그 대표 룩이 빠지고 답의 `unfeatured` 가 뺀 수다. 비공개 룩북으로 옮기기, 「이 룩 비공개」 끄기도 같다. 다른 공개 룩북에도 든 결과는 빠지지 않는다.
- [ ] D4 [DB] `POST /v1/looks/:lookId/publish` 는 비공개 룩북 줄을 일부 공개와 그 줄 하나로 바꾸고, 「모든 룩」 줄만 있는 결과는 409 `not_in_lookbook` 이다. `PUT /v1/me/visibility` 와 `GET /v1/me` 의 `visibility` 가 맞고, `POST /v1/me/visibility/initial` 은 빈 값일 때만 쓴다.
- [ ] D5 [DB] 출시 DB 꼴(`test:db` 의 dev-grants 없는 DB)에서 `nuno_api` 가 `lookbooks.visibility`, `looks.is_public`, `users.profile_visibility` 를 직접 UPDATE 하거나 INSERT 에 넣으면 권한 오류이고, `featured_looks` 는 읽기도 권한 오류다. 새 함수는 부를 수 있다. 기존 룩북 DB 시험(이름, 태그, 복사, 옮기기, 다시 담기)은 그대로 통과한다.
- [ ] D6 [명령] 판만 적용한 DB 의 `/v1/feature-switches` 에 `lookbook_visibility` 가 꺼져 있고, 꺼진 동안 새 쓰기 주소는 503 `switch_off` 다. `pnpm api:dev` 와 e2e DB 는 켠다.
- [ ] D7 [웹화면] 스위치를 끈 서버로 피팅룸 「룩북」, 룩북 크게 보기, 설정을 열면 대표 룩 무대, 표지 공개 범위 알약, 「대표 룩에 추가」 와 「이 룩 비공개」 칩, 설정 「공개 범위」 줄이 보이지 않는다.
- [ ] D8 [웹화면] 「새 룩북」 으로 만든 룩북 표지 아래 「비공개」 알약이 보인다. 알약을 누르면 「「<이름>」 공개 범위」 시트가 열리고, 「전체 공개」 를 누르면 「「<이름>」을 전체 공개로 바꿨어요」 와 함께 알약이 「전체 공개」 로 바뀐다. 「일부 공개」 를 누르면 고정 버튼이 회색 「공개할 룩을 골라 주세요」 이고, 룩 두 칸을 고르면 「공개할 룩 2 / M」, 「고른 2개 공개하기」 로 바뀐다. 누르면 「「<이름>」에서 룩 2개를 공개했어요」 가 뜨고 알약이 「일부 공개」 다. 시트를 다시 열면 그 두 칸이 골라져 있고, 새로고침 뒤에도 같다.
- [ ] D9 [웹화면] 일부 공개 룩북 크게 보기에서 고르지 않은 룩의 칩이 「이 룩 비공개」 다. 누르면 「이 룩 공개 중」 으로 바뀌고 「이 룩을 내 프로필에 보여요」 가 뜬다. 전체 공개와 비공개 룩북에서는 이 칩이 보이지 않는다. 머리 줄 아래 공개 범위 알약을 누르면 같은 공개 범위 시트가 열린다.
- [ ] D10 [웹화면] 대표 룩이 없으면 「룩북」 칸 맨 위에 「대표 룩 0 / 3」, 「아직 대표 룩이 없어요」, 「대표 룩 고르기」 가 보인다. 「대표 룩 고르기」 시트에서 공개 룩 셋을 누르면 누른 순서대로 1, 2, 3 이 붙고, 넷째를 누르면 「지금 등급에서는 대표 룩을 3개까지 추가할 수 있어요」 가 뜬다. 「선택 완료」 뒤 무대가 「대표 룩 3 / 3」 이고 그 순서로 옆으로 넘어가며 점 표시가 따라온다. 새로고침 뒤에도 같다. 「입은 옷 N」 은 입은 옷 시트를 열고, 「내 룩북 전체 보기 >」 는 책장으로 내려간다.
- [ ] D11 [웹화면] 「대표 룩 고르기」 시트의 비공개 룩에 「비공개」 배지가 있고, 누르면 「비공개 룩이에요. 공개하면 대표 룩에 추가할 수 있어요」 와 「공개하기」 가 뜬다. 「공개하기」 를 누르면 그 룩에 번호가 붙고 그 룩북 알약이 「일부 공개」 로 바뀐다. 룩북 크게 보기 「대표 룩에 추가」 칩은 누르면 「대표 룩이에요」 로 바뀐다.
- [ ] D12 [웹화면] 대표 룩이 든 룩북을 공개 범위 시트에서 「비공개」 로 바꾸면 「「<이름>」을 비공개로 바꿨어요. 대표 룩에서도 1개 해제했어요」 가 뜨고, 「룩북」 칸 무대 수가 하나 준다.
- [ ] D13 [웹화면] 기기 생년월일이 만 19세 이상인 새 계정으로 설정을 열면 「개인정보와 안전」 「공개 범위」 줄 값이 「전체 공개」 이고, 만 19세 미만이면 「나만 보기」 다. 줄을 누르면 「공개 범위」 시트가 열리고, 다른 값을 고르면 줄 값과 서버 `GET /v1/me` 의 `visibility` 가 바뀐다. 「나만 보기」 인 동안 룩북 공개 범위 시트에 「계정 공개 범위가 나만 보기라 지금은 아무에게도 보이지 않아요」 가 보인다.
- [ ] D14 [명령] 단위 시험: 만 나이 경계(오늘이 19번째 생일이면 「전체 공개」, 하루 전이면 「나만 보기」, 2월 29일 생일), 대표 룩 고르기 토글(순서, 빼면 번호 당김, 상한, 비공개 막기), 알림 문구의 을/를. `pnpm verify:fast` 통과.
- [ ] D15 [iOS] 아이폰 시뮬레이터 빌드에서 무대를 손가락으로 넘기면 점 표시가 따라오고, 공개 범위 시트의 룩 칸만 스크롤되며 고정 버튼이 보인다.
- [ ] D16 [명령] 바꾼 화면과 이웃 화면 e2e(새 `lookbook-visibility.spec.ts`, `lookbook.spec.ts`, `lookbook-worn.spec.ts`, `lookbook-grid.spec.ts`, `lookbook-rename.spec.ts`, 설정을 여는 시험) 로컬 통과, `pnpm test:db` 통과, PR CI verify 통과.

## 바꿀 파일과 새 파일

- 서버(T17-1): 새 판 `apps/api/db/migrations/0029_lookbook_visibility.sql`, `apps/api/src/lookbook/routes.ts`(책장과 룩 칸, 옮기기와 복사), 새 `apps/api/src/lookbook/visibility-routes.ts`(공개 범위, 대표 룩 주소), `apps/api/src/account/routes.ts`(`/v1/me` 의 visibility, 계정 범위 주소), `apps/api/src/app.ts`(꽂기), 새 DB 시험 `apps/api/src/lookbook/visibility.db.test.ts`(2040년), `scripts/test-db.mjs`(출시 DB 꼴 권한 확인 줄), `scripts/e2e-api.mjs`(스위치 켜기), `apps/api/AGENTS.md`(해 배정, 주소).
- 앱 공개 범위(T17-2): `packages/lookbook/src/domain/`(새 `lookbook-visibility.ts`와 시험), `packages/lookbook/src/index.ts`, `packages/profile/src/domain/`(새 `profile-visibility.ts`와 시험), `packages/profile/src/index.ts`, `apps/mobile/src/composition/lookbook.ts`, `account.ts`, `app/(tabs)/fitting/lookbook.tsx`, `src/ui/book-cover.tsx`(알약), 새 `src/ui/lookbook-visibility-sheet.tsx`, `app/lookbook/[id].tsx`(알약, 「이 룩 비공개」 칩), `src/ui/lookbook-sheets.tsx`(옮기기 안내), `app/settings.tsx`(줄과 시트), `GLOSSARY.md`.
- 앱 대표 룩(T17-3): 새 `src/ui/featured-look-stage.tsx`, 새 `src/ui/featured-look-picker-sheet.tsx`, `app/(tabs)/fitting/lookbook.tsx`(무대), `app/lookbook/[id].tsx`(「대표 룩에 추가」 칩), `composition/lookbook.ts`, `packages/lookbook` 도메인(고르기 토글), `GLOSSARY.md`.
- e2e: 새 `e2e/lookbook-visibility.spec.ts`, `e2e/server-looks.ts`(룩 준비 도우미에 공개 범위 준비 더하기). 증거 `docs/plans/evidence/T17/`.

GLOSSARY 에 먼저 더할 이름: 「공개 범위」(룩북) `lookbooks.visibility`, 공개 범위 알약 `VisibilityPill`, 공개 범위 시트 `LookbookVisibilitySheet`, 「이 룩 비공개」/「이 룩 공개 중」 `looks.is_public`, 대표 룩 `featured_looks`, 대표 룩 무대 `FeaturedLookStage`, 「대표 룩 고르기」 `FeaturedLookPickerSheet`, 「대표 룩에 추가」/「대표 룩이에요」, 계정 「공개 범위」 `users.profile_visibility`, 「나만 보기」, 「룩북 공개 범위」 스위치 `lookbook_visibility`. 기능 스위치 줄의 다섯 개 목록도 고친다.

## subtask 순서

- T17-1 서버: 판 0029, 함수, 칸 단위 권한, 주소, 남에게 보일 룩 함수, DB 시험, 스위치 (D1~D6). 판과 시험만으로 300줄을 넘을 수 있다. 판, 라우트, 시험이 한 묶음이라 나누지 않고 PR 본문에 까닭을 쓴다.
- T17-2 앱 공개 범위: 책장 알약, 공개 범위 시트, 크게 보기 알약과 「이 룩 비공개」 칩, 설정 「공개 범위」, 19세 미만 첫 값 (D7, D8, D9, D13, D14 일부).
- T17-3 앱 대표 룩: 무대, 「대표 룩 고르기」, 「대표 룩에 추가」 칩, 「공개하기」, 해제 알림 (D10, D11, D12, D14 나머지).
- 마감: e2e 전부, 시뮬레이터 확인, 판정 (D15, D16).

## 화면 테스트 시나리오

- 준비: `pnpm api:dev` 대신 이 worktree 포트로 e2e 서버를 띄운다(`NUNO_E2E_PORT=8492`, `NUNO_E2E_API_PORT=9192`). 시험 계정으로 로그인하고 가짜 공급사로 룩 넷을 만들어 룩북 둘(「겨울 출근」, 「주말」)에 나눠 담는다.
- D7: 관리자로 `lookbook_visibility` 를 끈다 → 「룩북」 칸에 무대와 알약이 없음 → 「겨울 출근」 표지를 눌러 크게 보기, 칩 줄에 「룩북에 추가」 와 공유 칩만 있음 → 마이 → 설정, 「개인정보와 안전」 에 「공개 범위」 줄이 없음. 다시 켠다.
- D8: 책장 끝 「새 룩북」 → 「봄 나들이」 만들기 → 표지 아래 「비공개」 → 「겨울 출근」 알약 → 「전체 공개」 → 알림, 알약 → 다시 열어 「일부 공개」 → 회색 버튼 → 두 칸 고르기 → 「고른 2개 공개하기」 → 알림 → 다시 열어 두 칸 확인 → 새로고침 → 같은지 확인.
- D9: 「겨울 출근」(일부 공개) 크게 보기 → 고르지 않은 룩으로 넘김 → 「이 룩 비공개」 → 「이 룩 공개 중」, 알림 → 「주말」(비공개) 크게 보기 → 칩 없음 → 머리 줄 아래 알약 → 시트.
- D10: 「룩북」 칸 맨 위 빈 무대 → 「대표 룩 고르기」 → 공개 룩 세 칸 → 번호 1, 2, 3 → 넷째 → 알림 → 「선택 완료」 → 무대 「대표 룩 3 / 3」 → 옆으로 끌기, 점 → 새로고침 → 「입은 옷 N」 → 시트 → 닫기 → 「내 룩북 전체 보기 >」 → 책장이 보임.
- D11: 「대표 룩 고르기」 에서 한 칸 빼기 → 「주말」 룩(「비공개」 배지) 누르기 → 알림의 「공개하기」 → 번호 → 「선택 완료」 → 「주말」 알약 「일부 공개」. 크게 보기에서 공개 룩 하나 「대표 룩에 추가」 → 「대표 룩이에요」.
- D12: 대표 룩이 든 「주말」 알약 → 「비공개」 → 알림 끝 「대표 룩에서도 1개 해제했어요」 → 무대 수 확인.
- D13: 앱 초기화 뒤 생년월일을 성인으로 가입 → 설정 줄 「전체 공개」. 앱 초기화 뒤 만 19세 미만 생년월일로 가입 → 「나만 보기」 → 시트에서 「전체 공개」 → 줄 값, `GET /v1/me` 확인 → 다시 「나만 보기」 → 룩북 공개 범위 시트 안내 한 줄.
- D15: 시뮬레이터에서 무대 끌기, 공개 범위 시트 룩 칸 스크롤.
- 매 항목 스크린숏을 `docs/plans/evidence/T17/` 에 두고 Read 로 열어 판정한다. 콘솔과 네트워크 오류도 본다.

## 위험과 되돌리는 법

- 칸 단위 권한으로 바꾸면 빠뜨린 칸을 쓰는 기존 코드가 권한 오류를 낸다. 판 적용 뒤 기존 룩북 DB 시험과 `lookbook*.spec.ts` 를 모두 돌린다. 판 함수(판 0003, 0006, 0012, 0022 의 `INSERT INTO looks`)는 SECURITY DEFINER 라 영향이 없는지 시험으로 본다.
- 판 0029 는 기존 룩북을 모두 비공개로 둔다. 출시 전이라 공개였던 룩북이 없다.
- 공개 범위가 잘못 열리면 운영 명령 `ops switch lookbook_visibility off` 로 남에게 보일 룩 함수가 바로 빈 결과를 낸다.
- 등급 Task 전까지 상한이 3 으로 고정이다. 와이어프레임 예시 「3 / 5」 와 다르다.
- T16 의 출시 범위 스위치와 잇는 일은 머지 뒤 메인 세션이 한다. 그전까지 `lookbook_visibility` 하나로 켜고 끈다.
- 0028 판이 이 브랜치보다 늦게 머지되면 판 순서가 번호와 다르게 적용될 수 있다. 0029 는 0028 의 표에 기대지 않는다.
- 다른 worktree 와 e2e 를 함께 돌릴 때 포트(8492, 9192, 54491~54493, 39071)와 `COMPOSE_PROJECT_NAME=nuno-t17` 을 반드시 붙인다.
