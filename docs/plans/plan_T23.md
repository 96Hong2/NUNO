# plan_T23: 챌린지(이번 주 챌린지와 「챌린지에 올리기」)

> 작성 2026-12-05, 상태: 구현 끝, DoD 판정

## 목표

2차 출시 홈에서 이번 주 챌린지 카드와 무대 「챌린지」 단추가 보이고, 「참여하기」 를 누르면 피팅룸 「코디」 로 간다.
게시물 올리기 「글 쓰기」 의 「「<제목>」 챌린지에 올리기」 를 켜고 올리면 게시물에 챌린지 꼬리표가 붙는다.
카드의 「N명이 입어봤어요」 와 작은 사진 셋은 꼬리표가 붙은 게시물에서 나온다.
이번 주 챌린지는 운영자가 운영 명령으로 넣는 서버 표에서 읽고, 주는 한국 날짜의 월요일부터 일요일까지다.
모두 출시 범위 스위치(`release_scope_2`)와 T19 피드 스위치(`feed_posts` 와 그 위의 두 스위치) 뒤에 둔다.

## 지시 원문

워크플로 작업 지시(2026-12-05)의 T23 줄: 「챌린지(이번 주 챌린지와 「챌린지에 올리기」). 와이어프레임 v34 2차 출시 챌린지 화면을 그대로 만든다. 챌린지 글은 T19 게시물로 올리고 챌린지 꼬리표를 단다. 이번 주 챌린지 목록은 운영자가 넣는 서버 표(운영 명령이나 SQL, apps/api/ops)로 두고 개발과 e2e DB 에는 견본 챌린지를 넣는다. 주는 한국 날짜(@nuno/clock)로 정한다. 보상(골드 등)이 와이어프레임에 있으면 골드 원장 규칙(apps/api/src/gold)을 따른다.」
같은 지시가 정한 것: 작업 폴더 `NUNO-t23`(브랜치 `app/t23`, T19 브랜치 `app/t19` 위), 서버 판 0037, 기기 판이 필요하면 22, DB 시험 해 2049, 2차 출시 화면은 `useReleaseScope` 뒤, 남의 글이 보이는 화면은 차단(T8), 공개 범위(T17), 신고(T11), 19세 미만 보호(T18 결정)를 그대로 따르고 신고와 숨김 길을 둔다.
상위 지시(로드맵 T15~T23 절): 「일단 로드맵에서 다음 작업들 해줘. 지금 홈 피팅룸 마이밖에 없는데, 다른 중요 기능들 추가해줘. 키가 반드시 필요한 기능 외에 기능들 얼른 만들어줘.」

## 기준 문서

- 와이어프레임 v34 2차 출시 홈: 무대 왼쪽 단추 「트윈 바꾸기」, 「오늘 추천」, 「챌린지」, 「룩북」(`hm17.chal`), 피드 카드 사이 묶음(`isPromo`)의 챌린지 카드(`V.ch`).
- 와이어프레임 v34 룩북 저장 시트(`sh.lb`)의 「「가을 레이어드」 챌린지에 올리기」 줄(`hasChal`, `chalOn`, `chalTap`), 코디 무대 칩 「가을 레이어드」(`co.chal`).
  - 참여 동작(`V.ch.join`): `chal: true` 로 두고 피팅룸 「코디」 로 간다. 저장 시트를 열면 줄이 켜진 채 보이고, 저장하면 `chal` 을 끈다.
  - v24 숨김 층이 1차 출시에서 「챌린지」, 「마켓」 단추를 숨긴다(`['챌린지', '마켓'].forEach(... hide)`).
- 와이어프레임 화면 증거: 이 Task 에서 v34 빌드 원본 `cap.mjs` 로 찍어 `docs/plans/evidence/T23/wf/` 에 두었다.
  - `wf-01-home-stage-second.png`: 2차 출시 홈 무대(왼쪽 넷째 줄까지 「챌린지」 깃발 단추).
  - `wf-02-home-challenge-card.png`: 「추천」 시트를 올리고 내린 화면의 챌린지 카드.
  - 룩북 저장 시트의 챌린지 줄과 코디 무대 칩은 v34 층이 옛 시트를 덮어 화면으로 찍히지 않았다. 빌드 HTML 의 마크업(아래 「화면 구성」)을 기준으로 삼는다.
- PRD v12 05장 「2차 출시로 미룬 것」 의 「메시지, 팬챗, 챌린지, 트윈룸」. PRD 에 챌린지 화면 설계와 Confirmation 은 없다.
- 기능 조사(`features.json`): 「홈 무대 단추 「챌린지」(1차에서 숨김), 홈 피드 「이번 주 챌린지: 가을 레이어드」 카드, 게시물 올리기 화면 「챌린지에 올리기」」, 「게시물 기능이 먼저 있어야 한다」.
- 보상: 와이어프레임과 PRD 어디에도 챌린지 골드나 보상이 없다. 그래서 골드 원장은 건드리지 않는다(결정 10).
- `docs/roadmap.md` 의 T23 줄: 「챌린지(이번 주 챌린지와 「챌린지에 올리기」)」, 선행 T19. 로드맵에 T23 DoD 문장은 없다. 이 계획의 DoD 를 메인 세션이 로드맵 절에 옮긴다.

## 착수 실측

서버
- 작업 폴더는 `origin/app/t19`(e2a61da) 위다. 서버 판은 0034(`0034_feed_posts.sql`, T19)까지 있고 0035, 0036 은 다른 갈래가 쓴다. 이 Task 는 0037 을 쓴다.
- 판 0034 `posts` 표: `id, user_id, result_id, look_id, title, body, tags, sponsored, visibility, worn_items, client_request_id, created_at, hidden_at, hidden_reason`. 챌린지 칸이 없다.
- `nuno_create_post(user, look, title, body, tags, sponsored, visibility, client_request_id, now)` 9인자다. 확인 순서는 자기 행 잠금, 계정 상태, 같은 요청, 스위치(`nuno_feed_on`), 내 룩, 하루 상한(한국 날짜 20건)이다.
- 남에게 열리는 조건은 `nuno_post_open(작성자, 공개 범위, 보는 사람)` 이고 `nuno_feed` 가 줄마다 `p.hidden_at IS NULL`, `g.hidden_at IS NULL`, `g.storage_state <> 'deleted'`, `hidden_posts` 제외를 함께 건다. 챌린지 사진 줄도 같은 조건을 써야 한다.
- 주소는 `apps/api/src/feed/feed-routes.ts`(`feedRoutes({ db, now, store })`), 글 검사는 `feed/post-input.ts` 이고 `apps/api/src/app.ts` 31줄에서 꽂는다. 그림 주소는 `store.signedUrl(key, now())` 다.
- `apps/api` 는 이미 `@nuno/feed`, `@nuno/profile` 을 `workspace:*` 로 쓴다. `@nuno/clock` 은 쓰지 않는다.
- 운영 명령은 `apps/api/src/composition/ops.ts` 하나이고 `switch <키> on|off --reason` 만 받는다. 관리 계정으로 붙어 `SET LOCAL ROLE nuno_ops` 뒤 `nuno_ops_set_switch` 를 부른다(판 12). 운영 SQL 은 `apps/api/ops/sql/*.sql` 셋이다.
- 개발, e2e, RDS 개발 서버 DB 준비는 모두 `scripts/e2e-api.mjs`(`--dev`, 기본, `--remote`)다. 판 옮기기와 dev-grants 뒤 `UPDATE feature_switches ... 'feed_posts'` 로 켠다. 견본 행을 넣을 자리가 여기다.
- DB 시험 해: 2046 은 T19, 2045 는 T24 다. 이 Task 는 2049 를 쓴다. 2049-03-01 이 월요일이다.
- `@nuno/clock` 은 `Clock` 과 `toKstDateString` 만 낸다. 주의 시작일을 구하는 함수는 없다.

앱
- 홈 무대 왼쪽 열(`app/(tabs)/home.tsx` 472~490줄)은 「트윈 바꾸기」, 「오늘 추천」, 「룩북」 셋이다. 「챌린지」 가 없다.
- 2차 홈 시트는 `src/ui/home-feed-sheet.tsx` 의 `HomeFeedSheet` 다. 큰 판, 얼굴 줄, 2열 카드(`FeedCard`) 차례이고 카드 사이 묶음이 없다. `canUseFeed()`(`composition/feed.ts`)가 2차 범위와 피드 스위치를 함께 본다.
- 게시물 올리기(`app/post/new.tsx`, 340줄) 「글 쓰기」 는 작은 그림, 글 칸, 태그 칸, 「협찬이에요」, 공개 범위 칩 셋, 안내 글(`composeNotes`) 차례다. `look` 주소 값을 받으면 그 룩을 골라 둔 채 연다. 지금 이 값을 넘기는 화면은 없다.
- `createPost(draft)` 결과는 `created`, `closed`, `too_many`, 그 밖이다. 올리면 홈 「추천」 맨 위로 가서 「올렸어요」 를 띄운다.
- 완성 룩 결과 화면(`app/generate/[jobId].tsx` 185~210줄)은 룩북에 저장하면 「모든 룩에 저장했어요」 와 「룩북에서 보기」 알림을 띄운다. `keepJob` 이 서버 룩 ID 를 돌려준다.
- 앱의 「룩북 저장」 시트(`src/ui/look-save-sheet.tsx`)는 영수증 꼴 제목 시트이고, 와이어프레임 `sh.lb` 의 「피드에 올리기 / 나만 보기」, 태그, 협찬 칸이 없다. 피드에 올리는 일은 T19 게시물 올리기가 맡았다.
- 코디 화면(`app/(tabs)/fitting/coordi.tsx`, 1130줄)과 무대(`src/ui/coordi-stage.tsx`)에는 「대보는 중」 같은 무대 이름표가 없다. 칩을 둘 자리를 새로 정해야 한다.
- 알림(`useAppToast().show(message, actions, options)`)은 단추를 여러 개 받는다.
- main 의 기기 판은 18(T24)까지이고 T19 는 기기 판을 쓰지 않았다. 이 Task 도 쓰지 않는다(결정 7).

## 와이어프레임 v34 화면 구성과 문구

### 홈 무대(`wf-01`)

1. 왼쪽 열: 「트윈 바꾸기」, 「오늘 추천」, 「챌린지」(깃발 아이콘, 회색 원), 「룩북」 차례. 오른쪽 열 「트윈 꾸미기」, 「코디」, 「마켓」.
2. 1차 출시 범위에서는 「챌린지」 와 「마켓」 이 숨는다.
3. 「챌린지」 를 누르면 「참여하기」 와 같은 동작이다(`hm17.chal → V.ch.join`).

### 홈 피드의 챌린지 카드(`wf-02`)

1. 자리: 2열 카드 목록에서 넷째 카드 뒤(카드가 넷보다 적으면 맨 뒤)에 두 칸을 다 쓰는 묶음이 끼어든다(`mid = min(4, 카드 수)`). 묶음은 날씨 카드, 챌린지 카드, 「트윈 마켓 새 상품」 줄 차례다.
2. 챌린지 카드: 회색 바탕, 둥근 모서리 16. 첫 줄은 깃발 아이콘과 「이번 주 챌린지: 가을 레이어드」(넘치면 말줄임).
3. 둘째 줄 왼쪽: 3:4 작은 사진 셋(폭 40), 그 아래 작은 회색 글 「2,316명이 입어봤어요」. 오른쪽: 테두리 단추 「참여하기」.
4. 「참여하기」 를 누르면 피팅룸 「코디」 로 가고 챌린지에 참여한 상태가 된다(`chal: true`).

### 코디 무대 칩(`co.chal`)

참여한 동안 코디 무대 위쪽 이름표 줄에 흰 둥근 칩 「가을 레이어드」(높이 26, 그림자)가 붙는다.

### 「챌린지에 올리기」 줄(`sh.lb`)

1. 자리: 공개 범위 칩(「피드에 올리기」, 「나만 보기」) 바로 아래, 위 여백 12, 높이 44.
2. 꼴: 22px 둥근 네모 체크 상자(켜지면 검은 바탕에 흰 체크)와 「「가을 레이어드」 챌린지에 올리기」.
3. 참여한 상태로 시트를 열 때만 줄이 보이고, 켜진 채 시작한다. 누르면 켜고 끈다. 저장하면 참여 상태가 풀린다.

## 결정

- 결정 1. 판 0037 이 표 하나와 `posts` 칸 하나를 더한다.
  - `challenges(id uuid PRIMARY KEY, week_start date NOT NULL UNIQUE, title text NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`.
    - `week_start` 는 그 주 월요일이다. `CHECK (extract(isodow FROM week_start) = 1)`.
    - `title` 은 1~`CHALLENGE_TITLE_MAX`(20자), 줄바꿈 없음. 카드 첫 줄과 「「<제목>」 챌린지에 올리기」 가 한 줄에 들어가는 길이다.
    - 한 주에 챌린지 하나다(`UNIQUE (week_start)`). 지시의 「이번 주 챌린지 목록」 은 주마다 한 줄씩 쌓이는 표로 읽었다(버린 안 1).
    - `REVOKE ALL ON challenges FROM PUBLIC`, `GRANT SELECT ON challenges TO nuno_ops`. `nuno_api` 에는 표 권한을 주지 않는다.
  - `posts.challenge_id uuid REFERENCES challenges (id) ON DELETE SET NULL`. 색인 `posts_challenge (challenge_id, created_at DESC, id DESC) WHERE challenge_id IS NOT NULL`.
  - 새 기능 스위치는 더하지 않는다. 챌린지는 게시물 위에 서 있어 `nuno_feed_on()` 이 그대로 연다. 운영자가 챌린지를 내리려면 그 주 행을 지운다(결정 6).
  - 계정 삭제 확정은 고치지 않는다. `posts` 가 `users` CASCADE 라 꼬리표도 함께 지워진다. `challenges` 는 사용자 외래 키가 없다.
- 결정 2. 주는 한국 날짜의 월요일부터 일요일까지이고, 계산은 `@nuno/clock` 한 곳이다.
  - `@nuno/clock` 도메인에 `toKstWeekStart(instant: Date): string`(한국 날짜로 그 주 월요일 `YYYY-MM-DD`)을 더하고 `toKstDateString` 위에 만든다.
  - API 가 `toKstWeekStart(now())` 로 주를 구해 DB 함수에 `p_week_start` 로 넘긴다. SQL 에는 주 계산을 두지 않는다. 그래서 읽기와 「올리기」 판정이 같은 주를 본다.
  - `apps/api/package.json` 에 `"@nuno/clock": "workspace:*"` 를 더한다(새 외부 의존성 아님).
- 결정 3. DB 함수(모두 SECURITY DEFINER, `REVOKE EXECUTE ... FROM PUBLIC` 뒤 필요한 역할에만 준다).
  - `nuno_current_challenge(p_viewer_id, p_week_start)` → `(challenge_id, title, week_start, joined_count)`. `nuno_feed_on()` 이 거짓이거나 그 주 행이 없으면 행이 없다. `nuno_api` 에 준다.
    - `joined_count` 는 그 챌린지 꼬리표가 붙은 게시물을 올린 서로 다른 사용자 수다. 게시물과 결과가 숨겨지지 않았고 결과가 지워지지 않았고 작성자가 `active` 인 줄만 센다.
    - 공개 범위와 차단은 세지 않는다. 사람 수만 나오고 누구인지는 나오지 않기 때문이다. 19세 미만 나만 보기 계정의 참여도 수에는 든다.
  - `nuno_challenge_posts(p_viewer_id, p_challenge_id, p_limit)` → `(post_id, r2_key)`. 보는 사람에게 열린 꼬리표 게시물(`nuno_feed` 와 같은 조건: `nuno_post_open`, 숨김, 결과 상태, `hidden_posts` 제외)을 최근 순으로 `CHALLENGE_THUMBS`(3장)까지. `nuno_api` 에 준다.
  - 판 0034 의 9인자 `nuno_create_post` 를 지우고 `p_challenge_id uuid`, `p_week_start date` 를 더한 11인자로 다시 만든다. 판 0034 는 손대지 않는다.
    - 확인 순서는 그대로 두고 「내 룩」 뒤, 「하루 상한」 앞에 챌린지를 본다. `p_challenge_id` 가 있는데 `challenges` 에 `id = p_challenge_id AND week_start = p_week_start` 인 행이 없으면 `challenge_closed` 다.
    - 같은 `client_request_id` 다시 보내기는 지금처럼 챌린지 판정보다 먼저 앞 게시물을 돌려준다.
    - 새 함수에 `nuno_api` EXECUTE 를 다시 준다. 지운 9인자 함수의 권한은 함께 사라진다.
  - `nuno_ops_add_challenge(p_week_start, p_title)` → 새 ID. 만든 사람 칸은 `session_user`(접속한 관리 계정 이름)이다. 같은 주가 이미 있으면 UNIQUE 오류가 그대로 난다. `nuno_ops_remove_challenge(p_id)` → boolean. 꼬리표는 SET NULL 로 풀린다. 둘 다 `nuno_ops` 에만 준다.
- 결정 4. 주소(`apps/api/src/feed/`, ADR 0002). 모두 로그인 필요, 피드 스위치 꺼짐은 503 `switch_off`.
  - 새 `feed/challenge-routes.ts` 의 `GET /v1/challenges/current` → `{ challenge: { challengeId, title, weekStart, joinedCount, posts: [{ postId, imageUrl }] } | null }`. 그 주 챌린지가 없으면 200 과 `null` 이다.
  - `POST /v1/posts` 본문이 `challengeId`(UUID, 없어도 된다)를 더 받는다. 꼴이 틀리면 400 `invalid_body`, `challenge_closed` 면 409 `challenge_closed` 다. 검사는 `feed/post-input.ts` 에 더한다.
  - `GET /v1/posts/:postId` 와 피드 카드 꼴은 바꾸지 않는다(결정 9).
- 결정 5. 개발과 e2e DB 의 견본 챌린지.
  - `scripts/e2e-api.mjs` 가 스위치를 켠 바로 뒤에 「가을 레이어드」 를 이번 주부터 4주 뒤까지 다섯 주에 넣는다. `ON CONFLICT (week_start) DO NOTHING` 이라 여러 번 돌려도 같다.
  - 주 계산은 SQL 이 아니라 `toKstWeekStart` 를 부르는 작은 스크립트(`apps/api/src/composition/seed-challenges.ts`)가 값을 만들어 넣는다(결정 2 의 한 곳 원칙). `created_by` 는 `scripts/e2e-api.mjs`.
  - 출시 DB 에는 판이 행을 넣지 않는다. 판만 적용한 DB 의 `GET /v1/challenges/current` 는 피드 스위치가 꺼져 503 이다.
- 결정 6. 운영자가 챌린지를 넣고 빼는 길.
  - `ops.ts` 가 `challenge add <주 월요일 YYYY-MM-DD> <제목>` 과 `challenge remove <ID>` 를 더 받는다. 월요일이 아니거나 20자를 넘으면 DB CHECK 오류를 그대로 「챌린지를 넣지 못했다: …」 로 알린다.
  - 목록과 참여 수 조회는 새 운영 SQL `apps/api/ops/sql/challenges.sql`(주, 제목, 참여한 사람 수, 꼬리표 게시물 수, 만든 사람)이다.
- 결정 7. 「참여하기」 상태는 기기 DB 에 두지 않고 앱 실행 동안만 기억한다.
  - 새 `apps/mobile/src/composition/challenge.ts` 가 `loadCurrentChallenge()`, `joinChallenge(id)`, `joinedChallenge()`, `leaveChallenge()` 를 낸다. 참여한 챌린지 ID 는 모듈 안 값이다.
  - 와이어프레임도 참여 상태를 저장 한 번까지만 들고 있다. 앱을 다시 켜면 풀리는 것은 위험 3 으로 둔다. 기기 판 22 는 쓰지 않는다.
  - 게시물을 올리면(꼬리표와 상관없이) 참여 상태가 풀린다. 와이어프레임 `saveLB` 가 `chal: false` 로 되돌리는 것과 같다.
- 결정 8. 화면.
  - 무대 「챌린지」: `home.tsx` 왼쪽 열 「오늘 추천」 과 「룩북」 사이. 깃발 아이콘 회색 원. `canUseFeed()` 가 참이고 이번 주 챌린지가 있을 때만 보인다. 누르면 「참여하기」 와 같다.
  - 챌린지 카드 `ChallengeCard`(새 `src/ui/challenge-card.tsx`): `HomeFeedSheet` 의 카드 목록에서 넷째 카드 뒤(넷보다 적으면 맨 뒤, 하나도 없으면 빈 상태 글 위)에 두 칸 폭으로 끼운다. 「추천」, 「팔로잉」 두 탭 모두다(와이어프레임 `homeRows` 가 탭과 상관없다).
    - 첫 줄 깃발과 「이번 주 챌린지: <제목>」, 둘째 줄 작은 사진(있는 만큼, 최대 셋)과 「N명이 입어봤어요」, 오른쪽 「참여하기」.
    - 참여한 사람이 없으면 사진 줄 없이 「아직 참여한 사람이 없어요」. 와이어프레임에 없는 문구라 wording 기준으로 썼다.
    - 작은 사진을 누르면 그 게시물 상세가 열린다. 와이어프레임 사진은 누르지 않는 그림이지만, 남의 사진이 보이는 자리마다 신고와 숨김 길(상세 「⋯」)이 있어야 해서 더했다.
    - 날씨 카드와 「트윈 마켓 새 상품」 줄은 이번에 두지 않는다(결정 11).
  - 「참여하기」: `joinChallenge(id)` 뒤 피팅룸 「코디」 로 간다(`router.navigate("/fitting/coordi")`).
  - 코디 무대 칩 `ChallengeChip`: 참여한 동안 코디 무대 위쪽 가운데에 흰 둥근 칩 「<제목>」. 무대 이름표 줄이 앱에 없어 가운데 위에 둔다. 누르지 않는다.
  - 결과 화면 룩북 저장 알림: 참여한 동안에는 「룩북에서 보기」 대신 「챌린지에 올리기」 단추를 단다. 누르면 그 룩을 골라 둔 게시물 올리기(`/post/new?look=<ID>`)가 열린다. 와이어프레임은 룩북 저장 시트에서 바로 올리지만 앱은 올리기를 게시물 올리기 화면이 맡아서, 저장 바로 뒤에 그 화면으로 잇는다.
  - 게시물 올리기 「글 쓰기」 줄 「「<제목>」 챌린지에 올리기」: 공개 범위 칩 바로 아래, 22px 체크 상자와 글.
    - 이번 주 챌린지가 있으면 늘 보인다. 참여한 상태로 열면 켜진 채, 아니면 꺼진 채 시작한다. 와이어프레임은 참여해서 열 때만 줄이 보이지만, 앱은 참여 상태가 실행 동안만 남아(결정 7) 줄을 숨기면 다시 켤 길이 없다.
    - 켜고 올리면 `challengeId` 를 함께 보낸다. 409 `challenge_closed` 면 줄을 끄고 숨긴 뒤 「이번 주 챌린지가 끝났어요」 를 띄운다. 와이어프레임에 없는 문구다.
  - 1차 출시 범위, 피드 스위치 꺼짐, 로그인 전, 이번 주 챌린지 없음, 챌린지 읽기 실패에서는 무대 단추, 카드, 칩, 줄, 알림 단추가 모두 보이지 않는다.
- 결정 9. 꼬리표는 데이터로만 붙인다. 게시물 상세와 피드 카드에는 챌린지 표시를 더하지 않는다. 와이어프레임 게시물 상세(`S30`)에 챌린지 표시가 없다. 꼬리표가 화면에 드러나는 곳은 챌린지 카드의 사진과 참여 수다. 기획자 확인 항목으로 올린다.
- 결정 10. 보상은 만들지 않는다. 와이어프레임 v34, PRD v12 어디에도 챌린지 골드, 배지, 등급 점수가 없다. 골드 원장(`apps/api/src/gold`)은 고치지 않는다.
- 결정 11. 와이어프레임에 있고 이번에 두지 않는 것과 까닭.
  - 묶음의 날씨 카드: 상업 이용 날씨 키가 필요하다(로드맵 T15~T23 절에서 뺀 것, T19 결정 7 과 같다).
  - 묶음의 「트윈 마켓 새 상품」 줄과 무대 「마켓」 단추: 트윈 마켓(T22) 길이고 챌린지 범위가 아니다.
  - 지난 챌린지 모아 보기, 챌린지 게시물 목록 화면: 와이어프레임에 화면이 없다.
- 결정 12. 19세 미만, 차단, 공개 범위, 신고는 T19 게시물 규칙을 그대로 탄다.
  - 챌린지 사진 줄은 `nuno_post_open` 을 거쳐 나만 보기 계정의 게시물, 팔로우하지 않은 사람의 「팔로워만」 게시물, 차단 사이, 신고로 숨긴 게시물, 내가 숨긴 게시물을 내지 않는다.
  - 신고, 숨기기, 차단은 사진을 눌러 연 게시물 상세 「⋯」 의 T19 메뉴다. 챌린지 자체는 운영자가 쓴 글이라 신고 대상을 더하지 않는다.
  - 19세 미만 계정도 참여할 수 있다. 계정이 나만 보기면 그 게시물은 수에만 들고 남에게 사진으로 나오지 않는다.
- 결정 13. 순수 규칙과 문구는 `packages/feed` 도메인에 둔다. 새 컨텍스트를 만들지 않는다. 챌린지는 게시물의 꼬리표이고 게시물 규칙과 떨어지지 않는다.
  - `CHALLENGE_TITLE_MAX`, `CHALLENGE_THUMBS`, `challengeHeadline(title)`(「이번 주 챌린지: <제목>」), `challengeJoinedText(count)`(「2,316명이 입어봤어요」, 0 이면 「아직 참여한 사람이 없어요」), `challengeOptInLabel(title)`(「「<제목>」 챌린지에 올리기」), `CHALLENGE_CLOSED`, 묶음 자리 `challengeSlot(cardCount)`(넷째 뒤, 적으면 맨 뒤). 단위 시험을 붙인다.
  - 잇기는 `apps/mobile/src/composition/challenge.ts`. `createPost` 의 draft 에 `challengeId?` 를 더하고 결과에 `challenge_closed` 를 더한다.
- 결정 14. 새 DB 시험은 2049년 시각을 쓴다(`feed/challenge.db.test.ts`). 주는 2049-03-01(월)~03-07(일)과 그다음 주다. `apps/api/AGENTS.md` 해 배정 줄에 「T23 챌린지(`feed/challenge.db.test.ts`)는 2049년이다」 를 더한다.
- 결정 15. 화면 이름은 GLOSSARY 에 먼저 더한다.
  - 이번 주 챌린지 `challenges`, 챌린지 카드 `ChallengeCard`, 무대 「챌린지」, 「참여하기」 `joinChallenge`, 코디 무대 칩 `ChallengeChip`, 「「<제목>」 챌린지에 올리기」 `challengeId`, 챌린지 꼬리표 `posts.challenge_id`, 「N명이 입어봤어요」 `challengeJoinedText`, 「이번 주 챌린지가 끝났어요」 `CHALLENGE_CLOSED`.
  - 루트 `AGENTS.md` 「무엇을 바꾸려면」 표에 「이번 주 챌린지 표와 운영 명령, 챌린지 카드와 「챌린지에 올리기」」 줄을 더한다. `apps/api/AGENTS.md` 피드 절에 판 37 과 주 계산 줄을 더한다.

버린 안
- 버린 안 1. 한 주에 챌린지 여럿: 와이어프레임 카드가 「이번 주 챌린지: <제목>」 하나이고 올리기 줄도 하나다. 여럿이면 고르는 화면이 따로 든다.
- 버린 안 2. 챌린지 전용 기능 스위치(`weekly_challenge`): 그 주 행을 지우면 바로 내려가고, 게시물 신고 밀림은 이미 `feed_posts` 를 끈다. 스위치를 더하면 출시 DB 꼴 검사와 e2e 켜기만 늘어난다.
- 버린 안 3. 주를 SQL `date_trunc('week', now() AT TIME ZONE 'Asia/Seoul')` 로 구하기: 지시가 `@nuno/clock` 으로 정했고, 앱과 서버에 주 계산이 둘이 된다.
- 버린 안 4. 챌린지 태그를 해시태그(`#가을레이어드`)로 붙이기: 태그 5개 상한을 먹고, 사용자가 같은 글자를 쳐도 꼬리표가 되어 참여 수가 흐려진다.
- 버린 안 5. 앱 「룩북 저장」 시트에 와이어프레임처럼 챌린지 줄을 두고 저장과 함께 게시물 올리기: 저장 시트에 공개 범위, 태그, 협찬 칸이 없어 게시물을 만들 값이 모자라다. T19 가 올리기를 한 화면으로 정했다.
- 버린 안 6. 참여 상태를 기기 표에 저장: 기기 판과 옮기기 단계가 들고, 와이어프레임도 저장 한 번까지만 들고 있다.

## DoD

- [x] D1 [DB] 판 0037 뒤 `GET /v1/challenges/current` 는 그 주(`toKstWeekStart`) 행이 있으면 200 과 `challengeId`, `title`, `weekStart`, `joinedCount`, `posts` 를 주고, 없으면 200 과 `challenge: null` 이다. 2049-03-01 00:00 KST(2049-02-28 15:00Z)에는 3월 1일 주를, 2049-02-28 23:59 KST 에는 앞 주를 준다.
- [x] D2 [DB] `POST /v1/posts` 에 이번 주 `challengeId` 를 넣으면 201 이고 그 게시물 `challenge_id` 가 그 ID 다. 지난주 챌린지, 다음 주 챌린지, 없는 ID 는 409 `challenge_closed` 이고 줄이 생기지 않는다. UUID 가 아닌 값은 400 `invalid_body` 다. `challengeId` 없이 보낸 요청과 기존 T19 게시물 DB 시험은 그대로 통과한다. 같은 `clientRequestId` 를 다시 보내면 챌린지가 끝난 뒤여도 200 과 앞 게시물 ID 다.
- [x] D3 [DB] `joinedCount` 는 보는 사람에게 사진으로 나올 수 있는 꼬리표 게시물을 올린 서로 다른 작성자 수다. 한 사람이 둘 올려도 1 이다. 신고로 숨긴 게시물, 결과를 숨기거나 지운 게시물, 정지 계정, 나만 보기 계정, 남의 「나만 보기」 게시물, 차단 사이, 내가 숨긴 게시물은 세지 않는다. 내 「나만 보기」 게시물은 나에게만 센다.
- [x] D4 [DB] `posts` 는 보는 사람에게 열린 꼬리표 게시물만 최근 순 3장까지다. 남의 「나만 보기」 게시물, 팔로우하지 않은 사람의 「팔로워만」 게시물, 작성자 계정이 나만 보기, 어느 쪽이든 차단, 신고로 숨김, 내가 숨긴 게시물은 없다. 그림 주소는 서명 주소다.
- [x] D5 [DB] 운영 함수: `nuno_ops` 로 `nuno_ops_add_challenge('2049-03-08', '겨울 니트')` 는 새 ID 를 주고 `created_by` 가 접속 계정 이름이다. 같은 주를 다시 넣거나, 화요일 날짜, 21자 제목은 오류다. `nuno_ops_remove_challenge` 뒤 그 행은 `removed_at`, `removed_by` 가 차고, 꼬리표 게시물의 `challenge_id` 는 남고, 현재 챌린지는 `null` 이고, 그 주에 새 챌린지를 넣을 수 있다. `nuno_ops_restore_challenge` 는 같은 주에 다른 챌린지가 없을 때만 되살린다. 계정 삭제 확정 뒤 그 사용자의 꼬리표 게시물은 0건이고 참여 수가 줄어든다.
- [x] D6 [DB] 출시 DB 꼴(`test:db` 의 dev-grants 없는 DB)에서 `nuno_api` 가 `challenges` 를 SELECT, INSERT 하면 권한 오류다. `nuno_current_challenge`, `nuno_challenge_posts`, 11인자 `nuno_create_post` 는 부를 수 있고 `nuno_ops_add_challenge`, `nuno_ops_remove_challenge` 는 권한 오류다. 판 0037 뒤 9인자 `nuno_create_post` 는 없다.
- [x] D7 [명령] 판만 적용한 DB 에 `challenges` 행이 0건이고 `GET /v1/challenges/current` 는 피드 스위치가 꺼져 503 `switch_off` 다. e2e DB 에는 이번 주부터 다섯 주의 「가을 레이어드」 가 모두 있고 같은 주는 한 줄이다(견본 SQL 을 두 번 넣어도 같다). `pnpm --filter api ops challenge add 2049-03-08 겨울 니트` 가 행을 넣고 `challenge remove <ID>`, `challenge restore <ID>` 가 내리고 되살린다. `ops/sql/challenges.sql` 이 주, 제목, 참여한 사람 수를 낸다.
- [x] D8 [웹화면] e2e 가 출시 범위를 `first` 로 주거나 `feed_posts` 를 꺼짐으로 주면 홈 무대 왼쪽 열이 「트윈 바꾸기」, 「오늘 추천」, 「룩북」 셋이고 챌린지 카드가 없다. 2차 범위에서 e2e 가 `/v1/challenges/current` 를 `null` 로 주면 무대 「챌린지」, 카드, 「글 쓰기」 의 챌린지 줄이 모두 없다.
- [x] D9 [웹화면] 2차 범위 홈 무대 왼쪽 열이 「트윈 바꾸기」, 「오늘 추천」, 「챌린지」, 「룩북」 차례다. `wf-01-home-stage-second.png` 와 나란히 놓고 결정 11 의 「마켓」 말고는 같다.
- [x] D10 [웹화면] 「추천」 에 카드가 다섯 이상이면 넷째 카드 다음에 두 칸 폭 챌린지 카드가 있고, 깃발과 「이번 주 챌린지: 가을 레이어드」, 작은 사진, 「N명이 입어봤어요」, 「참여하기」 가 보인다. 다른 계정이 꼬리표 게시물을 올리면 A 의 참여 수가 1 오르고 첫 사진이 그 게시물이다. 응답을 사진 셋과 `joinedCount: 2316` 으로 가로채면 사진 셋과 「2,316명이 입어봤어요」, `joinedCount: 0` 으로 가로채면 사진 없이 「아직 참여한 사람이 없어요」 다. 「팔로잉」 탭에도 같은 카드가 있다. `wf-02-home-challenge-card.png` 와 비교하고 결정 11 의 날씨 카드, 마켓 줄 말고는 같다.
- [x] D11 [웹화면] 「참여하기」 를 누르면 피팅룸 「코디」 가 열리고 무대 왼쪽 위 「옷 비우기」 아래에 칩 「가을 레이어드」 가 보인다. 하단 탭으로 홈에 돌아가 무대 「챌린지」 를 눌러도 같다. 참여하지 않은 계정의 「코디」 에는 칩이 없다.
- [x] D12 [웹화면] 참여한 상태로 「코디」 에서 「이대로 입히기」 로 완성 룩을 만들고 룩북에 저장하면 알림에 「챌린지에 올리기」 가 붙는다. 누르면 그 룩이 골라진 게시물 올리기가 열리고, 「다음」 뒤 「글 쓰기」 의 공개 범위 칩 아래 「「가을 레이어드」 챌린지에 올리기」 가 켜진 채 보인다. 「올리기」 뒤 홈 카드의 참여 수가 올리기 전보다 1 오르고 첫 사진이 그 게시물이며, 「코디」 의 칩은 사라진다.
- [x] D13 [웹화면] 참여하지 않고 홈 「+」 로 연 「글 쓰기」 에는 챌린지 줄이 없다. 참여한 뒤 줄을 끄고 올린 게시물은 참여 수를 올리지 않는다. 참여한 상태에서 e2e 가 `POST /v1/posts` 에 409 `challenge_closed` 를 주면 「이번 주 챌린지가 끝났어요」 가 뜨고 줄이 사라진다.
- [x] D14 [웹화면] 카드의 작은 사진을 누르면 그 게시물 상세가 열린다. 「⋯」 → 「이 게시물 숨기기」 뒤 홈으로 돌아오면 그 사진이 카드에서 빠지고 수가 1 내린다. 「이 사용자 차단」 → 「차단하기」 뒤에도 그 사람 사진이 빠지고 수가 1 내린다. 「이 게시물 신고하기」 를 「아동 안전이 걱정돼요」 로 보내면 다른 계정 C 의 카드에서도 그 사진이 빠지고 C 의 참여 수가 1 내린다. 작성자 셋은 꼬리표 게시물을 하나씩 올린다.
- [x] D15 [웹화면] 19세 미만 생년월일로 가입한 계정 E(나만 보기)가 챌린지 줄을 켜고 올려도 A 의 카드 참여 수는 그대로이고 E 의 사진은 A 의 카드에 없다. B 의 「팔로워만」 꼬리표 게시물은 B 를 팔로우하지 않은 C 의 카드에 없고, C 가 팔로우한 뒤 보이며 C 의 수가 1 오른다.
- [x] D16 [명령] `@nuno/clock` 단위 시험 `toKstWeekStart`: 일요일 23:59 KST 와 월요일 00:00 KST 경계, UTC 일요일 15:00 경계, 연말을 넘는 주(2048-12-31 → 2048-12-28). `packages/feed` 단위 시험: `challengeJoinedText`(0, 1, 999, 1,000, 2,316), `challengeOptInLabel`, `challengeSlot`(카드 0, 3, 4, 10). API `post-input.test.ts` 가 `challengeId` 꼴 검사를 본다. `pnpm verify:fast` 통과.
- [x] D17 [명령] 새 `e2e/challenge.spec.ts` 와 이웃 e2e(`feed-posts`, `home-recent-looks`, `home-reco`, `home-look`, `tabs`, `main-flow`, `tour-replay`, `ux1`, `accessory-spot`, `coordi*`, `generate*`, `lookbook*`, `reports`, `blocks`, `profile-follow`, `release-flow`, `release-attacks`, `release-scope` 를 쓰는 시험) 로컬 통과, `pnpm test:db` 전체 통과. PR CI `verify` 는 판 0035, 0036 이 main 에 없어 「판 번호가 이어지지 않는다」 로 실패하는 것만 정상으로 본다.

## 바꿀 파일과 새 파일

- 서버(T23-1)
  - 새 판 `apps/api/db/migrations/0037_weekly_challenges.sql`.
  - 새 `apps/api/src/feed/challenge-routes.ts`, `apps/api/src/feed/feed-routes.ts`(`POST /v1/posts` 의 `challengeId`), `apps/api/src/feed/post-input.ts` 와 `post-input.test.ts`, `apps/api/src/app.ts`(꽂기).
  - `packages/clock/src/domain/kst-date.ts`(`toKstWeekStart`)와 `kst-date.test.ts`, `packages/clock/src/index.ts`, `apps/api/package.json`(`@nuno/clock`).
  - `apps/api/src/composition/ops.ts`(`challenge add`, `challenge remove`), 새 `apps/api/ops/sql/challenges.sql`, 새 `apps/api/src/composition/seed-challenges.ts`, `scripts/e2e-api.mjs`(견본 다섯 주).
  - 새 DB 시험 `apps/api/src/feed/challenge.db.test.ts`(2049년), `scripts/test-db.mjs`(출시 DB 꼴 줄), `apps/api/src/account/deletion.db.test.ts`(꼬리표 게시물 지움 확인).
  - `apps/api/AGENTS.md`(해 배정, 피드 절, 운영 명령 줄).
- 앱(T23-2)
  - `packages/feed/src/domain/`(챌린지 문구와 자리, 시험), `packages/feed/src/index.ts`.
  - 새 `apps/mobile/src/composition/challenge.ts`, `apps/mobile/src/composition/feed.ts`(`createPost` 의 `challengeId`, `challenge_closed`).
  - 새 `apps/mobile/src/ui/challenge-card.tsx`(`ChallengeCard`, `ChallengeChip`, 깃발 아이콘), `apps/mobile/src/ui/home-feed-sheet.tsx`(카드 끼우기), `apps/mobile/app/(tabs)/home.tsx`(무대 「챌린지」).
  - `apps/mobile/app/(tabs)/fitting/coordi.tsx`(칩), `apps/mobile/app/generate/[jobId].tsx`(저장 알림 단추), `apps/mobile/app/post/new.tsx`(챌린지 줄).
  - `GLOSSARY.md`, 루트 `AGENTS.md`.
- e2e(T23-3): 새 `e2e/challenge.spec.ts`. 계정 준비는 `e2e/server-looks.ts`, `e2e/social-accounts.ts`, `e2e/release-scope.ts` 도우미를 쓴다. 증거 `docs/plans/evidence/T23/`.

## subtask 순서

- T23-1 서버: 판 0037, `toKstWeekStart`, 주소, 운영 명령과 SQL, 견본, DB 시험, 출시 DB 꼴 (D1~D7, D16 일부). 판, 함수, 라우트, 시험이 한 묶음이라 300줄을 넘으면 PR 본문에 까닭을 쓴다.
- T23-2 앱: `packages/feed` 문구, composition, 카드, 무대 단추, 코디 칩, 저장 알림, 「글 쓰기」 줄, GLOSSARY (D8~D15 의 화면, D16 일부).
- T23-3 마감: `e2e/challenge.spec.ts`, 이웃 e2e, 증거와 판정 (D17).

## 화면 테스트 시나리오

모두 Expo 웹(e2e 포트 8824, API 9524)에서 390x844 로 본다. 계정 A, B, C 는 `e2e/social-accounts.ts` 로, E 는 19세 미만 생년월일 가입으로 만든다.

- D8: 출시 범위를 `first` 로 고정해 홈을 열고 무대 왼쪽 열 단추 셋과 카드 없음을 찍는다(`D8-1-first-scope.png`). `feed_posts` 꺼짐 응답으로 같은 화면(`D8-2-switch-off.png`). 2차 범위에서 `/v1/challenges/current` 를 `{ challenge: null }` 로 가로채 홈과 「글 쓰기」 를 찍는다(`D8-3-no-challenge.png`).
- D9: 2차 범위 A 로 홈을 열어 무대 전체를 찍고 `wf-01` 과 나란히 비교한다(`D9-1-stage.png`).
- D10: B, C, E 가 꼬리표 게시물을 올리고 A 가 게시물 다섯 이상인 「추천」 을 내려 카드를 찍는다(`D10-1-card.png`). 꼬리표 게시물이 없는 새 DB 상태는 응답 가로채기로 `joinedCount: 0`, `posts: []` 를 주고 찍는다(`D10-2-card-empty.png`). 「팔로잉」 탭(`D10-3-following.png`).
- D11: 카드 「참여하기」 를 누르고 코디 무대 칩을 찍는다(`D11-1-coordi-chip.png`). 홈 무대 「챌린지」 로 같은 화면을 확인한다.
- D12: 참여한 A 가 「이대로 입히기」(가짜 공급사)로 결과를 만들고 저장한 알림(`D12-1-save-toast.png`), 「챌린지에 올리기」 뒤 「글 쓰기」(`D12-2-write-checked.png`), 올린 뒤 홈 카드(`D12-3-card-after.png`)와 칩 없는 코디를 찍는다.
- D13: 홈 「+」 로 연 「글 쓰기」 의 꺼진 줄(`D13-1-write-unchecked.png`), 409 가로채기 뒤 알림(`D13-2-closed.png`).
- D14: 카드 사진 → 상세 → 숨기기, 차단, 신고를 차례로 하고 카드를 찍는다(`D14-1-hidden.png`, `D14-2-blocked.png`, `D14-3-reported-c.png`).
- D15: E 가 올린 뒤 A 의 카드(`D15-1-minor.png`), C 가 B 를 팔로우하기 전후 카드(`D15-2-followers.png`).
- 콘솔 오류와 실패한 네트워크 요청이 없는지 각 장면에서 본다.

## 위험과 되돌리는 법

- 위험 1. 판 0037 이 T19 의 `nuno_create_post` 를 지우고 다시 만든다. T19 가 머지 전에 이 함수를 또 고치면 0037 이 옛 몸체로 덮는다. 리베이스 때 0034 의 최종 몸체와 0037 몸체를 diff 로 맞춘다.
- 위험 2. 판 번호 0035, 0036 이 main 에 없으면 CI 가 「판 번호가 이어지지 않는다」 로 실패한다. 로컬 `test:db` 는 빈 자리표시 판을 커밋하지 않고 두어 돌린다.
- 위험 3. 참여 상태가 앱 실행 동안만 남아, 앱을 다시 켜면 칩, 저장 알림 단추, 「글 쓰기」 줄이 사라진다. 그때는 홈 카드나 무대 「챌린지」 로 다시 참여한다. 기획자가 저장을 원하면 기기 판 22 로 더한다.
- 위험 4. 개발 서버(RDS)에는 견본이 들어가지 않는다. RDS 의 챌린지는 `ops challenge add` 로만 넣는다.
- 위험 5. 무대 왼쪽 열이 넷이 되어 키가 작은 화면에서 「룩북」 이 무대 시트에 가릴 수 있다. 390x844 와 360x640 웹에서 겹침을 본다. 겹치면 단추 간격을 줄인다.
- 되돌리기: 앱은 `canUseFeed()` 와 이번 주 행 유무로만 그리므로 운영자가 그 주 행을 내리면(`ops challenge remove`) 바로 모든 챌린지 화면이 사라진다. 판 0037 은 칸과 표를 더하기만 하므로 되돌릴 때는 새 판으로 칸을 지우고 9인자 함수를 되살린다.

## 기획자 확인 항목

- 게시물 상세와 피드 카드에 챌린지 표시를 두지 않은 것(결정 9).
- 챌린지 글은 「이대로 입히기」 결과로 올리므로 참여에 골드나 무료 장이 드는 것.
- 참여한 사람이 없을 때 「아직 참여한 사람이 없어요」, 끝난 챌린지 「이번 주 챌린지가 끝났어요」 문구.
- 보상이 없는 것(결정 10). 보상을 더하려면 골드 원장 규칙으로 새 Task 를 연다.

## 리뷰 반영

리뷰 16건을 모두 받았다. 아래가 위 결정보다 앞선다. DoD 는 이 절에 맞게 고쳐 두었다.

- 반영 1(결정 3, D3, D15, 위험 6). 참여 수는 보는 사람마다 센다.
  - `joined_count` 는 보는 사람에게 사진으로 나올 수 있는 꼬리표 게시물(`nuno_challenge_posts` 와 같은 조건)을 올린 서로 다른 작성자 수다.
  - 두 함수는 같은 내부 함수 `nuno_challenge_open_posts(보는 사람, 챌린지)` 를 거친다. 이 함수는 어느 역할에도 주지 않는다.
  - 그래서 나만 보기 계정, 남의 「나만 보기」 게시물, 차단 사이, 내가 숨긴 게시물은 수에도 들지 않는다. 위험 6 은 없어졌다.
- 반영 2(위험 2, D17). 빈 자리표시 판 0035, 0036 은 지우고 새로 만드는 `test:db` 와 `nuno_e2e` 에서만 쓴다.
  - 계속 쓰는 `nuno_dev`(`pnpm api:dev`)에는 자리표시 판을 적용하지 않는다. 이 Task 의 화면 확인은 e2e 웹(8824, API 9524)으로만 한다.
  - 자리표시 판은 커밋하지 않고, 커밋 전에 지운다.
- 반영 3(결정 5, 위험 4). RDS 개발 서버에는 견본을 넣지 않는다. `--remote` 는 스위치도 켜지 않는 갈래다.
  - 위험 4 는 「RDS 개발 서버의 챌린지는 `ops challenge add` 로만 넣는다」 로 바꾼다.
- 반영 4(결정 8, D11). 코디 무대 칩은 왼쪽 위 세로 열(트윈 얼굴 단추, 「옷 비우기」) 맨 아래에 둔다. 와이어프레임 `co.chal` 자리다.
- 반영 5(결정 7). 참여 상태는 참여할 때의 세션 토큰과 함께 기억한다.
  - `joinedChallenge()` 는 지금 세션 토큰이 다르거나 `canUseFeed()` 가 거짓이면 null 이다. 로그아웃, 계정 바꾸기, 401 로 지운 세션에서 앞 계정의 참여가 이어지지 않는다.
  - `account.ts` 는 `challenge.ts` 를 부르지 않는다(두 모듈이 서로 부르는 고리를 만들지 않는다). 토큰 비교가 `forgetSession()` 을 대신한다.
  - 설정 「앱 초기화」(`app-reset.ts`)는 `leaveChallenge()` 를 함께 부른다.
- 반영 6(결정 8, D13, 위험 3). 「글 쓰기」 챌린지 줄은 와이어프레임대로 참여한 상태로 열 때만 보이고 켜진 채 시작한다.
  - 참여한 챌린지 ID 와 이번 주 챌린지 ID 가 같을 때만 참여한 상태로 본다.
  - 앱을 다시 켜 참여가 풀리면 홈 카드나 무대 「챌린지」 로 다시 참여한다(위험 3).
- 반영 7(결정 1, 결정 3, 결정 6, D5). 챌린지 내리기는 지우지 않고 표시한다.
  - `challenges` 에 `removed_at`, `removed_by` 칸을 둔다. 한 주 한 줄은 `removed_at IS NULL` 인 줄에만 거는 고유 색인이다.
  - `nuno_ops_remove_challenge` 는 두 칸을 채우고, `nuno_ops_restore_challenge` 가 되돌린다. 꼬리표 게시물의 `challenge_id` 는 그대로 남는다.
  - 운영 명령은 `challenge add`, `challenge remove <ID>`, `challenge restore <ID>` 셋이다. 누가 언제 내렸는지는 그 행에 남는다.
- 반영 8(D10, D12, D14, D15). e2e 의 수는 앞선 시험에 기대지 않게 쓴다.
  - 실제 서버로 보는 수는 「올리기 전보다 1 오른다, 1 내린다, 그대로다」 로 판정한다.
  - 「아직 참여한 사람이 없어요」 와 사진 셋의 꼴은 응답을 가로채 본다.
  - D14 는 꼬리표 게시물을 하나씩 올린 작성자 셋(숨기기, 차단, 신고 대상)과 보는 사람 둘(A, C)을 쓴다. 작성자마다 꼬리표 게시물이 하나라 숨기면 그 보는 사람의 수가 1 내린다.
- 반영 9(결정 3). `nuno_challenge_open_posts` 는 `nuno_feed_on()` 을 조건에 함께 건다.
- 반영 10(결정 3). 챌린지 행을 지우는 길이 없어져(반영 7) 올리기와 지우기가 겹치는 외래 키 오류가 생기지 않는다.
- 반영 11(결정 13). 앱 `createPost` 는 409 이면서 오류 코드가 `challenge_closed` 일 때만 그 결과를 낸다. 서버 `REJECTIONS` 에 409 를 더한다.
- 반영 12(결정 8). 결과 화면 저장 알림의 「챌린지에 올리기」 는 화면에 남는 저장(「룩북에 저장」)에서만 단다. 「공유하기」, 「나가기」 확인 저장(`thenLeave`)은 지금 알림 그대로다.
- 반영 13(D11, D12). e2e 는 참여한 뒤 `page.goto` 를 쓰지 않고 탭과 단추를 눌러 옮겨 간다.
- 반영 14(D7). 「이번 주부터 다섯 주가 모두 있고 같은 주는 한 줄이다」 로 판정한다.
- 반영 15(기획자 확인). 챌린지 글은 「이대로 입히기」 결과로 올리므로 참여에 골드나 무료 장이 든다.
- 반영 16(결정 1). `GRANT SELECT ON challenges TO nuno_ops` 는 뺀다. 운영 SQL 은 관리 계정으로 돌린다.

## 구현 중 바뀐 것

- API 는 실행 중에 `@nuno/clock` 을 import 하지 못한다(Node 가 TypeScript 를 그대로 돌린다). 그래서 주 계산을 `apps/api/src/feed/challenge-week.ts` 에 옮겨 두고 `challenge-week.test.ts` 가 `toKstWeekStart` 와 같은 값인지 본다. `@nuno/clock` 의존은 이 시험 때문에 더했다.
- 견본 스크립트 `seed-challenges.ts` 도 같은 `challenge-week.ts` 로 다섯 주를 만든다. `ON CONFLICT (week_start) WHERE removed_at IS NULL DO NOTHING` 이다.
- 무대 「챌린지」 와 카드는 홈이 이번 주 챌린지를 한 번 읽어 함께 쓴다. 홈이 보일 때, 계정이 바뀔 때, 게시물을 올리고 돌아왔을 때 다시 읽는다.
- 결과 화면 `save` 는 부른 자리(`button`, `share`, `leave`)를 받는다. 「챌린지에 올리기」 는 `button` 에서만 단다(반영 12).
- 계정 E 는 19세 미만 생년월일 가입 대신 같은 서버 상태인 「나만 보기」 계정을 API 로 만들었다. 19세 미만 가입이 「나만 보기」 를 기본값으로 올리는 길은 T18 e2e 가 맡는다.
- 계획의 `deletion.db.test.ts` 고치기 대신 계정 삭제 확정 확인을 `challenge.db.test.ts` 에 두었다(같은 `nuno_deletion_confirm` 을 부른다).
- 시험 포트: 지시의 DB 포트 값(546241 등)은 65535 를 넘어 Docker 가 받지 않는다. 비어 있던 54651, 54652, 54653, S3 39125 를 썼다. 웹 8824, API 9524 는 지시대로다.

## DoD 판정

판정일 2026-12-05. 근거 파일은 `docs/plans/evidence/T23/` 에 있다. 화면은 e2e(웹 8824, API 9524, 390x844)가 찍은 그림을 열어 와이어프레임 그림 `wf/wf-01`, `wf/wf-02` 와 견주었다.

| DoD | 판정 | 근거 |
| --- | --- | --- |
| D1 | 통과 | `challenge.db.test.ts` 「D1」. 2049-02-28 15:00Z 에 3월 1일 주, 14:59Z 에 앞 주, 빈 주는 null |
| D2 | 통과 | 「D2」 둘. 이번 주 201 과 꼬리표, 지난주, 다음 주, 내린 챌린지, 없는 ID 409, 「autumn」 400, 같은 요청 200 |
| D3 | 통과 | 「D3, D4」. 보는 사람마다 1, 팔로우 뒤 2, 남 4, 「나만 보기」 작성자 자신 5 |
| D4 | 통과 | 「D3, D4」, 「D4」. 최근 순 3장, 서명 주소 |
| D5 | 통과 | 운영 함수 셋 시험. 만든 사람과 내린 사람 `postgres`, 같은 주, 화요일, 21자 오류, 되살리기, 삭제 확정 뒤 0건 |
| D6 | 통과 | `test-db.txt` 출시 DB 꼴 줄: 함수는 부르고 표, 운영 함수, 내부 함수는 권한 오류, 9인자 올리기 없음 |
| D7 | 통과 | `D7-ops.txt`, `test-db.txt`(판만 적용한 DB 챌린지 0건), DB 시험 「D7」 503 |
| D8 | 통과 | `D8-1-first-scope.png`, `D8-2-switch-off.png`, `D8-3-no-challenge.png`. 무대 왼쪽 셋, 카드와 줄 없음 |
| D9 | 통과 | `D9-1-stage.png`. 「트윈 바꾸기」, 「오늘 추천」, 「챌린지」, 「룩북」 차례. `wf-01` 과 견주어 「마켓」(결정 11)만 없다 |
| D10 | 통과 | `D10-1-card.png`, `D10-2-card-empty.png`, `D10-3-following.png`. 넷째와 다섯째 카드 사이 두 칸 폭, 새 참여 뒤 수 +1, 첫 사진 |
| D11 | 통과 | `D11-1-coordi-chip.png`. 「옷 비우기」 아래 같은 왼쪽 선, 무대 「챌린지」 로도 같다, 참여 전 칩 없음 |
| D12 | 통과 | `D12-1-save-toast.png`, `D12-2-write-checked.png`, `D12-3-card-after.png`. 수 +1, 첫 사진이 내 게시물, 칩 사라짐 |
| D13 | 통과 | `D13-1-write-no-row.png`, `D13-2-closed.png`. 끄고 올리면 수 그대로 |
| D14 | 통과 | `D14-1-hidden.png`, `D14-2-blocked.png`, `D14-3-reported-c.png`. 단계마다 사진 빠지고 수 -1, C 의 수 -1 |
| D15 | 통과 | `D15-1-minor.png`, `D15-2-followers.png`. E 는 수와 사진에 없고, 팔로우 뒤 사진과 수 +1 |
| D16 | 통과 | `verify-fast.txt`. `kst-date.test.ts`, `challenge.test.ts`, `post-input.test.ts`, `challenge-week.test.ts` |
| D17 | 통과 | 새 `challenge.spec.ts` 8건과 이웃 e2e 29파일을 한 번에 돌려 117건 통과. `test:db` 통과. PR CI 의 판 번호 실패는 정상으로 본다 |

와이어프레임과 다른 점
- 깃발 아이콘은 그림 라이브러리 없이 View 로 그려 와이어프레임의 물결 깃발이 아니라 곧은 네모 깃발이다.
- 카드의 작은 사진은 견본 사진 대신 실제 꼬리표 게시물 사진이고, 누르면 게시물 상세가 열린다(결정 8).

검사 결과
- `pnpm verify:fast` 통과(시험 파일 86, 시험 544).
- `pnpm test:db` 통과(두 회차 모두 파일 42, 시험 396, 출시 DB 꼴 확인). 자리표시 판 0035, 0036 을 커밋하지 않고 두어 돌렸다.
- e2e: `challenge`, `feed-posts`, `home-recent-looks`, `home-reco`, `home-look`, `tabs`, `main-flow`, `tour-replay`, `ux1`, `accessory-spot`, `coordi`, `coordi-ux6`, `coordi-v27`, `generate`, `generate-upload`, `gen-result-stage`, `lookbook`, `lookbook-grid`, `lookbook-rename`, `lookbook-visibility`, `lookbook-worn`, `reports`, `blocks`, `profile-follow`, `release-flow`, `release-attacks`, `app-reset`, `account-switch`, `garment-look-count`, `worn-garment-detail` 30파일 117건 통과(10.3분). 덮어쓴 다른 Task 증거 그림은 되돌렸다.
- 마지막에 `challenge.spec.ts` 만 다시 돌렸을 때 D12 가 한 번 `apiResponse.json: Response has been disposed`(`e2e/release-scope.ts` 18줄, 페이지가 넘어가는 사이 가로챈 응답이 버려짐)로 실패했다. 고치지 않고 다시 돌려 8건 모두 통과했다. 도우미의 경합이라 이번 변경과 무관하게 남아 있다.
- 확인하지 못한 것: 360x640 화면의 무대 겹침(위험 5), 아이폰 실기기, PR CI(판 0035, 0036 이 main 에 없어 실패가 정상).
