# plan_W4C: 게시물, 댓글, 탐색 손보기와 차단한 사이의 기존 댓글 숨기기

> 작성 2026-12-06, 상태: 구현 완료, 리뷰 반영
> 머지: e8f2fa9 (PR #161)

## 목표

와이어프레임 v34 와 앱의 남은 차이 가운데 게시물, 댓글, 탐색 다섯 항목을 와이어프레임대로 맞춘다.

- 남의 게시물, 남의 대표 룩, 프로필 룩북의 입은 옷 시트에서 기본 제공 옷 줄을 누르면 기본 제공 옷 상세가 열린다.
- 댓글 시트 입력 칸 왼쪽에 내 이름 첫 글자 원이 보인다.
- 게시물 작성자가 좋아요를 누른 남의 댓글에는 이름 옆에 작성자 원, 작성자 이름, 작은 하트가 보인다.
- 내 룩북 크게 보기에서 그 완성 룩으로 올린 내 게시물이 있으면 「게시물 보기」 단추가 보이고, 누르면 게시물 상세가 열린다.
- 탐색 「추천」 의 게시물은 좋아요 수 많은 순으로 놓인다.

최종 리뷰 지적 둘도 고친다.

- A 가 B 를 차단하면 B 가 A 의 게시물에 남긴 댓글과 A 가 B 의 게시물에 남긴 댓글이 제3자를 포함한 모두에게 보이지 않는다.
- 피드 카드와 탐색 트윈 룩 카드에서 아무도 쓰지 않는 `footerAccessory` 와 「뒤 Task」 주석을 지운다.

모든 화면 변화는 2차 출시 범위(`release_scope_2`)와 피드 스위치(`feedOn`) 뒤에 있다. 1차 출시 화면은 바꾸지 않는다.

## 지시 원문

워크플로 작업 지시(2026-12-06)의 W4C 줄 원문이다.

> 묶음 W4C: 게시물, 댓글, 탐색 손보기. 남은 차이 조사 1장 「묶음 C」 다섯 항목 전부(서버 조회 함수 판 0039). 이에 더해 최종 리뷰 지적 둘을 고친다.
> 1) 차단한 사람의 기존 댓글: A 가 B 를 차단하면 B 가 A 의 게시물에 남긴 댓글과 A 가 B 의 게시물에 남긴 댓글이 모두에게 보이지 않게 한다. 좋아요를 지우는 차단 트리거 nuno_blocks_drop_likes(0036)와 같은 꼴로 0039 에서 처리하고(댓글 숨김 칸을 쓰거나 판정 함수에 글쓴이 기준 차단을 더하기, 둘 중 단순한 쪽), 차단을 풀어도 되살아나는지 계획에 정해 적는다. test:db 로 제3자 C 의 시야까지 확인한다.
> 2) apps/mobile/src/ui/feed-card.tsx 와 explore-look-card.tsx 의 아무도 쓰지 않는 footerAccessory prop 과 「뒤 Task」 주석을 지운다(묶음 E 가 피드 카드에 저장 단추를 붙일 수 있으니 feed-card 는 이 정리만 하고 다른 줄은 건드리지 않는다).

같은 지시가 정한 것: 서버 판 0039, DB 시험 해 2051(`apps/api/AGENTS.md` 배정 줄에 더한다), Docker 프로젝트 `nuno-w4c` 와 포트 여섯, 증거 폴더 `docs/plans/evidence/W4C/`, 와이어프레임 v34 낱말 그대로.

기획자 결정(12/6) 가운데 이 묶음에 걸리는 것: 「AI 생성」 큰 딱지는 쓰지 않고 큰 사진 아래 회색 「AI로 만든 이미지」(`AI_IMAGE_NOTE`) 한 줄만 둔다. 게시물 저장과 좋아요 알림은 다른 묶음(E, B)이 맡는다.

## 기준 문서

- 남은 차이 조사 v2 1장 「묶음 C」 항목 1~5. 출처 줄은 소셜 A3, A7, A8, A11 이다.
- 와이어프레임 v34(`NUNO 모바일 와이어프레임 v34.html`, 글자만 남긴 사본 `wf-v34/v34_text.html`).
  - 댓글 시트(`data-screen-label="댓글 시트"`, 논리 `o.k==='cm'`).
  - 룩 크게 보기 단추 줄(`lk22`, `lb23`, `lb25`, `goPost`).
  - 남의 입은 옷 시트(`pw25.rows`)와 내 룩북 입은 옷 시트(`lw23.rows`).
  - 탐색 「추천」(`P.ex25`, `P.recCard25`).
- PRD v12 화면 설계 10 「탐색 추천 탭」: 인기 게시물 두 장마다 트윈 룩 한 장. 인기의 기준은 PRD 에 없다.
- 앞선 계획: plan_T19(댓글, 게시물 상세), plan_T20 결정 5(「추천」 의 인기 기준, 좋아요는 T21 이 더한다고 넘김), plan_T21(좋아요, `nuno_blocks_drop_likes`), plan_T18 결정 8(얼굴 원은 이름 첫 글자).

## 착수 실측

worktree `NUNO-w4c`, 브랜치 `app/w4c-post-explore`, 바탕 origin/main 2295179 에서 파일을 직접 열어 본 것이다.

### 서버

- 판은 main 에 0037(`0037_weekly_challenges.sql`)까지 있다. 0038 은 묶음 B, 0040 은 묶음 E 몫이다. 이 묶음은 0039 를 쓴다.
- 댓글 줄이 보이는지는 판 34 `nuno_comment_row_visible(댓글 작성자, hidden_at, 보는 사람)` 하나다.
  - 조건은 `hidden_at IS NULL` 과 `nuno_social_row_visible(댓글 작성자, 보는 사람)` 이다.
  - 게시물 작성자를 받지 않는다. 그래서 B 가 A 의 게시물에 단 댓글은 A 에게만 빠지고 제3자 C 에게는 보인다. 리뷰 지적 1 의 원인이다.
- 이 판정을 부르는 곳: `nuno_post_comment_count`, `nuno_post_comments`(판 34), `nuno_post_commenters`(판 35), `nuno_like_comment`, `nuno_comment_like_states`(판 36). 모두 `hidden_at` 을 본다.
- `post_comments.hidden_reason` 은 `CHECK (hidden_reason IN ('report', 'owner'))` 다. 이름 없는 열 CHECK 라 Postgres 기본 이름 `post_comments_hidden_reason_check` 가 붙었을 것이다. 구현 첫 단계에서 `\d post_comments` 로 확인한다.
- `hidden_reason` 을 읽는 곳은 운영 SQL `ops/sql/unhandled-reports.sql` 의 `comment_hidden_reason` 표시 하나다. 숨긴 댓글을 되살리는 함수는 없다.
- 판 36 `nuno_blocks_drop_likes` 는 `blocks` AFTER INSERT 트리거다. 쌍 잠금(`nuno_follow_pair_lock`)을 쥔 뒤 두 사람이 서로의 게시물과 댓글에 누른 좋아요를 지운다. 차단을 풀어도 되살리지 않는다.
- 차단 줄을 만드는 길은 둘이다: 공유 링크 `nuno_block`(판 17), 프로필 `POST /v1/users/:id/block`(판 32). 풀기는 `POST /v1/blocks/:userId/remove` 다.
- `nuno_add_comment` 는 자기 `users` 행만 잠그고 쌍 잠금을 쥐지 않는다. 차단과 댓글 달기가 동시에 오면 차단 트리거가 막 커밋된 댓글을 못 볼 수 있다.
- `nuno_post_comments` 는 `is_post_author` 까지 내고, 작성자가 그 댓글에 좋아요를 눌렀는지는 내지 않는다. 좋아요 줄은 판 36 `comment_likes(user_id, comment_id)` 다.
- 「추천」 게시물은 판 35 `nuno_explore_posts(보는 사람, 지금, 건너뛸 수, 수)` 다.
  - 최근 30일 게시물을 `nuno_post_commenters`(작성자를 뺀 댓글 단 서로 다른 사람 수) 순으로 놓고, 같으면 최근 순이다.
  - 30일보다 오래된 게시물은 그 뒤에 최근 순이다.
  - 카드의 좋아요 수는 `nuno_post_like_states` 가 활성 계정 줄만 센다.
- `posts` 는 `result_id NOT NULL`, `look_id`(룩 줄이 지워지면 `SET NULL`)를 가진다. 내 게시물을 결과나 룩으로 찾는 함수와 주소는 없다.
- DB 시험 해: 2049 까지 배정됐다. 2050 은 다른 묶음이 쓸 수 있어 지시대로 2051 을 쓴다.
- 이번 결정으로 깨질 기존 시험: `explore/explore.db.test.ts` D2 의 인기 순 단언(댓글 단 사람 수 기준), `e2e/explore.spec.ts` 의 「셋이 댓글을 달아 「추천」 앞쪽에 둔다」 준비. 둘 다 좋아요 기준으로 고친다.

### 앱

- 남은 차이 조사는 항목 4 의 파일을 `app/look/[id].tsx` 로 적었다. 이 화면은 옷장 판 「모든 룩」(온보딩 첫 코디)이고 서버 룩이 없다.
  와이어프레임 `lk22` 의 「다른 룩북에 추가」, 「공유하기」, 「대표 룩」 단추 줄에 맞는 앱 화면은 `app/lookbook/[id].tsx`(룩북 크게 보기)다. 이 묶음은 그 화면을 고친다.
- `app/lookbook/[id].tsx` 단추 줄은 「홈 룩으로 설정」, 「룩북에 추가」, 공유 링크 단추, 「대표 룩에 추가」, 「이 룩 공개 중 / 비공개」 순이다. 서버 룩(`server`)일 때만 뒤 넷이 보이고 `server.look.resultId` 를 안다.
- 입은 옷 시트는 `src/ui/worn-items-sheet.tsx` 의 `WornItemsSheet` 하나다. `onOpen` 을 주면 옷 줄 몸통이 「<이름> 상세 보기」 단추가 된다. 줄 끝 「›」 표시는 없다.
  - 내 룩북(`app/lookbook/[id].tsx`, 1차 출시 화면)과 옷장 판 「모든 룩」 은 이미 `onOpen` 을 넘긴다.
  - 남의 룩 시트 `src/ui/public-worn-sheet.tsx` 의 `usePublicWornSheet` 는 넘기지 않는다. 이 훅을 게시물 상세, 남의 대표 룩(`user/[userId]/featured.tsx`), 프로필 룩북(`user/[userId]/index.tsx`) 셋이 쓴다. 이 훅 한 곳만 고치면 셋이 함께 바뀐다.
  - 기본 제공 옷 상세는 `garment/sample/[key]` 이다. 남의 룩 줄은 `sampleKey` 가 있는 견본 옷만 연다. 직접 등록한 옷 줄은 이미 `unavailable` 이라 열리지 않는다.
- 댓글 시트 `src/ui/comment-sheet.tsx`: 입력 줄은 입력 칸과 「보내기」 뿐이다. 줄 이름 옆에는 「작성자」 표시만 있다. 게시물 작성자 이름을 받지 않는다. 부르는 곳은 `app/post/[postId].tsx` 하나다.
- 내 이름은 기기 프로필 `loadProfile().displayName` 이다. 댓글을 쓰려면 가입해 있어야 하므로 비어 있지 않다.
- 이름 첫 글자 원은 `src/ui/initial-avatar.tsx` 의 `InitialAvatar`, 하트는 `src/ui/line-icon.tsx` 의 `HeartIcon` 과 `garment-card` 의 `CHERRY` 다.
- 피드 열림은 `composition/account.ts` 의 `canUseFeed`(로그인, 2차 출시 범위, 피드 스위치)이고, `composition/feed.ts` 의 `feedToken` 이 이것을 거친다.
- `src/ui/feed-card.tsx` 는 `footerAccessory?: ReactNode` prop 과 「북마크 자리는 뒤 Task 가 footerAccessory 로 꽂는다」 주석을 가진다. 넘기는 곳이 없다. `src/ui/explore-look-card.tsx` 는 prop 없이 주석에만 「하트 자리는 뒤 Task 가 footerAccessory 로 꽂는다」 가 있다.

## 와이어프레임 v34 화면 구성과 문구

와이어프레임 사진 증거는 구현 때 빌드 원본 `interact.mjs` 로 2차 출시 범위 화면을 찍어 `docs/plans/evidence/W4C/wf/` 에 둔다. 아래는 마크업과 논리에서 옮긴 것이다.

### 댓글 시트

- 제목 「댓글 N」, 시트 높이 70%. 댓글이 없으면 「첫 댓글을 남겨 보세요」.
- 줄: 왼쪽 얼굴 원, 이름 줄, 본문, 아래 하트와 수, 「답글」, 「신고」.
- 이름 줄: 이름, 작성자면 작성자 표시, 고정이면 「고정」.
- 작성자 좋아요 표시(`m.al`): 작성자가 좋아요를 누른 남의 댓글이면 이름 줄 끝에 붙는다. 작성자 자신의 댓글에는 붙지 않는다(`al: !!c.al && !isAu`).
  - 구성: 지름 14px 작성자 얼굴 원, 12px 회색 작성자 이름, 10px 체리색 채운 하트. 사이 간격 3px.
- 입력 줄: 지름 28px 내 얼굴 원(`myF`), 입력 칸 「댓글 달기」(높이 44px), 「보내기」 단추.

### 룩 크게 보기 단추 줄(`lk22`)

- 단추 줄: 「다른 룩북에 추가」, 「공유하기」, 「대표 룩으로 고정」, 공개 범위 단추, 「게시물 보기」.
- 「게시물 보기」 는 그 룩으로 올린 내 게시물이 있을 때만 보인다(`sc-if lk22.mine`, `goPost: () => { if (my) this.openPost(my.id); }`). 누르면 그 게시물 상세가 열린다.
- 모양: 높이 40px, 둥근 알약, 카드 배경, 13px 굵은 글자.

### 입은 옷 시트의 상세 열기

- 남의 룩 시트(`pw25.rows`): 줄 끝에 지름 36px 둥근 단추와 「›」 꺾쇠, 보조 이름 「상품 보기」. 누르면 그 옷 상세가 열린다.
- 내 룩북 시트(`lw23.rows`): 줄 몸통 전체가 「<이름> 상세 보기」 단추이고 끝에 18px 꺾쇠가 있다.

### 탐색 「추천」

- 게시물은 좋아요 수 많은 순(`sort((a, b) => likes(b) - likes(a))`), 트윈 룩도 좋아요 순이다. 게시물 둘마다 트윈 룩 하나를 섞는다.
- 카드 구성과 문구는 바꾸지 않는다(제목, 작성자 원과 이름, 하트와 수, 「트윈 룩」 배지).

## 결정

### 차단한 사이의 기존 댓글

1. 숨김 칸을 쓴다. 판 0039 에 `blocks` AFTER INSERT 트리거 `nuno_blocks_hide_comments` 를 더한다.
   - 트리거는 `nuno_blocks_drop_likes` 와 같이 먼저 쌍 잠금을 쥔다.
   - 그다음 두 사람 사이의 댓글을 `hidden_at = 차단 시각`, `hidden_reason = 'block'` 으로 바꾼다. 대상은 차단한 사람이 차단당한 사람의 게시물에 단 댓글, 차단당한 사람이 차단한 사람의 게시물에 단 댓글이다. 이미 숨긴 댓글은 그대로 둔다.
   - `post_comments_hidden_reason_check` 를 지우고 `('report', 'owner', 'block')` 로 다시 건다.
   - 판 0039 를 적용할 때 이미 있던 차단 쌍의 댓글도 트리거와 같은 조건의 `UPDATE` 로 한 번 숨긴다. 숨김 시각은 그 차단 줄의 `created_at` 이다. 트리거는 판 뒤에 생기는 차단 줄에만 걸려, 개발 서버처럼 2차 자료가 있는 DB 에서 판 전 차단 쌍의 댓글이 남기 때문이다.
   - 까닭: 댓글을 읽는 함수 다섯이 모두 `hidden_at` 을 이미 본다. 숨김 칸을 쓰면 목록, 수, 「인기」, 댓글 좋아요가 한 번에 따라온다.
2. 버린 안: 판정 함수에 게시물 작성자 기준 차단을 더하기. `nuno_comment_row_visible` 이 게시물 작성자를 받지 않아 인자를 바꿔야 한다. 그러면 부르는 함수 다섯을 모두 다시 만들어야 하고, 다른 묶음이 같은 함수를 고치면 판끼리 덮어쓸 위험이 크다.
3. 차단을 풀어도 숨긴 댓글은 되살아나지 않는다.
   - 까닭: 판 32 의 팔로우와 판 36 의 좋아요가 차단을 풀어도 되살아나지 않는다. 같은 규칙으로 맞춘다.
   - `hidden_reason` 칸이 하나라 풀 때 되살리면 다른 사유와 섞일 수 있다.
   - 차단을 푼 뒤 새로 단 댓글은 평소대로 보인다.
4. 동시에 오는 댓글 막기: `post_comments` BEFORE INSERT 트리거 `nuno_comments_block_guard` 를 더한다.
   - 새 댓글의 작성자와 게시물 작성자가 다르면 쌍 잠금을 쥐고, 둘 사이에 차단 줄이 있으면 새 줄을 처음부터 `hidden_reason = 'block'` 으로 넣는다.
   - 까닭: `nuno_add_comment` 는 쌍 잠금 없이 열림을 본다. 차단 트리거와 같은 잠금을 쥐어야 막 커밋된 쪽을 서로 본다.
   - `nuno_add_comment` 를 다시 만들지 않는다. 묶음 B 가 판 0038 에서 댓글 알림을 쓰려고 이 함수를 다시 만들 수 있어서다.
   - 숨긴 채 들어간 댓글도 `nuno_add_comment` 는 성공(`comment_id`)으로 돌려준다. 차단된 사이에는 게시물이 이미 열리지 않아 보통은 `not_found` 로 먼저 막힌다.
5. 숨긴 댓글 줄과 그 신고 줄은 지우지 않는다. 운영 SQL 에는 `comment_hidden_reason = 'block'` 으로 보인다.
6. 차단한 사이의 댓글 알림은 묶음 B 의 몫이다. 이 판은 댓글 알림 표를 건드리지 않는다. 위험 2 에 적는다.

### 댓글 시트

7. 입력 줄 왼쪽에 `InitialAvatar`(지름 28)로 내 이름 첫 글자 원을 둔다. 이름은 `loadProfile().displayName` 이다. 와이어프레임은 내 트윈 얼굴이지만 앱은 plan_T18 결정 8 대로 이름 첫 글자 원이다.
   - 입력 칸이 없는 경우(「전체 공개」 가 아닌 계정의 남의 게시물 안내)에는 원도 없다.
8. 서버 `nuno_post_comments` 에 `author_liked boolean` 을 더한다.
   - 값은 게시물 작성자의 `comment_likes` 줄이 있고, 댓글 작성자가 게시물 작성자가 아닐 때만 참이다.
   - 반환 꼴이 바뀌므로 `DROP FUNCTION` 뒤 다시 만들고 권한을 다시 준다.
   - API 댓글 줄에 `authorLiked` 를 더하고 앱 `PostComment` 에도 더한다.
9. 작성자 좋아요 표시는 이름 줄 끝, 「작성자」 표시 자리 뒤에 둔다. 지름 14 `InitialAvatar`, 12px `COLOR.sub` 작성자 이름, 10px `CHERRY` 채운 `HeartIcon` 이다.
   - 댓글 시트에 `postAuthorName` prop 을 더해 게시물 상세가 넘긴다.
   - 화면 읽기 보조 이름은 「<작성자>님이 좋아한 댓글」 이다. 와이어프레임에 글자가 없어 wording 기준으로 정했다.
   - 작성자가 좋아요를 끄면 다음에 목록을 다시 읽을 때 사라진다. 작성자 본인이 시트에서 하트를 누른 즉시 표시를 바꾸지는 않는다(작성자 화면에서도 다시 읽을 때 바뀐다).

### 룩북 크게 보기 「게시물 보기」

10. 찾는 기준은 결과 ID 다. 「그 완성 룩 사진으로 올린 내 게시물 가운데 가장 최근 것」 이다.
    - 까닭: 같은 결과가 「룩북에 추가」 로 여러 룩북 줄에 들어간다. 룩 줄이 지워지면 `posts.look_id` 는 비지만 게시물은 결과를 가리킨 채 남는다.
    - 버린 안: 남은 차이 조사의 「룩 ID 로 찾기」. 다른 룩북에 넣은 같은 사진에서는 단추가 안 보인다.
11. 판 0039 에 `nuno_my_result_post(p_user_id, p_result_id)` 를 더한다. 내 게시물 가운데 그 결과이고 `nuno_post_visible(게시물, 나)` 가 참인 것 중 가장 최근 ID 를 돌려준다. 없으면 NULL 이다. 신고로 숨긴 게시물과 피드 스위치가 꺼진 때는 NULL 이다.
12. 주소는 `GET /v1/me/posts/by-result/:resultId` 다. 답은 200 `{ postId: string | null }` 이다. 피드 스위치가 꺼지면 다른 피드 주소처럼 503 이다. 결과 ID 꼴이 틀리면 다른 피드 주소처럼 404 `not_found` 다.
13. 앱 `composition/feed.ts` 에 `findMyPostForResult(resultId)` 를 더한다. `feedToken` 을 거치므로 1차 출시 범위, 로그인 전, 스위치 꺼짐에는 부르지 않고 null 이다.
14. `app/lookbook/[id].tsx` 는 지금 보는 서버 룩의 결과 ID 가 바뀔 때와 화면에 돌아올 때 다시 묻는다. 답이 있으면 단추 줄 맨 끝(「이 룩 공개 중」 뒤)에 「게시물 보기」 를 둔다. 누르면 `/post/<postId>` 를 연다. 모양은 기존 `styles.action` 이다.
    - 앞 룩의 답이 늦게 와도 지금 룩에 붙지 않게 결과 ID 로 맞춰 본다.

### 입은 옷 시트

15. `usePublicWornSheet` 가 `WornItemsSheet` 에 `onOpen` 을 넘긴다. 받은 줄 키로 그 줄의 `sampleKey` 를 찾아 `/garment/sample/<키>` 를 연다. 견본 옷이 아니면 아무것도 하지 않는다.
    - 시트는 닫지 않는다. 내 룩북 시트(`openWornGarment`)와 같은 동작이다. 뒤로 가면 시트가 남은 화면으로 돌아온다.
16. 「›」 표시: `WornItemsSheet` 에 `showOpenMark` prop 을 더한다. 참이면 열 수 있는 줄 몸통 끝에 「›」 를 둔다. `usePublicWornSheet` 만 참을 넘긴다.
    - 까닭: 내 룩북 시트는 1차 출시 화면이라 바꾸지 않는다.
    - 와이어프레임의 남의 시트는 줄 끝 따로 단추(「상품 보기」)지만, 앱은 내 룩북과 같은 줄 몸통 단추(「<이름> 상세 보기」)를 쓴다. 체크 칸과 단추가 붙어 잘못 누르는 일을 줄인다.

### 탐색 「추천」

17. `nuno_explore_posts` 를 같은 반환 꼴로 다시 만든다(`CREATE OR REPLACE`). 순서는 다음과 같다.
    - 최근 30일 게시물이 앞, 그 안에서 좋아요 수 많은 순, 같으면 최근 순, 같으면 ID 순이다.
    - 30일보다 오래된 게시물은 그 뒤에 최근 순이다.
18. 좋아요 수는 새 `nuno_post_like_count(게시물)` 가 센다. 카드 수(`nuno_post_like_states`)와 같은 조건(활성 계정 줄)이라 화면 수와 순서가 맞는다.
19. 버린 안: 와이어프레임처럼 기간 없이 전체 좋아요 순. 오래된 인기 게시물이 첫 쪽을 늘 차지해 새 게시물이 안 보인다. plan_T20 결정 5 의 30일 틀은 둔다.
20. `nuno_post_commenters` 는 다른 곳에서 부르지 않게 되지만 지우지 않는다. 지우는 판은 되돌리기 어렵고 이득이 없다.
21. GLOSSARY 「탐색 「추천」」 줄의 인기 설명을 좋아요 기준으로 고친다.

### 카드 정리

22. `feed-card.tsx` 에서 `footerAccessory` prop, 그 타입 줄, 그리는 줄, `ReactNode` import, 주석의 「북마크 자리는 뒤 Task 가…」 한 줄만 지운다. 다른 줄은 건드리지 않는다.
23. `explore-look-card.tsx` 에서 주석의 「하트 자리는 뒤 Task 가 footerAccessory 로 꽂는다」 문장만 지운다.

### 이름과 문서

24. GLOSSARY 에 먼저 더한다.
    - 「게시물 보기」(`findMyPostForResult`): 룩북 크게 보기 단추 줄 끝. 그 완성 룩으로 올린 내 게시물이 있을 때만 보인다.
    - 작성자 좋아요 표시(`authorLiked`): 댓글 이름 줄 끝의 작성자 원, 이름, 작은 하트.
    - 댓글 시트 줄에 「입력 칸 왼쪽 내 이름 첫 글자 원」 을 더한다.
25. `apps/api/AGENTS.md` 「피드와 게시물」 절에 두 줄을 더한다: 판 39 의 차단 숨김 트리거와 되살리지 않음, `nuno_my_result_post`. 「탐색」 절의 인기 설명을 고친다. 해 배정 줄에 「W4C 게시물과 댓글 손보기(`feed/post-touchups.db.test.ts`)는 2051년이다」 를 더한다.

## DoD

- [ ] D1 [DB] 판 0039 뒤, A 의 게시물에 B 와 C 가, B 의 게시물에 A 와 C 가, D 의 게시물에 A 와 B 가 댓글을 단다. A 가 B 를 차단하면 C 가 받는 A 게시물 댓글 목록에 B 줄이 없고, B 게시물 목록에 A 줄이 없다. 두 게시물의 상세 `commentCount` 는 각각 1 이다. D 의 게시물에서 C 는 A 와 B 의 댓글을 모두 본다.
- [ ] D2 [DB] D1 뒤 차단을 풀어도 C 가 받는 두 목록과 수는 그대로이고, 숨긴 두 줄의 `hidden_reason` 은 `block` 이다. 풀고 난 뒤 B 가 A 의 게시물에 새로 단 댓글은 C 에게 보인다. 공유 링크 `nuno_block` 으로 만든 차단도 같은 줄을 숨긴다.
- [ ] D3 [DB] 차단 줄이 있는 두 사람 사이에서 관리 계정이 `post_comments` 에 직접 줄을 넣으면 그 줄은 `hidden_reason = 'block'` 으로 들어간다. 차단이 없는 사이의 줄은 `hidden_at` 이 비어 있다.
- [ ] D4 [DB] 작성자 A 가 C 의 댓글에 좋아요를 누르면 `GET /v1/posts/:id/comments` 의 그 줄 `authorLiked` 가 참이고, 좋아요를 끄면 거짓이다. A 가 자기 댓글에 누른 좋아요와 C 가 남의 댓글에 누른 좋아요는 `authorLiked` 를 바꾸지 않는다.
- [ ] D5 [DB] `GET /v1/me/posts/by-result/:resultId` 는 그 결과로 올린 내 게시물 가운데 가장 최근 ID 를 준다. 게시물이 없거나, 신고로 숨겼거나, 남의 결과면 `postId: null` 이다. 꼴이 틀린 ID 는 404, 피드 스위치가 꺼지면 503 이다.
- [ ] D6 [DB] 「추천」 은 최근 30일 게시물을 활성 계정 좋아요 수 많은 순, 같으면 최근 순으로 주고 30일보다 오래된 게시물은 뒤에 최근 순으로 준다. 정지 계정의 좋아요는 세지 않는다. `explore.db.test.ts` D2 를 이 기준으로 고친 단언이 통과한다.
- [ ] D7 [DB] 출시 DB 꼴(dev-grants 없는 DB)에서 `nuno_api` 는 `nuno_my_result_post`, 다시 만든 `nuno_post_comments` 를 부를 수 있고, `nuno_post_like_count`, `nuno_blocks_hide_comments`, `nuno_comments_block_guard` 는 권한 오류다.
- [ ] D8 [웹화면] 계정 A 로 남의 게시물 상세 「옷 정보 N」 을 눌러 시트를 열면 견본 옷 줄 끝에 「›」 가 보인다. 그 줄을 누르면 기본 제공 옷 상세가 그 옷 이름으로 열린다. 직접 등록한 옷 줄에는 「›」 가 없고 눌러도 열리지 않는다. 남의 대표 룩 화면과 남의 프로필 「룩북」 탭의 입은 옷 시트에서도 같다.
- [ ] D9 [웹화면] 2차 출시 범위에서 「댓글 N」 을 눌러 댓글 시트를 열면 입력 칸 왼쪽에 내 닉네임 첫 글자 원이 보인다. 와이어프레임 댓글 시트 사진과 나란히 놓고 결정 7 의 차이 말고는 같다.
- [ ] D10 [웹화면] B 의 게시물에 C 가 댓글을 달고 B 가 그 댓글 하트를 누른다. A 가 그 게시물 댓글 시트를 열면 C 줄 이름 끝에 B 의 첫 글자 원, 「B 닉네임」, 작은 체리색 하트가 보인다. B 자신의 댓글 줄에는 이 표시가 없다.
- [ ] D11 [웹화면] A 가 룩북 크게 보기에서 게시물로 올린 룩을 보면 단추 줄 끝에 「게시물 보기」 가 있다. 누르면 그 게시물 상세가 열린다. 올리지 않은 룩으로 넘기면 단추가 사라진다. 그 룩으로 게시물을 올리고 돌아오면 단추가 생긴다.
- [ ] D12 [웹화면] 출시 범위를 `first` 로 주면 룩북 크게 보기에 「게시물 보기」 가 없고, 앱이 `/v1/me/posts/by-result` 를 부르지 않는다. 내 룩북 입은 옷 시트에 「›」 가 없다(1차 화면 그대로).
- [ ] D13 [웹화면] 탐색 「추천」 첫 쪽에서 좋아요 3개 받은 게시물이 좋아요 1개 받은 더 최근 게시물보다 앞에 보인다.
- [ ] D14 [웹화면] A 의 게시물에 B 가 댓글을 단 뒤 A 가 B 프로필 「⋯」 에서 「이 사용자 차단」 → 「차단하기」 를 누른다. C 로 로그인해 A 의 게시물 댓글 시트를 열면 B 의 댓글이 없고 제목이 「댓글 N」 에서 하나 줄었다. A 가 설정 「차단 목록」 에서 B 를 해제한 뒤에도 C 화면에 B 의 댓글이 없다.
- [ ] D15 [명령] `feed-card.tsx` 와 `explore-look-card.tsx` 에 `footerAccessory` 와 「뒤 Task」 가 없고(`grep` 0건), 피드와 탐색 카드 e2e 가 통과한다.
- [ ] D16 [명령] `pnpm verify:fast` 통과, `pnpm test:db` 전체 통과(빈 자리표시 판 0038 을 커밋하지 않고 두어 돈다), 새 `e2e/post-touchups.spec.ts` 와 관련 e2e(`feed-posts`, `explore`, `wishlist-likes`, `blocks`, `profile-follow`, `lookbook`, `lookbook-worn`, `lookbook-visibility`, `worn-garment-detail`, `tabs`, `release-flow`) 로컬 통과.

## 바꿀 파일과 새 파일

- 서버
  - 새 판 `apps/api/db/migrations/0039_post_explore_touchups.sql`: CHECK 바꾸기, 두 트리거, `nuno_post_comments` 다시 만들기, `nuno_my_result_post`, `nuno_post_like_count`, `nuno_explore_posts` 바꾸기, 권한.
  - `apps/api/src/feed/feed-routes.ts`: 댓글 줄 `authorLiked`, 새 주소 `GET /v1/me/posts/by-result/:resultId`.
  - 새 DB 시험 `apps/api/src/feed/post-touchups.db.test.ts`(2051년, D1~D5, D7).
  - `apps/api/src/explore/explore.db.test.ts` D2 단언 고치기(D6).
  - `scripts/test-db.mjs`: 출시 DB 꼴 권한 줄이 함수 목록을 따로 들고 있으면 새 함수를 더한다.
  - `apps/api/AGENTS.md`: 결정 25.
- 앱
  - `apps/mobile/src/composition/feed.ts`: `PostComment.authorLiked`, `findMyPostForResult`.
  - `apps/mobile/src/ui/comment-sheet.tsx`: 입력 줄 내 이름 원, 작성자 좋아요 표시, `postAuthorName` prop.
  - `apps/mobile/app/post/[postId].tsx`: `postAuthorName` 넘기기 한 줄.
  - `apps/mobile/src/ui/public-worn-sheet.tsx`: `onOpen`, `showOpenMark`.
  - `apps/mobile/src/ui/worn-items-sheet.tsx`: `showOpenMark` prop 과 「›」.
  - `apps/mobile/app/lookbook/[id].tsx`: 「게시물 보기」.
  - `apps/mobile/src/ui/feed-card.tsx`, `apps/mobile/src/ui/explore-look-card.tsx`: 결정 22, 23.
  - `GLOSSARY.md`: 결정 21, 24.
- e2e
  - 새 `e2e/post-touchups.spec.ts`(D8~D14).
  - `e2e/explore.spec.ts`: F 의 게시물을 「추천」 앞에 두는 준비를 댓글 셋에서 좋아요 셋으로 바꾼다.
  - 증거 `docs/plans/evidence/W4C/`, 와이어프레임 사진 `docs/plans/evidence/W4C/wf/`.

## subtask 순서

- W4C-1 서버: 판 0039, 주소 둘, DB 시험, explore 시험 고치기, AGENTS (D1~D7). 판과 시험이 한 묶음이라 300줄을 넘으면 나누지 않고 PR 본문에 까닭을 쓴다.
- W4C-2 앱 정리와 시트: 카드 정리, 입은 옷 시트 「›」 와 열기, 댓글 시트 두 표시, GLOSSARY (D8~D10, D15).
- W4C-3 앱 「게시물 보기」 와 탐색 e2e (D11~D13).
- W4C-4 차단 화면 시험, e2e 전부, 와이어프레임 비교, 판정 (D14, D16).

## 화면 테스트 시나리오

- 준비
  - 이 worktree 환경: `COMPOSE_PROJECT_NAME=nuno-w4c`, `NUNO_E2E_PORT=8861`, `NUNO_E2E_API_PORT=9561`, `NUNO_DB_PORT=54761`, `NUNO_TEST_DB_PORT=54762`, `NUNO_TEST_RESTORE_PORT=54763`, `NUNO_TEST_S3_PORT=39361`, `COMPOSE_FILE` 에 bridge 파일을 붙인다. 8787, 54329, 8090 은 쓰지 않는다. 8861 이 쓰이고 있으면 다른 빈 포트를 고른다.
  - 로컬 test:db 는 빈 `0038_placeholder.sql` 을 두고 돌린다. 이 파일은 커밋하지 않는다.
  - 계정 넷을 만든다. A(나), B(전체 공개, 견본 옷과 직접 등록 옷이 섞인 룩으로 게시물 하나, 대표 룩, 공개 룩북), C(전체 공개), D(전체 공개).
  - 와이어프레임 v34 빌드 원본으로 댓글 시트(작성자 좋아요 표시가 있는 줄), 룩 크게 보기 단추 줄, 남의 입은 옷 시트, 탐색 「추천」 을 찍어 `wf/` 에 둔다.
- D8: A 로 B 게시물 상세 → 「옷 정보 N」 → 견본 옷 줄의 「›」 확인 → 줄 누르기 → 기본 제공 옷 상세 이름 확인 → 뒤로 → 직접 등록 줄 누르기(그대로) → B 대표 룩 화면과 B 프로필 「룩북」 탭에서 한 번씩 더.
- D9: B 게시물 「댓글 N」 → 입력 줄 사진을 `wf/` 댓글 시트와 나란히 본다.
- D10: C 로 B 게시물에 댓글 → B 로 그 댓글 하트 → A 로 댓글 시트 → C 줄 표시와 B 줄 표시 없음 확인.
- D11: A 로 룩 둘을 만든다. 하나로 게시물을 올린다 → 마이 「내 룩북」 → 그 룩북 → 올린 룩에서 「게시물 보기」 → 상세 → 뒤로 → 「다음 룩」 으로 단추 사라짐 → 그 룩으로 게시물 올리기 → 돌아와 단추 생김.
- D12: e2e 가 출시 범위 `first` 를 준다 → 같은 룩북 화면에 단추 없음, 네트워크 요청 목록에 `by-result` 없음 → 내 룩북 입은 옷 시트에 「›」 없음.
- D13: 게시물 둘(먼저 올린 것에 좋아요 셋, 나중 것에 좋아요 하나) → A 로 탐색 「추천」 → 카드 순서.
- D14: B 로 A 게시물에 댓글 → A 로 B 프로필 「⋯」 → 「이 사용자 차단」 → 「차단하기」 → C 로 A 게시물 댓글 시트 → 줄과 제목 수 → A 로 설정 「차단 목록」 → 「차단 해제」 → C 로 다시 확인.
- 매 항목 스크린숏을 `docs/plans/evidence/W4C/` 에 두고 Read 로 직접 열어 `wf/` 의 와이어프레임 화면과 비교해 판정한다. 콘솔 오류와 네트워크 오류도 본다.
- e2e 가 덮어쓴 다른 Task 증거 그림은 `git checkout` 으로 되돌린다. 추적되지 않던 증거 png 는 지우지도 커밋하지도 않는다.

## 위험과 되돌리는 법

- 1. 판 번호. 0038(묶음 B)이 main 에 아직 없으면 PR CI 가 「판 번호가 이어지지 않는다」 로 실패한다. 지시가 정한 정상 상태다. 로컬은 자리표시 판으로 돈다.
- 2. 묶음 B 와의 겹침.
  - B 가 판 0038 에서 `nuno_add_comment` 를 다시 만들어도 이 판은 그 함수를 건드리지 않으므로 덮어쓰지 않는다(결정 4).
  - B 의 댓글 알림이 숨긴 댓글을 가리키면 알림 목록에 남을 수 있다. B 가 알림을 읽을 때 차단과 댓글 `hidden_at` 을 함께 거르는지 합치기 단계에서 본다.
  - B 가 `nuno_post_comments` 를 다시 만들면 나중에 머지하는 쪽이 두 칸을 합친다.
- 3. 묶음 E 와의 겹침. E 가 피드 카드에 저장 단추를 `footerAccessory` 로 붙이려 했다면 이 묶음의 prop 삭제와 부딪친다. E 는 카드 안에 직접 그리면 된다. 합치기 단계에서 나중 PR 이 맞춘다.
- 4. 숨김은 되돌리지 않는다(결정 3). 잘못 숨긴 댓글은 운영자가 관리 계정으로 `hidden_at`, `hidden_reason` 을 비우는 SQL 로만 되살린다. 차단 해제로 되살아나기를 기대하는 사용자가 있을 수 있다. 기획자 확인 항목으로 PR 본문에 적는다.
- 5. 「추천」 순서가 좋아요 수를 셀 때마다 게시물마다 센다. 게시물이 많아지면 느려진다. 그때 집계 칸을 더하는 판을 따로 낸다.
- 6. 와이어프레임과 다른 점: 내 얼굴 원과 작성자 원이 트윈 얼굴이 아니라 이름 첫 글자, 남의 입은 옷 시트의 열기가 줄 끝 따로 단추가 아니라 줄 몸통 단추와 「›」, 「추천」 의 30일 틀. PR 본문에 목록으로 적는다.
- 7. 숨긴 댓글에 달린 신고 줄은 남는다. 운영자가 미처리 신고를 볼 때 `comment_hidden_reason = 'block'` 줄이 섞여 보인다.
- 8. 문제가 나면 피드 스위치를 `ops switch feed_posts off` 로 끄면 「게시물 보기」, 댓글 시트, 탐색이 모두 닫힌다.

## 리뷰 반영

계획 리뷰(2026-12-06) 지적을 아래와 같이 반영한다. 위 본문과 어긋나면 이 절을 따른다.

- 다른 묶음과 겹치는 파일(위험 2, 3 보강)
  - `src/ui/public-worn-sheet.tsx` 와 `app/post/[postId].tsx` 는 묶음 D 도 고친다. `app/post/[postId].tsx` 는 C, D, E 셋이 고친다. 이 묶음은 `postAuthorName` 한 줄만 더한다.
  - `feed-routes.ts`, `composition/feed.ts` 는 E 와, `scripts/test-db.mjs` 는 B 와, `apps/api/AGENTS.md` 해 배정 줄은 B, E 와, `GLOSSARY.md` 는 모든 묶음과 겹친다. 각 파일에서 줄을 더하기만 하고 기존 줄은 고치지 않는다.
  - `feed-card.tsx` 의 `footerAccessory` 는 plan_W4E 도 지운다. 같은 줄을 둘이 지우므로 머지 충돌이 난다. 이 묶음은 그대로 지우고, 나중에 머지하는 PR 이 충돌을 풀 때 E 의 `BookmarkButton` 줄만 남긴다. PR 본문에 적는다.
- 결정 12 와 D5 고침: 결과 ID 꼴이 틀리면 다른 피드 주소(`/v1/posts/:id`, `/v1/users/:id/posts`)처럼 404 `not_found` 다. 본문 결정 12 와 D5 문장을 404 로 고쳤다.
- D9 범위 고침: 와이어프레임과의 비교는 입력 줄(내 얼굴 원 28px, 「댓글 달기」, 「보내기」)만 본다. 등급 배지, 답글 스레드, 「고정」 은 이번 범위 밖이다.
- D7 고침: `scripts/test-db.mjs` 의 출시 DB 꼴 목록에 확정으로 더한다. `FEED_ALLOWED` 에 `nuno_my_result_post`, `FEED_DENIED` 에 `nuno_post_like_count`, `nuno_blocks_hide_comments()`, `nuno_comments_block_guard()` 다. 두 트리거 함수와 `nuno_post_like_count` 는 판 0039 에서 `REVOKE EXECUTE … FROM PUBLIC` 한다.
- 트리거 이름 고침(결정 1, 4): 트리거는 `blocks_hide_comments`, `comments_block_guard`, 함수는 `nuno_blocks_hide_comments()`, `nuno_comments_block_guard()` 다.
- D13 과 explore e2e: 로컬 DB 에 앞 실행의 좋아요 받은 게시물이 쌓여도 흔들리지 않게, 첫 쪽 화면 대신 API 전체 쪽에서 두 게시물의 앞뒤를 비교하고, 화면은 「추천」 탭에 두 카드가 보이는지만 본다. 「코디」 맨 앞 주석은 최근 순이라 그대로 둔다.
- D10 시나리오 보강: B 가 자기 게시물에 댓글을 달고 자기 댓글 하트를 누른다. 그 줄에는 작성자 좋아요 표시가 없어야 한다.
- 결정 7 근거 고침: `displayName` 은 `string | null` 이다. 원에 넣는 이름은 기기 프로필 `displayName` 이고, 비어 있으면 `InitialAvatar` 가 「?」 를 그린다. 댓글 줄 이름은 서버 `users.nickname` 이라 기기 이름과 다를 수 있다.
- 위험 6 보강: 와이어프레임은 트윈 룩도 좋아요 순이고 내 게시물도 「추천」 에 섞는다. 앱은 트윈 룩에 좋아요가 없어 최근 저장 순 그대로이고, 내 게시물은 「추천」 에서 뺀다(`p.user_id <> p_viewer_id`).
- 착수 실측 고침: 판정 함수를 부르는 곳은 `nuno_report_comment`(판 34)까지 여섯이다. 숨긴 댓글 신고는 `not_found` 다.
- 위험 2 고침: 묶음 B 는 차단 때 `blocks_drop_notifications` 로 두 사람 사이 알림을 지우고, 읽을 때도 `hidden_at IS NULL` 과 `nuno_social_row_visible` 로 거른다. 가드가 숨긴 채 넣은 댓글은 알림에 남지 않는다.
