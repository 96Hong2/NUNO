# plan_W4E: 게시물 저장(북마크)과 마이 「게시물 저장」 화면

> 작성 2026-12-06, 상태: 구현, DoD 판정 끝
> 머지: ddd07f8 (PR #160)

## 목표

로그인한 사용자가 피드 카드와 게시물 상세의 북마크를 눌러 게시물을 저장하고, 마이 「게시물 저장」 줄에서 연 「저장」 화면에서 「좋아요」, 「저장」, 「입혀 본 코디」 세 탭으로 모아 본다.
모두 출시 범위 스위치(`release_scope_2`)와 피드 스위치(`feed_posts`, 판 34 `nuno_feed_on`) 뒤에 둔다. 출시 DB 는 둘 다 꺼진 채 시작한다.

## 지시 원문

워크플로 작업 지시(2026-12-06)의 묶음 W4E 줄: 「게시물 저장(북마크). 와이어프레임 v34 의 저장 단추 자리(게시물 상세, 피드 카드 등 와이어프레임이 둔 곳만)와 마이에서 여는 「게시물 저장」 화면(S08: 「좋아요」, 「저장」, 「입혀 본 코디」 탭)을 와이어프레임대로 만든다. 서버 판 0040 에 저장 표와 저장, 해제, 내 저장 목록 함수(차단, 공개 범위, 신고 숨김을 거친 게시물만)를 둔다. 「좋아요」 탭은 T21 의 내가 좋아요한 게시물, 「입혀 본 코디」 탭은 최근 입혀 본 코디(packages/outfit)를 쓴다. 마이 화면에서 이 화면으로 가는 길은 와이어프레임 자리를 따르되, 미루기로 한 마이 옛 2차 요소(수, 팔로워 목록, 게시물 격자)는 넣지 않는다. 기능 스위치는 feed_posts 에 묶고 2차 출시 범위 뒤에 둔다. 게시물 상세 파일은 묶음 D 가 「옷장에 담기」 호출 한 줄을 고친다.」
같은 지시가 정한 것: 서버 판 0040, DB 시험 해 2052(`apps/api/AGENTS.md` 배정 줄에 더한다), 화면 문구는 와이어프레임 v34 낱말 그대로, 새 화면 이름은 `GLOSSARY.md` 에 먼저.
기획자 결정(2026-12-06): 「게시물 저장(북마크)과 마이 「게시물 저장」 화면을 넣는다. 마이의 옛 2차 요소(수, 내 팔로워 목록, 내 게시물 격자), 완성 룩 좋아요와 입혀 보기 집계, 트윈룸과 등급, 게시물 공유는 미룬다.」 남은 차이 조사 v2 의 기획 질문 1 에 대한 답이다.

## 기준 문서

- PRD v12 결정 2: 「게시물 저장은 다시 볼 사진을 마이의 「게시물 저장」에 모은다.」 옷장 담기, 찜과 다른 동작이다.
- PRD v12 게시물 상세 5번 「하트, 댓글, 북마크 줄」: 「북마크는 게시물 저장이다. 옷장에 옷을 담는 옷걸이와 다른 동작이다.」
- PRD v12 C30: 「게시물의 북마크를 누르면 「게시물을 저장했어요」가 뜨고, 그 게시물은 마이의 「게시물 저장」에 모인다.」
- 와이어프레임 v34: `S08 저장`(`V.svd`), 카드 틀 `card()` 의 북마크(`aria-label="게시물 저장"`, 홈 피드 `hs17.lbs`, 탐색 `ex.list`, 검색 `sr.cards`), `S30 게시물 상세` 의 하트, 댓글, 북마크 줄(`p.save`, `p.saves`), `toggleSave` 알림, 옛 2차 마이 `my14.quick` 의 「게시물 저장」.
- 와이어프레임 화면 증거: 이 계획에서 v34 빌드 원본 `cap.mjs` 로 찍어 `docs/plans/evidence/W4E/wf/` 에 두었다(찍는 코드 `spec.json`).
  `wf-01-saved-like.png`(「좋아요」 탭), `wf-02-saved-save.png`(「저장」 탭), `wf-03-saved-tried.png`(「입혀 본 코디」 탭), `wf-04-saved-tried-empty.png`, `wf-05-saved-save-empty.png`(빈 상태 둘), `wf-06-post-detail-saved.png`(상세에서 저장한 뒤 알림), `wf-07-post-detail-unsaved.png`(저장 취소).
  피드 카드 북마크는 T19 증거 `docs/plans/evidence/T19/wf/wf-03-home-feed-rec-scroll.png`, 상세 북마크와 수는 `wf-05-post-detail.png` 를 쓴다.
- 남은 차이 조사 v2 「2. 기획 질문」 1, 3, 7. plan_T19 결정 16, plan_T21 결정 12 가 북마크와 「게시물 저장」 을 기획자 확인으로 미뤘다.

## 착수 실측

- 서버 판은 main 에 0037(`0037_weekly_challenges.sql`, T23)까지 있다. 0038(묶음 B), 0039(묶음 C)는 다른 묶음이 쓴다. 이 묶음은 0040 을 쓴다. 기기 판은 쓰지 않는다(결정 9).
- 게시물(판 34): `posts(id, user_id, result_id, visibility, hidden_at, hidden_reason …)`. 남에게 열리는 조건은 `nuno_post_visible(post, viewer)` 한 곳이다.
  - 피드 스위치가 열려 있고(`nuno_feed_on`: `feed_posts`, `profile_follow`, `lookbook_visibility` 셋 모두 켜짐), 게시물과 결과가 숨김이 아니고, 결과가 지워지지 않았고, `nuno_post_open` 이 참이어야 한다.
  - `nuno_post_open` 은 작성자 자신에게는 늘 참이다. 남에게는 `nuno_social_row_visible`(작성자 전체 공개, 활성, 두 사람 사이 차단 없음)과 게시물 공개 범위(`public`, 또는 `followers` 에 팔로우 줄)를 본다. 19세 미만 첫 값인 「나만 보기」 계정의 게시물은 남에게 닫힌다.
  - 신고로 바로 숨기는 사유는 `posts.hidden_at` 을 채운다(`nuno_report_post`). 「이 게시물 숨기기」 는 `hidden_posts` 줄이고 피드와 얼굴 줄만 뺀다. 프로필 「전체」 탭은 빼지 않는다.
- 좋아요(판 36): `post_likes(user_id, post_id, created_at)`, 쓰기 함수 `nuno_like_post` 는 자기 행 잠금, 계정 상태, 스위치, 작성자와 쌍 잠금(`nuno_follow_pair_lock`), 열림 순서다. `nuno_post_like_states(viewer, ids)` 가 수(활성 계정만)와 내가 눌렀는지를 준다. 차단 트리거 `blocks_drop_likes` 가 두 사람 사이 좋아요를 지운다.
  - **내가 좋아요한 게시물 목록 함수는 없다.** 「좋아요」 탭을 그리려면 0040 에 새로 둔다(결정 2).
- 서버 카드 꼴은 `apps/api/src/feed/post-card.ts` 의 `postCardOf` 이고 좋아요는 `likes.ts` 의 `withPostLikes` 가 붙인다. 이 함수를 부르는 곳은 다섯이다: `feed-routes.ts` 의 피드, 상세, 남의 프로필 게시물, `explore/explore-routes.ts` 의 두 목록(탐색 「코디」 와 검색 「코디」, 탐색 「추천」).
  - 커서는 `encodeCursor`, `decodeCursor`(만든 시각 글자와 ID)를 쓴다.
- 앱 카드는 `src/ui/feed-card.tsx` 의 `FeedCard` 하나다. 홈 피드 시트, 탐색 「추천」(게시물 칸), 탐색 「코디」 의 「크게 보기」, 탐색 검색 「코디」 결과가 이 부품을 쓴다. 주석이 「북마크 자리는 뒤 Task 가 footerAccessory 로 꽂는다」 라고 적어 두었다.
  - 와이어프레임 카드 틀 `card()` 를 쓰는 자리도 홈 피드(`hs17.lbs`), 탐색 목록(`ex.list`), 검색 결과(`sr.cards`)다. 탐색 「코디」 격자 보기(`exTile`)와 프로필 게시물 격자에는 북마크가 없다. 앱의 격자 보기도 `FeedCard` 가 아니다. 그래서 `FeedCard` 에 북마크를 넣으면 와이어프레임 자리와 같아진다.
- 게시물 상세(`app/post/[postId].tsx`, 527줄): 사진 아래 `AI_IMAGE_NOTE`, 그 아래 `counts` 줄에 `LikeButton`(하트와 수)과 말풍선 댓글 수가 있다. 북마크와 공유는 T19 결정 16 이 두지 않았다. 좋아요는 `use-post-like.ts` 의 `useLike`(누른 직후 바꾸고 실패하면 되돌리고 알림)를 쓴다.
- 마이(`app/(tabs)/my.tsx`): 프로필 줄, 「프로필 편집」, 「내 골드」 카드, 메뉴 행 「내 트윈 6명」, 「내 룩북 N권」, 「내 공유 링크 N개」(가입 뒤). 출시 범위로 나뉜 줄은 아직 없다.
  - 와이어프레임 v34 마이(T18 `wf-07`, T19 `wf-16`)는 v33 마이 층이 덮어 이 세 줄만 보인다. 「게시물 저장」 이 있던 자리는 그 아래 깔린 옛 2차 마이 `my14.quick`(「내 트윈」, 「찜」, 「게시물 저장」 아이콘 단추, 값 「N개」)과 옛 `myRows` 의 「저장 N개」 다.
- 「최근 입혀 본 코디」 는 기기 DB 의 최근 코디 줄이다(`packages/outfit` 의 `RecentOutfit { id, twinKey, outfit }`, `MAX_RECENT` 12장, 모든 트윈 합침). `composition/outfit.ts` 의 `loadCoordi()` 가 무대 트윈의 줄만 걸러 `recents` 로 준다. 코디 옷 시트의 작은 카드(`StripCard`)는 `lookPhotoOf(twinKey, outfit)` 사진이 있으면 그 사진, 없으면 옷 그림 넷을 그린다. 이름은 `outfitTitle(outfit, nameOf)` 다.
- 코디를 바꾸고 「코디」 로 가는 길은 `changeOutfit(update, { twinKey })` 와 `leaveOutfitNotice({ message, before, twinKey })` 다(홈 추천 코디, 남의 룩 입혀 보기).
- 앱 스위치 판정: `composition/account.ts` 의 `canUseFeed()` 가 로그인, 출시 범위 `second`, `feedPostsOn` 을 함께 본다. 화면은 `useFeedOn()` 로 읽는다. 탐색 검색은 닫히면 「지금은 탐색을 볼 수 없어요」(`EXPLORE_CLOSED`)다.
- 업무 규칙 자리: `packages/feed` 도메인에 `likes.ts`(좋아요 바꾸기와 `LIKE_FAILED`)가 있다. 북마크 규칙도 여기에 둔다.
- 계정 삭제 확정은 `users` 행을 지우므로 `users` 외래 키 CASCADE 로 따라간다. `account/deletion.db.test.ts` 의 외래 키 목록 시험이 새 키를 확인한다.
- `scripts/e2e-api.mjs` 가 개발과 e2e DB 에서 `feed_posts` 를 켠다. 새 스위치는 없다.
- e2e 이웃: `feed-posts.spec.ts`, `wishlist-likes.spec.ts`, `explore.spec.ts`, `profile-follow.spec.ts`, `blocks.spec.ts`, `reports.spec.ts`, `tabs.spec.ts`, `release-flow.spec.ts`, `release-attacks.spec.ts`, `account-deletion.spec.ts`, `coordi.spec.ts`, `coordi-v27.spec.ts`, `coordi-ux6.spec.ts`, `home-reco.spec.ts`, `challenge.spec.ts`.

## 와이어프레임 v34 화면 구성과 문구

### 피드 카드 북마크(카드 틀 `card()`, T19 `wf-03`)

- 카드 아래 줄: 작성자 얼굴과 이름, 오른쪽 하트와 좋아요 수, 그 오른쪽 끝 북마크(18, 선). 저장하면 북마크 안이 채워진다(`sf: currentColor`). 수는 없다.
- 접근 이름 「게시물 저장」.

### 게시물 상세 북마크(`S30 게시물 상세`, T19 `wf-05`, `wf-06`, `wf-07`)

- 사진 아래 줄: 체리색 하트와 수, 말풍선과 댓글 수, 북마크(24)와 저장 수, 오른쪽 끝 공유.
- 누르면 북마크가 채워지고 수가 1 오른다. 알림 「게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요」.
- 다시 누르면 빈 북마크, 수 1 내림, 알림 「게시물 저장을 취소했어요」.

### 「저장」 화면(`S08 저장`, `wf-01` ~ `wf-05`)

1. 머리 줄: 뒤로 가기, 제목 「저장」(왼쪽 정렬).
2. 탭 줄(세 칸 같은 너비, 높이 44, 켜진 칸 검은 밑줄 2): 「좋아요 N」, 「저장 N」, 「입혀 본 코디 N」. 처음은 「좋아요」.
3. 「좋아요」, 「저장」 탭은 칩 줄 「전체」, 「룩북」, 「사진」, 「상품」 이 있다. 「입혀 본 코디」 탭은 칩이 없다.
4. 3열 격자(간격 4, 좌우 16), 칸은 3:4, 모서리 8.
   - 게시물 칸: 사진만. 누르면 게시물 상세.
   - 「입혀 본 코디」 칸: 그 트윈이 그 코디를 입은 사진과 왼쪽 아래 코디 이름(12, 굵게). 누르면 그 코디를 무대에 입히고 피팅룸 「코디」 로 가서 「입혀 본 코디를 다시 담았어요」.
5. 빈 상태(가운데 회색 14): 「좋아요」, 「저장」 은 「아직 없어요」, 「입혀 본 코디」 는 「「입혀 보기」로 입힌 코디가 여기에 모여요」.
6. 「입혀 본 코디」 는 지금 트윈(대표 트윈)이 입어 본 코디만 보인다(`triedMine`).

### 마이에서 가는 길(옛 2차 마이 `my14.quick`, `myRows`)

- 「게시물 저장」 아이콘(북마크 선)과 값 「N개」(저장한 게시물 수). 누르면 「저장」 화면.

## 결정

- 결정 1. 판 0040 이 저장 표 하나와 함수를 더한다. 새 스위치는 없다.
  - `post_saves(user_id, post_id, created_at, PRIMARY KEY (user_id, post_id))`. `user_id` 는 `users (id) ON DELETE CASCADE`, `post_id` 는 `posts (id) ON DELETE CASCADE`. 색인 `post_saves_recent (user_id, created_at DESC, post_id DESC)`, `post_saves_post (post_id)`. `REVOKE ALL ON post_saves FROM PUBLIC`. `nuno_api` 에 표 권한을 주지 않는다.
  - 계정 삭제 확정과 게시물 삭제는 CASCADE 로 저장 줄을 함께 지운다. 확정 함수(판 14)와 `nuno_delete_post` 는 고치지 않는다.
  - 열림은 피드 스위치(`nuno_feed_on`)를 따른다. 꺼지면 이번 주소는 모두 503 `switch_off` 다.
- 결정 2. 함수(모두 SECURITY DEFINER, `REVOKE EXECUTE … FROM PUBLIC` 뒤 쓰는 것만 `nuno_api` 에 준다).
  - `nuno_save_post(user, post, now)` → `saved` | `already` | `not_found` | `switch_off` | `account_inactive`. 순서는 `nuno_like_post` 와 같다: 자기 행 잠금, 계정 상태, 스위치, 작성자와 쌍 잠금, `nuno_post_visible`. 내 게시물도 저장한다(와이어프레임은 내 게시물 카드에도 북마크가 있다).
  - `nuno_unsave_post(user, post)` → boolean. 게시물이 닫혔어도 내 줄은 지운다.
  - `nuno_post_save_states(viewer, ids[])` → `post_id`, `save_count`(활성 계정 줄만), `saved`. 보는 사람에게 열린 게시물만 낸다. 누가 저장했는지는 어느 함수도 내지 않는다.
  - `nuno_saved_posts(viewer, before_at, before_id, limit)` 와 `nuno_liked_posts(viewer, before_at, before_id, limit)` → 카드 칸(`post_id`, `author_id`, `nickname`, `title`, `r2_key`, `created_at`, `comment_count`, `sponsored`, `viewer_follows`)과 `marked_at`, `cursor_at`(저장 또는 좋아요 시각 글자), `total`.
    - 줄 조건은 `nuno_feed(… 'recommended' …)` 와 같다: 피드 스위치, 게시물과 결과의 숨김(신고 숨김 포함)과 지움, `nuno_post_open`(차단, 작성자 계정 공개 범위, 게시물 공개 범위, 활성). 여기에 「이 게시물 숨기기」 한 게시물도 뺀다(결정 3).
    - 순서는 저장 또는 좋아요를 누른 시각의 최근 순, 같으면 게시물 ID 순이다. 커서는 (누른 시각, 게시물 ID) 다. `total` 은 잘리기 전 조건에 맞는 줄 수다.
    - 닫힌 줄은 지우지 않고 목록에서만 뺀다. 작성자가 다시 「전체 공개」 로 바꾸면 다시 보인다.
  - 차단 트리거 `blocks_drop_saves`(AFTER INSERT ON blocks): 쌍 잠금을 쥔 뒤 두 사람이 서로의 게시물에 둔 저장 줄을 지운다. 차단을 풀어도 되살리지 않는다. 좋아요 트리거(판 36)와 같은 방식이다.
- 결정 3. 「이 게시물 숨기기」 한 게시물은 「좋아요」, 「저장」 탭에서도 뺀다. 숨기기는 「이 게시물을 더 보고 싶지 않다」 는 뜻이라 내가 모은 목록에 다시 나오면 의외다. 프로필 「전체」 탭은 남의 프로필을 일부러 연 자리라 지금처럼 둔다. 그 게시물의 북마크와 하트는 상세에서 그대로 보인다.
  - 버린 안: GLOSSARY 「숨기기는 내 피드에서만 뺀다」 를 글자 그대로 따라 저장 목록에 남기기.
- 결정 4. 주소(`apps/api/src/feed/save-routes.ts`, 판 34 피드 주소와 같은 자리). 모두 로그인 필요, 피드 스위치 꺼짐은 503 `switch_off`.
  - `PUT /v1/posts/:id/save` → 201 `{ status: "saved" }`, 다시 부르면 200 `{ status: "already" }`. 닫히거나 없는 게시물, 꼴이 틀린 ID 는 404 `not_found`. 계정이 활성이 아니면 403 `account_inactive`.
  - `DELETE /v1/posts/:id/save` → 204. 스위치가 꺼져도 지운다(`nuno_unlike_post` 주소와 같다).
  - `GET /v1/me/saved-posts?cursor=`, `GET /v1/me/liked-posts?cursor=` → `{ posts: PostCard[], total, nextCursor }`. 한 번에 `SAVED_POSTS_PAGE`(30)장. 꼴이 틀린 커서는 400 `invalid_cursor`(피드 주소와 같은 꼴).
  - 카드 꼴에 `saved`, `saveCount` 를 더한다. `likes.ts` 옆에 `withPostSaves` 를 두고 `withPostLikes` 를 부르는 다섯 곳이 함께 부른다. 두 함수를 묶은 `withPostStates` 하나로 바꿔 부르는 곳마다 한 줄만 고친다.
- 결정 5. 북마크 단추(`src/ui/bookmark-button.tsx`, 이름 `BookmarkButton`)와 상태 훅 `useSave`.
  - 선 북마크 그림(와이어프레임 패스), 저장하면 채움. 색은 글자색(`COLOR.ink`)이다. 상세는 24 와 저장 수, 카드는 18 이고 수가 없다. 접근 이름은 저장 전 「게시물 저장」, 저장 뒤 「게시물 저장 취소」, `aria-pressed` 로 상태를 알린다.
  - 누르면 화면을 먼저 바꾸고 서버를 부른다. 성공하면 알림 「게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요」 / 「게시물 저장을 취소했어요」. 실패하면 되돌리고 「게시물을 저장하지 못했어요. 다시 시도해 주세요」(와이어프레임에 없는 문구, `LIKE_FAILED` 꼴).
  - 알림을 서버 응답 뒤에 띄우는 까닭: 「저장했어요」 가 뜬 뒤 실패로 되돌리면 두 알림이 부딪친다. 화면 북마크는 누른 즉시 바뀐다.
  - 피드 카드: `FeedCard` 의 하트 오른쪽에 `BookmarkButton` 을 둔다. `footerAccessory` 칸은 쓰는 곳이 없어 지운다. 홈 피드, 탐색 「추천」, 탐색 「코디」 「크게 보기」, 탐색 검색 결과에 함께 붙는다.
  - 게시물 상세: `counts` 줄의 댓글 수 오른쪽에 북마크와 저장 수. 공유 아이콘은 두지 않는다(기획자 결정: 게시물 공유는 미룬다).
  - 같은 게시물을 다른 화면에서 다시 열면 서버 값으로 다시 맞춘다(`useLike` 와 같은 `source` 규칙).
- 결정 6. 「저장」 화면(`app/saved-posts.tsx`, 이름 `SavedPostsScreen`). 머리 줄 제목은 와이어프레임대로 「저장」 이다.
  - 탭 줄 「좋아요 N」, 「저장 N」, 「입혀 본 코디 N」. 처음은 「좋아요」. 고른 탭은 화면 안에만 둔다. N 은 서버 `total` 과 최근 코디 수다. 읽기 전에는 수 없이 「좋아요」 처럼 보인다.
  - 칩 줄 「전체」, 「룩북」, 「사진」, 「상품」 은 두지 않는다. 앱 게시물은 모두 룩북의 완성 룩 한 장이고, 저장할 수 있는 상품이 없다(상품은 찜이 맡는다). 칩을 두면 넷 다 같은 목록이거나 늘 빈 목록이다. 와이어프레임과 다른 점으로 PR 에 적는다.
  - 3열 격자, 3:4 칸, 간격 4, 좌우 16, 모서리 8. 게시물 칸은 사진만이고 누르면 게시물 상세다. 칸 접근 이름은 「<제목> 게시물 보기」.
  - 목록 끝에 닿으면 `nextCursor` 로 다음 쪽을 잇는다. 읽지 못하면 「목록을 불러오지 못했어요」 와 「다시 불러오기」(와이어프레임에 없는 문구).
  - 화면에 돌아올 때마다(상세에서 하트나 북마크를 끄고 뒤로 오면) 두 서버 목록을 다시 읽는다.
  - 빈 상태: 「아직 없어요」, 「입혀 본 코디」 는 「「입혀 보기」로 입힌 코디가 여기에 모여요」.
  - 피드가 닫혔으면(출시 범위 `first`, 로그아웃, 스위치 꺼짐) 탭과 격자 없이 「지금은 게시물 저장을 볼 수 없어요」(`SAVED_POSTS_CLOSED`, `EXPLORE_CLOSED` 꼴). 「입혀 본 코디」 는 기기 값이지만 이 화면 전체가 2차 출시 화면이라 함께 닫는다.
- 결정 7. 「입혀 본 코디」 탭은 대표 트윈의 「최근 입혀 본 코디」 를 쓴다.
  - 줄은 `loadCoordi(대표 트윈)` 의 `recents` 그대로다(최근 순, 그 트윈 것만, 최대 12장). 코디 옷 시트의 「최근 입혀 본 코디」 와 같은 줄이다.
  - 칸 그림은 `StripCard` 와 같은 규칙: `lookPhotoOf(twinKey, outfit)` 사진이 있으면 그 사진, 없으면 옷 그림 넷. 왼쪽 아래 이름은 `outfitTitle`. 그림 고르기는 `coordi-garment-sheet.tsx` 안의 함수를 새 `src/ui/recent-outfit-picture.tsx` 로 옮겨 두 자리가 함께 쓴다.
  - 칸을 누르면 `changeOutfit(그 코디, { twinKey })` 로 대표 트윈에 입히고 「코디」 로 간다. 알림은 「입혀 본 코디를 다시 담았어요」 이고 「되돌리기」 를 붙인다(`leaveOutfitNotice` 의 앞 코디). 와이어프레임 알림에는 단추가 없지만, 앱의 코디를 바꾸는 알림(홈 추천 코디, 남의 룩 입혀 보기)은 모두 「되돌리기」 를 붙인다. 이미 그 코디를 입었으면 알림 없이 「코디」 로 간다.
  - 버린 안: 「입혀 보기」 로 남의 룩을 입힌 기록만 따로 모으기. 지시가 최근 입혀 본 코디를 쓰라고 정했고, 새 기기 표가 든다.
- 결정 8. 마이에서 가는 길.
  - 메뉴 행 「내 룩북」 과 「내 공유 링크」 사이에 「게시물 저장」 줄(북마크 선 아이콘, 값 「N개」, ›)을 둔다. 누르면 「저장」 화면. N 은 `GET /v1/me/saved-posts` 의 `total` 이고 읽지 못하면 값을 비운다.
  - `canUseFeed()` 가 참일 때만 보인다. 1차 출시 범위 마이는 지금 세 줄 그대로다.
  - 와이어프레임 v34 마이(v33 층)에는 이 줄이 없다. 옛 2차 마이의 「게시물 저장」(값 「N개」)을 지금 마이의 메뉴 행 꼴로 옮긴 것이다. 옛 2차 마이의 아이콘 단추 줄(「내 트윈」, 「찜」, 「게시물 저장」)째로 되살리지 않는다. 「내 트윈」 은 이미 행이 있고 「찜」 은 하단 탭이 있다.
  - 미루기로 한 마이 옛 2차 요소(게시물, 팔로워, 팔로잉 수, 내 팔로워 목록, 내 게시물 격자, 「대표 룩」 줄, 「프로필 공유」)는 넣지 않는다.
- 결정 9. 업무 규칙과 잇기.
  - `packages/feed` 도메인 새 `saves.ts`: 북마크 바꾸기(`toggleSave`, 수는 0 아래로 내려가지 않음), 알림 문구(`POST_SAVED`, `POST_UNSAVED`, `SAVE_FAILED`), 탭(`SAVED_TABS`, `savedTabLabel(kind, count)`), 빈 상태와 닫힘 글(`SAVED_EMPTY`, `TRIED_EMPTY`, `SAVED_POSTS_CLOSED`), 「입혀 본 코디를 다시 담았어요」(`TRIED_REWORN`). 단위 시험을 붙인다.
  - 앱 잇기는 `composition/feed.ts` 에 `setPostSaved`, `loadSavedPosts`, `loadLikedPosts`, `PostCard.saved`, `PostCard.saveCount`. 기기 판, 새 컨텍스트, 새 의존성은 없다. 경계 규칙은 풀지 않는다.
- 결정 10. 남의 글이 보이는 자리의 보호는 서버 열림 조건 하나로 한다.
  - 저장, 목록, 수 모두 `nuno_post_visible` 이나 같은 조건을 지난다. 차단, 작성자 계정 공개 범위(19세 미만 첫 값 「나만 보기」), 게시물 공개 범위(「팔로워만」 은 팔로우한 사람만), 신고 숨김, 정지와 삭제 신청 계정이 모두 걸린다.
  - 저장은 알림을 만들지 않는다. 와이어프레임 알림 목록에도 저장 알림이 없다.
- 결정 11. 와이어프레임과 다른 점(PR 본문에 적고 기획자 확인을 받는다).
  - 「저장」 화면 칩 줄 없음(결정 6), 실패 알림과 목록 오류 문구, 닫힘 글, 「입혀 본 코디」 알림의 「되돌리기」(결정 7), 마이 「게시물 저장」 줄 자리(결정 8), 상세 공유 아이콘 없음.

## DoD

- [ ] D1 [DB] 판 0040 뒤 `PUT /v1/posts/:id/save` 는 열린 게시물에 201 `saved`, 다시 부르면 200 `already` 이고 줄은 하나다. 내 게시물도 201 이다. 작성자가 나만 보기, 정지, 삭제 신청이거나, 어느 쪽이든 차단이거나, 「팔로워만」 게시물을 팔로우하지 않은 사람이 부르거나, 신고로 숨긴 게시물이면 404 `not_found` 이고 줄이 생기지 않는다. `DELETE` 는 닫힌 게시물이어도 내 줄을 지우고 204 다.
- [ ] D2 [DB] `GET /v1/me/saved-posts` 는 저장한 시각의 최근 순이고, 30장을 넘으면 `nextCursor` 로 이어지며 두 쪽 사이에 빠지거나 겹친 게시물이 없다. 저장 뒤 작성자가 나만 보기로 바꾸거나, 보는 사람이 차단하거나, 게시물이 신고로 숨겨지거나, 보는 사람이 「이 게시물 숨기기」 를 누르면 그 게시물은 목록과 `total` 에서 빠진다. 작성자가 다시 전체 공개로 바꾸면 돌아온다.
- [ ] D3 [DB] `GET /v1/me/liked-posts` 는 좋아요를 누른 시각의 최근 순이고 D2 의 닫힘 조건을 똑같이 따른다. 남이 누른 좋아요와 저장은 내 목록에 없다.
- [ ] D4 [DB] 피드, 상세, 남의 프로필 게시물, 탐색, 검색 카드에 `saved`, `saveCount` 가 붙는다. `saveCount` 는 활성 계정의 저장만 센다. 남이 저장한 게시물도 내 `saved` 는 거짓이다.
- [ ] D5 [DB] 차단 줄이 생기면(공유 링크 `nuno_block`, 프로필 `nuno_block_user` 모두) 두 사람이 서로의 게시물에 둔 저장 줄이 0건이 되고, 차단을 풀어도 0건이다. 저장한 계정을 삭제 확정하거나 게시물을 지우면 `post_saves` 에 그 줄이 0건이다. `deletion.db.test.ts` 의 외래 키 목록 시험이 새 두 키를 CASCADE 로 확인한다.
- [ ] D6 [DB] 출시 DB 꼴(`test:db` 의 dev-grants 없는 DB)에서 `nuno_api` 가 `post_saves` 를 SELECT, INSERT 하면 권한 오류이고, 새 함수 가운데 `nuno_api` 에 준 다섯은 부를 수 있다.
- [ ] D7 [명령] 피드 스위치(`feed_posts`)가 꺼진 동안 저장, 저장 목록, 좋아요 목록 주소는 503 `switch_off` 이고 해제 주소는 204 다. `profile_follow` 나 `lookbook_visibility` 가 꺼져도 같다.
- [ ] D8 [웹화면] e2e 가 출시 범위를 `first` 로 주면 마이에 「게시물 저장」 줄이 없고 「내 트윈」, 「내 룩북」, 「내 공유 링크」 세 줄 그대로다. `/saved-posts` 를 직접 열면 「지금은 게시물 저장을 볼 수 없어요」 다. 범위를 `second` 로 두고 `feed_posts` 를 꺼짐으로 주어도 같다.
- [ ] D9 [웹화면] 홈 「추천」 피드 카드 하트 오른쪽에 북마크가 있다. 누르면 채운 북마크와 「게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요」 가 뜨고, 새로고침 뒤에도 채워져 있다. 다시 누르면 빈 북마크와 「게시물 저장을 취소했어요」 다. 탐색 「추천」 게시물 카드, 탐색 「코디」 「크게 보기」 카드, 탐색 검색 「코디」 결과 카드에도 같은 북마크가 있고, 탐색 「코디」 격자 보기에는 없다. T19 `wf-03` 과 비교한다.
- [ ] D10 [웹화면] 게시물 상세의 하트, 댓글 줄에서 댓글 수 오른쪽에 북마크와 저장 수가 있다. 누르면 채운 북마크, 수 1 오름, 저장 알림이다. 다시 누르면 빈 북마크, 수 1 내림, 취소 알림이다. 상세에서 저장한 게시물로 홈에 돌아오면 그 카드 북마크도 채워져 있다. `wf-06`, `wf-07` 과 비교한다.
- [ ] D11 [웹화면] e2e 가 저장 주소에 500 을 주면 북마크가 누르기 전으로 돌아오고 「게시물을 저장하지 못했어요. 다시 시도해 주세요」 가 뜬다. 저장 알림은 뜨지 않는다.
- [ ] D12 [웹화면] 2차 출시 범위 마이의 「내 룩북」 과 「내 공유 링크」 사이에 「게시물 저장」 과 「N개」 가 보이고, N 은 저장한 게시물 수다. 줄을 누르면 머리 줄 「저장」 과 탭 「좋아요 N」, 「저장 N」, 「입혀 본 코디 N」 이 「좋아요」 가 켜진 채 열린다. 마이에 게시물, 팔로워, 팔로잉 수와 게시물 격자는 없다. `wf-01` 과 비교한다(칩 줄 없음은 결정 6).
- [ ] D13 [웹화면] 「좋아요」 탭은 내가 좋아요한 게시물이 누른 최근 순으로 3열 사진 격자이고, 「저장」 탭은 저장한 게시물이 저장한 최근 순이다. 칸을 누르면 그 게시물 상세가 열린다. 상세에서 북마크를 끄고 뒤로 오면 「저장」 탭에서 그 칸이 빠지고 수가 1 내린다. `wf-02` 와 비교한다.
- [ ] D14 [웹화면] 저장한 것과 좋아요한 것이 없는 계정의 두 탭은 「아직 없어요」 다. 최근 입혀 본 코디가 없는 계정의 「입혀 본 코디」 탭은 「「입혀 보기」로 입힌 코디가 여기에 모여요」 다. `wf-04`, `wf-05` 와 비교한다.
- [ ] D15 [웹화면] 피팅룸 「코디」 에서 옷을 두 번 바꿔 입은 뒤 「입혀 본 코디」 탭을 열면 코디 옷 시트의 「최근 입혀 본 코디」 와 같은 칸이 같은 순서로 보이고, 칸마다 트윈 사진(또는 옷 그림)과 코디 이름이 있다. 둘째 칸을 누르면 「코디」 무대에 그 코디가 입혀지고 「입혀 본 코디를 다시 담았어요」 와 「되돌리기」 가 뜬다. 「되돌리기」 를 누르면 누르기 전 코디로 돌아간다. `wf-03` 과 비교한다.
- [ ] D16 [웹화면] 계정 A 가 계정 B 의 게시물을 저장한 뒤, B 가 설정에서 「나만 보기」 로 바꾸면 A 의 「저장」 탭에서 그 칸이 빠진다. B 를 다시 「전체 공개」 로 두고 A 가 B 프로필 「⋯」 에서 차단하면 그 칸이 빠지고, 차단을 풀어도 돌아오지 않는다. A 가 남의 게시물 「더 보기」 에서 「이 게시물 신고하기」 를 바로 숨기는 사유로 보내면 그 칸이 빠진다.
- [ ] D17 [웹화면] 19세 미만 생년월일로 가입한 계정 E(나만 보기)의 게시물은 A 의 피드에 없고, A 가 `/post/<E 의 게시물 ID>` 를 직접 열면 「볼 수 없는 게시물이에요」 라 북마크가 없다. E 는 자기 게시물과 남의 열린 게시물을 저장할 수 있고 E 의 「저장」 탭에 보인다.
- [ ] D18 [명령] `packages/feed` 단위 시험: 북마크 바꾸기(켜기, 끄기, 수 0 에서 끄기), 탭 글자(수 없음, 0, 12, 1,234), 알림과 빈 상태 문구. `pnpm verify:fast` 통과.
- [ ] D19 [iOS] 아이폰 시뮬레이터에서 피드 카드 북마크를 누르면 채워지고 알림이 뜨며, 마이 「게시물 저장」 에서 연 「저장」 화면의 세 탭을 손가락으로 눌러 바꿀 수 있다.
- [ ] D20 [명령] 새 `e2e/post-saves.spec.ts` 와 이웃 e2e(`feed-posts`, `wishlist-likes`, `explore`, `profile-follow`, `blocks`, `reports`, `tabs`, `release-flow`, `release-attacks`, `account-deletion`, `coordi`, `coordi-v27`, `coordi-ux6`, `home-reco`, `challenge`) 로컬 통과, `pnpm test:db` 전체 통과(0038, 0039 자리표시 판을 커밋하지 않고 둔 채), PR CI `verify` 는 앞 번호 판이 main 에 없어 「판 번호가 이어지지 않는다」 로만 실패한다.

## 바꿀 파일과 새 파일

- 서버
  - 새 `apps/api/db/migrations/0040_post_saves.sql`(표, 함수 다섯, 트리거, 권한).
  - 새 `apps/api/src/feed/save-routes.ts`, `apps/api/src/feed/save.db.test.ts`(2052년).
  - `apps/api/src/feed/likes.ts`(`withPostSaves`, `withPostStates`), `feed-routes.ts`, `explore/explore-routes.ts`(부르는 줄 바꾸기), `app.ts`(라우트 잇기).
  - `apps/api/src/account/deletion.db.test.ts`(외래 키 목록), `apps/api/src/db/*` 출시 DB 꼴 권한 확인(`test:db` 마지막 단계 스크립트).
  - `apps/api/AGENTS.md` 배정 줄(「W4E 게시물 저장(`feed/save.db.test.ts`)은 2052년이다」).
- 앱 공통
  - 새 `packages/feed/src/domain/saves.ts`, `saves.test.ts`, `packages/feed/src/domain/index.ts`, `packages/feed/src/index.ts`.
  - `apps/mobile/src/composition/feed.ts`.
  - `GLOSSARY.md`: 「게시물 저장」(`postSave`, `post_saves`), 「저장」 화면(`SavedPostsScreen`, `saved-posts`), 「입혀 본 코디」 탭(`recents`), 북마크(`BookmarkButton`).
- 앱 화면
  - 새 `apps/mobile/app/saved-posts.tsx`, `apps/mobile/src/ui/bookmark-button.tsx`, `apps/mobile/src/ui/use-post-save.ts`, `apps/mobile/src/ui/recent-outfit-picture.tsx`.
  - `apps/mobile/src/ui/feed-card.tsx`, `apps/mobile/app/post/[postId].tsx`(counts 줄만), `apps/mobile/app/(tabs)/my.tsx`, `apps/mobile/src/ui/line-icon.tsx`(`BookmarkIcon`), `apps/mobile/src/ui/coordi-garment-sheet.tsx`(그림 고르기를 새 파일로 옮김), `apps/mobile/app/_layout.tsx`(라우트 등록이 필요하면).
- e2e: 새 `e2e/post-saves.spec.ts`. 시드가 필요하면 `e2e/server-looks.ts`, `e2e/social-accounts.ts` 의 기존 도우미를 쓴다.

## subtask 순서

- W4E-1 서버: 판 0040, 주소, 카드 `saved`/`saveCount`, DB 시험, 출시 DB 꼴 (D1~D7). 판, 라우트, 시험이 한 묶음이라 300줄을 넘어도 나누지 않고 PR 본문에 까닭을 쓴다.
- W4E-2 앱 공통: `packages/feed` `saves.ts` 와 시험, composition, GLOSSARY (D18).
- W4E-3 앱 화면: 북마크 단추와 카드, 상세, 「저장」 화면, 마이 줄, 「입혀 본 코디」 탭 (D8~D17).
- 마감: e2e 전부, 시뮬레이터 확인, 판정 (D19, D20).
- 세 subtask 를 한 PR 로 낸다. 서버 주소 없이는 화면을 시험할 수 없어서다.

## 화면 테스트 시나리오

- 준비: 이 worktree 포트로 e2e 서버를 띄운다(`COMPOSE_PROJECT_NAME=nuno-w4e`, `NUNO_E2E_PORT=8881`, `NUNO_E2E_API_PORT=9581`, `NUNO_DB_PORT=54781`, `NUNO_TEST_DB_PORT=54782`, `NUNO_TEST_RESTORE_PORT=54783`, `NUNO_TEST_S3_PORT=39381`, `COMPOSE_FILE` 은 지시의 두 파일). 개발 서버 포트 8787, 54329, 8090 은 쓰지 않는다. 8881 이 쓰이면 다른 빈 포트를 고른다.
  - 로컬 `test:db` 는 `0038_placeholder.sql`, `0039_placeholder.sql`(빈 판)을 두고 돌리고 커밋하지 않는다.
  - 시험 계정: B(성인, 전체 공개, 게시물 셋, 하나는 「팔로워만」), C(성인, 전체 공개, 게시물 하나), E(19세 미만, 나만 보기, 게시물 하나). A 로 로그인해 돈다.
- D8: e2e 가 범위 `first` → 마이 세 줄 → `/saved-posts` 직접 열기 → 닫힘 글. 범위 `second`, `feed_posts` 꺼짐으로 한 번 더.
- D9: 홈 「추천」 B 카드 북마크 → 채움과 알림 → 새로고침 → 그대로 → 다시 눌러 취소. 탐색 「추천」, 탐색 「코디」 「크게 보기」 와 「격자 보기」, 탐색 검색 「코디」 결과를 차례로 본다.
- D10: B 게시물 상세 → 북마크와 수 → 누르기 → 수 +1, 알림 → 다시 → 수 -1 → 다시 저장해 두고 홈으로 → 카드 채움.
- D11: e2e 가 `PUT /v1/posts/*/save` 에 500 → C 카드 북마크 → 되돌림과 실패 알림.
- D12: 마이 → 「게시물 저장 N개」 → 「저장」 화면, 세 탭과 수 → 마이에 수와 격자가 없는지 본다.
- D13: A 가 B 게시물 둘에 좋아요, 셋에 저장(순서를 섞는다) → 두 탭 순서 → 칸 → 상세 → 북마크 끄기 → 뒤로 → 칸과 수.
- D14: 새 계정 F 로 「저장」 화면 세 탭 빈 글.
- D15: 피팅룸 「코디」 에서 옷 두 번 바꾸기 → 코디 옷 시트 「최근 입혀 본 코디」 확인 → 「저장」 화면 「입혀 본 코디」 → 같은 칸 → 둘째 칸 → 무대와 알림 → 「되돌리기」.
- D16: A 가 B 게시물 저장 → B 로 로그인해 「나만 보기」 → A 「저장」 탭 → B 「전체 공개」 → A 가 B 차단 → 탭 → 차단 해제 → 탭. C 게시물 저장 → 바로 숨기는 사유로 신고 → 탭.
- D17: A 피드에 E 게시물 없음 → `/post/<E 게시물>` → 닫힘 글. E 로 로그인해 자기 게시물과 B 게시물 저장 → E 의 「저장」 탭.
- D19: 시뮬레이터에서 피드 카드 북마크, 마이 「게시물 저장」, 탭 바꾸기.
- 매 항목 스크린숏을 `docs/plans/evidence/W4E/` 에 두고 Read 로 열어 `wf/` 와 T19 `wf-03`, `wf-05` 와 비교해 판정한다. 콘솔과 네트워크 오류도 본다.
- e2e 가 덮어쓴 다른 Task 증거 그림은 `git checkout` 으로 되돌린다. 추적되지 않던 증거 png 는 지우지도 커밋하지도 않는다.

## 위험과 되돌리는 법

- 위험 1. 게시물 상세 파일을 묶음 D 가 함께 고친다(「옷장에 담기」 호출 한 줄). 이 묶음은 `counts` 줄과 import 만 고친다. 먼저 머지된 쪽을 받아 다시 맞춘다. 충돌이 나도 서로 다른 줄이다.
- 위험 2. 판 번호 0038, 0039 가 main 에 아직 없어 PR CI 가 「판 번호가 이어지지 않는다」 로 실패한다(지시가 정상이라 했다). 앞 묶음이 머지되면 main 을 받아 다시 돌린다. 판을 다시 매기지 않는다.
- 위험 3. 묶음 B(알림)와 C(게시물, 탐색 판 0039 의 `nuno_explore_posts` 다시 만들기)가 카드 함수를 고칠 수 있다. 이 묶음은 SQL 카드 함수를 고치지 않고 앱 서버의 `withPostStates` 한 곳에서 저장 상태를 붙이므로 겹치지 않는다. C 가 `explore-routes.ts` 의 부르는 줄을 고치면 머지 때 한 줄을 다시 맞춘다.
- 위험 4. 「입혀 본 코디」 칸 그림을 옮기면서 코디 옷 시트 모양이 바뀔 수 있다. 함수만 옮기고 스타일은 그대로 둔다. `coordi*` e2e 로 확인한다.
- 위험 5. 카드마다 저장 상태 질의가 하나 늘어난다. 좋아요와 같은 꼴(게시물 ID 배열 한 번)이라 쪽마다 질의 하나다.
- 되돌리기: 화면은 `canUseFeed()` 뒤에 있어 `feed_posts` 를 끄면(`pnpm --filter api ops switch feed_posts off --reason …`) 북마크와 「저장」 화면이 함께 닫힌다. 판 0040 은 새 표와 함수만 더해 앞 판을 바꾸지 않는다.

## 리뷰 반영

- 결정 4, D7 의 해제 주소: 좋아요 주소(`like-routes.ts` 의 `unlike`)와 맞춰 피드 스위치가 꺼지면 `DELETE /v1/posts/:id/save` 도 503 `switch_off` 다. D7 은 「저장, 해제, 저장 목록, 좋아요 목록 주소는 503 `switch_off`」 로 읽는다.
- 피드 카드: `footerAccessory` prop 과 주석은 지우지 않는다. 묶음 C 가 지운다. 이 묶음은 `LikeButton` 옆에 `BookmarkButton` 만 더한다.
- 「입혀 본 코디」 칸 그림: `coordi-garment-sheet.tsx` 를 고치지 않는다. 새 `src/ui/recent-outfit-picture.tsx` 가 `lookPhotoOf` 와 옷 그림 넷을 직접 그린다(묶음 D 와 겹치지 않게).
- 「입혀 본 코디」 칸 누르기: `tryOnPublicLook` 처럼 `showTwinOnStage(null)` 뒤 `changeOutfit(그 코디, { on: 대표 트윈 })` 이다. 목록도 `loadCoordi(대표 트윈)` 으로 읽는다. null 이면 이미 그 코디를 입은 것이라 알림 없이 「코디」 로 간다.
- 칸 이름과 옷 그림 재료: 「저장」 화면이 `loadClosetImages("mine")` 와 `buildCatalog` 로 지도를 만들고 `outfitTitle(outfit, shortName)` 을 쓴다. 코디 옷 시트와 같은 이름이다.
- GLOSSARY: 「이 게시물 숨기기」 줄을 「내 피드, 탐색, 「저장」 화면의 「좋아요」, 「저장」 탭에서 뺀다」 로 고친다(결정 3).
- 출시 DB 꼴 권한 확인은 `scripts/test-db.mjs` 의 찜과 좋아요 목록 옆에 저장 목록을 더한다. 묶음 B, C 도 같은 파일을 고친다(위험 6).
- `total` 은 커서 조건 없이 센다. D2 에 「둘째 쪽 `total` 도 첫 쪽과 같다」 를 더한다.
- 0040 에 좋아요 목록 색인 `post_likes_recent (user_id, created_at DESC, post_id DESC)` 를 둔다.
- `app/_layout.tsx` 의 `OVERLAY_SCREENS` 에 `saved-posts` 를 꼭 넣는다.
- e2e 이웃에 `outfit-adjust`, `share-links`, `account-switch` 를 더한다. 새 `post-saves.spec.ts` 는 기본 기능(차단, 공개 범위, 19세 미만, 신고)을 보므로 `e2e/ci-specs.txt` 에 넣는다.
- `useSave` 는 `toastOffset` 을 받는다. 상세는 아래 고정 줄 위로 알림을 띄운다.
- 북마크 접근 이름은 하트와 같은 규칙이다: 「<제목> 게시물 저장」(상세는 「게시물 저장 N」)으로 고정하고 상태는 `aria-pressed` 로만 알린다.
- 마이 「게시물 저장 N개」 의 수는 `GET /v1/me/saved-posts?limit=1` 로 카드 한 장과 `total` 만 받는다.
- `apps/api/AGENTS.md` 에 「`post_saves` 는 표 권한이 없고 함수로만 닿는다」 한 줄과 해 배정 줄을 둔다.
- 위험 항목에 더한다: `app/post/[postId].tsx`(묶음 C 도 한 줄), `packages/feed` 공개 면(묶음 A), `line-icon.tsx`(묶음 A), `composition/feed.ts` 와 `feed-routes.ts`(묶음 C), `deletion.db.test.ts` 외래 키 목록과 `apps/api/AGENTS.md`(묶음 B, C). 모두 이름이나 줄을 더하는 변경이라 머지 때 두 쪽을 함께 남긴다.

## 구현 중 바뀐 것

- 두 목록 주소에 `limit`(1~30, 없으면 30)을 더했다. 꼴이 틀리면 400 `invalid_limit` 이다. 마이 「게시물 저장 N개」 가 `limit=1` 로 부른다.
- 정지 계정의 저장 요청은 세션 확인(`requireUser`)에서 먼저 401 이다. 저장 함수의 `account_inactive` 는 DB 시험이 함수를 직접 불러 확인한다.
- 「입혀 본 코디」 잇기는 `composition/outfit.ts` 끝에 `loadTriedOutfits`, `rewearTriedOutfit` 두 함수로 두었다. 끝에 더한 줄이라 다른 묶음과 겹쳐도 두 쪽을 함께 남기면 된다.
- 북마크 그림은 그림 라이브러리가 없어 다른 선 아이콘처럼 View 로 그린다(띠와 V 홈 삼각형, 선 띠는 안쪽을 바탕색으로 덮는다).
- 상세의 저장 수 글자는 댓글 수와 같은 15/600 이다.
- 「입혀 본 코디」 칸 접근 이름은 「<코디 이름> 코디 입히기」 다.
- e2e D16 은 이 휴대폰의 로그인을 작성자 계정으로 바꿔 설정 「공개 범위」 시트에서 「나만 보기」, 「전체 공개」 를 누른다. 차단과 신고도 화면으로 눌렀다.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | `save.db.test.ts` 「게시물 저장」 넷(201, 200, 404 일곱 경우, 닫힌 뒤 해제, 정지 계정) |
| D2 | 통과 | `save.db.test.ts` 32장 두 쪽(둘째 쪽 `total` 32), 닫힘 넷과 다시 공개 |
| D3 | 통과 | `save.db.test.ts` 「좋아요」 탭 순서와 차단, 남의 줄 없음 |
| D4 | 통과 | `save.db.test.ts` 피드, 탐색 둘, 남의 프로필, 저장 목록 카드와 상세의 `saveCount` 2(정지 계정 뺌) |
| D5 | 통과 | `save.db.test.ts` 프로필, 공유 링크 차단, 삭제 확정, 게시물 지우기, `deletion.db.test.ts` 외래 키 목록 |
| D6 | 통과 | `pnpm test:db` 출시 DB 꼴 「찜, 좋아요, 게시물 저장 함수는 부르고 … 권한 오류: 확인」 |
| D7 | 통과 | `save.db.test.ts` 스위치 셋 각각 꺼짐에 주소 넷 503(리뷰 반영으로 해제도 503) |
| D8 | 통과 | `D8-1-first-scope-my.png`, `D8-2-first-scope-closed.png`, `D8-3-feed-off-closed.png` |
| D9 | 통과 | `D9-1`~`D9-6`. 홈 「추천」 카드로 저장, 새로고침, 취소를 본다. T19 `wf-03` 과 같이 하트 오른쪽 북마크, 격자 보기에는 없음 |
| D10 | 통과 | `D10-1-detail-saved.png`, `D10-2-detail-unsaved.png`, `D10-3-home-card-filled.png`. `wf-06`, `wf-07` 과 줄 순서 같음, 공유 아이콘 없음(결정 11) |
| D11 | 통과 | `D11-1-save-failed.png` |
| D12 | 통과 | `D12-1-my-row.png`, `D12-2-saved-liked.png`. `wf-01` 과 머리 줄, 탭, 3열 격자 같음, 칩 줄 없음(결정 6) |
| D13 | 통과 | `D13-1-saved-saved.png`, `D13-2-saved-after-unsave.png`. `wf-02` 와 비교 |
| D14 | 통과 | `D14-1`~`D14-3`. `wf-04`, `wf-05` 와 빈 글 같음 |
| D15 | 통과 | `D15-1-tried-tab.png`, `D15-2-reworn-notice.png`, `D15-3-undone.png`. `wf-03` 과 사진과 왼쪽 아래 이름 같음 |
| D16 | 통과 | 작성자가 설정 시트로 「나만 보기」 를 고른 뒤 `D16-1-author-private.png`, `D16-2-blocked-gone.png`, `D16-3-reported-gone.png` |
| D17 | 통과 | `D17-1-minor-closed.png`, `D17-2-minor-saved.png` |
| D18 | 통과 | `saves.test.ts` 4건, `pnpm verify:fast` 575건 통과 |
| D19 | 통과 | `EXPO_PUBLIC_DEV_SIGN_IN=1` Release 시뮬레이터 빌드(iPhone 17). 「추천」 카드 북마크가 하트 오른쪽에 있고 누르면 채워지며 알림이 뜬다(`D19-1`, `D19-2`). 마이 「게시물 저장」 에서 연 「저장」 의 세 탭을 눌러 바꿨고, 「저장 2」 격자 칸 사이 간격이 보인다(`D19-3`~`D19-5`) |
| D20 | 통과 | 새 e2e 와 이웃 18개 파일 101건 통과, `pnpm test:db` 434건 통과(0038, 0039 자리표시 판을 커밋하지 않고 둔 채). PR CI 는 앞 판 번호가 없어 실패할 수 있다 |
