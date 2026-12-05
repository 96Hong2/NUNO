# plan_W4B: 알림 목록의 소셜 알림(팔로우, 댓글, 게시물 좋아요)과 알림 칩, 얼굴 원, 안 읽음 점

> 작성 2026-12-06, 상태: 구현 완료, DoD 판정 끝
> 머지: 38d49bb (PR #157)

## 목표

누가 나를 팔로우하거나, 내 게시물에 댓글을 달거나, 내 게시물에 좋아요를 누르면 서버가 내 알림 줄을 쓴다(판 0038).
2차 출시 알림 목록은 와이어프레임 v34 `S35 알림` 처럼 칩 「좋아요」, 「댓글」, 「팔로우」 와 「모두 읽음」, 얼굴 원, 오른쪽 안 읽음 점을 보인다.
같은 게시물의 좋아요는 한 줄로 묶어 「지호님 외 12명이 회원님의 게시물을 좋아해요」 로 보인다.
차단한 사이, 나만 보기 계정, 신고로 숨긴 게시물과 댓글의 알림은 만들지 않거나 보이지 않는다.
모두 출시 범위 스위치(`release_scope_2`)와 피드 스위치(`nuno_feed_on`) 뒤에 둔다. 1차 출시 알림 목록은 바꾸지 않는다.

## 지시 원문

워크플로 작업 지시(2026-12-06)의 W4B 줄:
「묶음 W4B: 소셜 알림과 좋아요 알림. 남은 차이 조사 1장 「묶음 B」 네 항목 전부와 좋아요 알림. 팔로우, 댓글, 게시물 좋아요가 생길 때 서버가 받는 사람의 알림 줄을 쓴다(판 0038). 좋아요 알림은 같은 게시물에 여러 명이면 한 줄로 묶어 「지호님 외 12명이 회원님의 게시물을 좋아해요」 처럼 보인다. 칩 「좋아요」, 「댓글」, 「팔로우」(다시 누르면 해제), 얼굴 원(이름 첫 글자, 시스템 알림은 빈 원), 안 읽음 점과 「모두 읽음」 자리. 줄을 누르면 프로필이나 게시물 상세가 열린다. 차단한 사이, 비공개(나만 보기) 계정, 신고로 숨긴 게시물과 댓글의 알림은 만들지 않거나 보이지 않게 한다. 자기 글에 자기가 한 행동은 알림을 만들지 않는다. 알림 기능 스위치가 필요하면 feed_posts 스위치에 묶는다.」

기획자 결정(12/6): 좋아요 알림을 넣는다(여러 명은 「지호님 외 12명」 처럼 묶음).

남은 차이 조사 v2 「묶음 B. 알림 목록의 소셜 알림」 네 항목:
1. 알림 목록에 소셜 알림 줄을 더한다. 「하루님이 회원님을 팔로우해요」, 「민지님이 댓글을 남겼어요」. 줄을 누르면 그 프로필이나 게시물이 열린다. 출처: 홈 9, 소셜 A2.
2. 알림 종류 칩 「좋아요」, 「댓글」, 「팔로우」 를 더한다. 같은 칩을 다시 누르면 해제된다. 「제안」 칩은 넣지 않는다. 출처: 홈 10, 소셜 A2.
3. 알림 줄 왼쪽에 얼굴 원을 둔다. 소셜 알림은 보낸 사람의 이름 첫 글자 원, 시스템 알림은 빈 원이다. 얼굴 사진은 앱 정책(B1)대로 쓰지 않는다. 출처: 홈 11.
4. 안 읽음 점을 줄 오른쪽 체리색으로 옮기고, 「모두 읽음」 을 칩 줄 오른쪽에 늘 보이게 옮긴다. 출처: 홈 13.

## 기준 문서

- 와이어프레임 v34 `NUNO 모바일 와이어프레임 v34.html` 의 `S35 알림`(2567~2570줄 화면 틀, 5929~5933줄 `notif` 동작, 3628~3637줄 `NOTI` 견본).
  v34 빌드 원본 `layer34.js` 는 알림 화면을 덮지 않는다. 그래서 v34 화면은 위 본문 그대로다.
  `shots34/` 에는 알림 화면 그림이 없다. 구현 첫 단계에서 빌드 원본 `cap.mjs` 로 찍어 `docs/plans/evidence/W4B/wf/wf-01-notif.png` 에 둔다.
- 남은 차이 조사 v2 1장 묶음 B, 2장 기획 질문 2(좋아요 알림).
- PRD v12: 알림 목록은 홈 종 버튼으로 열고 완성 룩 완료와 환불 알림을 보인다(501, 2251~2254줄). 소셜 알림 문장은 PRD 에 없고 와이어프레임이 출처다.
- plan_T21 결정 10(좋아요 알림을 넣지 않음)은 기획자 결정 12/6 으로 뒤집혔다. plan_T19 결정 16 이 T21 로 넘긴 소셜 알림을 이 묶음이 맡는다.

## 착수 실측

- 서버 판은 main 에 0037(`0037_weekly_challenges.sql`)까지 있다. 이 묶음은 0038 을 쓴다. 기기 판은 쓰지 않는다(결정 9).
- 지금 알림 목록은 표가 없다. `apps/api/src/generation/notification-routes.ts` 의 `GET /v1/notifications` 가 그 사용자의 끝난 생성 작업으로 30일(`NOTIFICATION_DAYS`), 50줄(`NOTIFICATION_LIMIT`)을 만든다. 종류는 `look_ready`, `refund_gold`, `refund_trial` 셋이다.
- 읽음 표시는 기기 표 `notification_reads(notification_id TEXT, finished_at, read_at)` 에 둔다(`packages/generation` 의 `notification-read-store.ts`). `INSERT OR IGNORE` 라 같은 ID 는 한 번 읽으면 계속 읽음이다. 30일 밖으로 나간 줄은 `pruneNotificationReads` 가 지운다.
- 앱 `apps/mobile/app/notifications.tsx`: 머리 「알림」, 머리 오른쪽 「모두 읽음」(읽지 않은 것이 없으면 회색, 목록이 비면 없음), 줄 왼쪽 빨간 점(`#E5484D`, `testID="unread-dot"`), 굵은 글(읽으면 회색), 시각. 빈 글 `NOTIFICATIONS_EMPTY` 「새 알림이 오면 여기에 보여요」.
- 홈 종 점은 `composition/notifications.ts` 의 `hasUnreadNotifications` 다(`app/(tabs)/home.tsx` 223줄).
- 팔로우: 판 0032 `follows(follower_id, followee_id, created_at)`, `nuno_follow` 는 자기 자신을 `self` 로 막고, 주인 프로필이 닫혔으면 `not_found` 다. 끊기는 `nuno_unfollow` 가 줄을 지운다.
- 차단: 판 0032 트리거 `blocks_drop_follows`, 판 0036 트리거 `blocks_drop_likes` 가 두 사람 사이 팔로우와 좋아요를 지운다. 댓글은 지우지 않는다. 두 트리거 모두 `nuno_follow_pair_lock` 을 먼저 잡는다.
- 댓글: 판 0034 `post_comments(id, post_id, user_id, body, created_at, hidden_at, hidden_reason in ('report','owner'))`. `nuno_add_comment` 는 남의 게시물에 쓰는 나만 보기 계정을 `account_private` 로 막는다. 게시물이나 댓글이 지워지면 CASCADE 다.
- 게시물 좋아요: 판 0036 `post_likes(user_id, post_id, created_at)`. `nuno_like_post` 는 내 게시물에도 누를 수 있고, 계정 공개 범위는 보지 않는다. 그래서 나만 보기 계정도 좋아요를 누른다. 끄기는 `nuno_unlike_post` 가 줄을 지운다.
- 열림 판정 함수: `nuno_social_row_visible(user, viewer)`(활성, 전체 공개, 차단 없음, 자기 자신은 참), `nuno_post_visible(post, viewer)`(피드 스위치, 게시물과 결과 숨김, 결과 삭제, 공개 범위, 작성자 자신은 참).
- 피드 스위치: `nuno_feed_on()` 은 `feed_posts`, `profile_follow`, `lookbook_visibility` 셋이 모두 켜져야 참이다. 앱은 `composition/account.ts` 의 `canUseFeed()`(로그인, `release_scope_2`, 세 스위치)로 같은 판정을 한다.
- 19세 미만 보호: 19세 미만 기본값은 나만 보기다(판 0032 주석). 나만 보기 계정은 `nuno_social_row_visible` 이 거짓이라 남의 목록에 나오지 않는다.
- 이름 없는 사용자는 앱이 `UNNAMED_USER` 로 보인다(`composition/social.ts`).
- 갈 곳: 프로필 `/user/[userId]`, 게시물 상세 `/post/[postId]`(`app/post/[postId].tsx`). 게시물 상세는 열리지 않는 게시물에 빈 상태를 보인다.
- 계정 삭제 확정은 판 7 까지 표만 지운다. 새 표의 `users` 외래 키는 CASCADE 를 달고, `account/deletion.db.test.ts` 의 외래 키 목록(1138줄 근처)에 직접 더한다.
- e2e DB 는 `scripts/e2e-api.mjs` 가 `release_scope_2`, `feed_posts`, `profile_follow`, `lookbook_visibility` 를 켠다. 그래서 기존 `e2e/notifications.spec.ts` 는 로그인한 시험에서 새 2차 화면을 보게 된다. 가입 전 시험(D12)은 `canUseFeed()` 가 거짓이라 1차 화면 그대로다.
- DB 시험 해 배정은 `apps/api/AGENTS.md` 98~122줄이다. 2049(T23)까지 찼다. 이 묶음은 2050 을 쓴다.

## 와이어프레임 v34 화면 구성과 문구 (`S35 알림`)

1. 머리 줄: 뒤로 가기, 제목 「알림」. 머리 오른쪽에는 아무것도 없다.
2. 칩 줄(왼쪽 16, 오른쪽 12 여백): 칩 「좋아요」, 「댓글」, 「팔로우」(와이어프레임의 넷째 「제안」 은 넣지 않는다). 칩은 높이 34, 모서리 8, 13 굵게. 고른 칩은 먹색 바탕에 흰 글, 아니면 카드색 바탕. 같은 칩을 다시 누르면 해제(전체 보기).
3. 칩 줄 오른쪽 끝 「모두 읽음」: 테두리 없는 13 회색(`--sub`) 글자 단추.
4. 알림 줄(위아래 12, 좌우 16, 아래 1px 선):
   - 왼쪽 42 원. 소셜 알림은 보낸 사람 이름 첫 글자(15 굵게, 카드색 바탕). 와이어프레임은 얼굴 사진이지만 앱 정책 B1 대로 첫 글자다. 시스템 알림(완성 룩, 환불)은 빈 원이다.
   - 가운데 글 14, 줄 높이 1.45. 아래 시각 12 회색.
   - 오른쪽 안 읽음 점 8, 체리색 `--acc` `#B8233F`.
5. 빈 글 「새 알림이 오면 여기에 보여요」.
6. 견본 문장: 「하루님이 회원님을 팔로우해요」, 「민지님이 댓글을 남겼어요. 니트 정보가 궁금하대요」, 「리아님이 회원님의 룩북을 좋아해요」, 「지호님 외 12명이 회원님의 룩북을 좋아해요」.
   앱은 좋아요 대상이 게시물이라 「룩북」 을 「게시물」 로 쓴다(기획자 결정 12/6 의 문장). 댓글 뒤 요약 문장은 쓰지 않는다(결정 6).
7. 누르면: 좋아요, 댓글은 게시물 상세, 팔로우는 그 사람 프로필. 누른 줄은 읽음이 된다.

## 결정과 버린 안

- 결정 1. 서버 알림 표 `social_notifications` 를 판 0038 에 둔다.
  - 칸: `id uuid`, `recipient_id`(받는 사람), `actor_id`(한 사람), `kind in ('follow','comment','like')`, `post_id`, `comment_id`, `created_at`.
  - `recipient_id`, `actor_id` 는 `users` CASCADE(계정 삭제 확정이 함께 지운다). `post_id` 는 `posts` CASCADE, `comment_id` 는 `post_comments` CASCADE.
  - 꼴 검사: follow 는 `post_id`, `comment_id` 가 비고, comment 는 둘 다 차고, like 는 `post_id` 만 찬다. `recipient_id <> actor_id`.
  - `nuno_api` 에는 표 권한이 없다. 읽기 함수로만 닿는다.
  - 버린 안: 표 없이 `follows`, `post_likes`, `post_comments` 를 읽을 때 엮기. 지금 생성 알림과 같은 방식이라 단순하지만, 지시가 「서버가 알림 줄을 쓴다」 로 정했고 알림 종류가 늘 때 한 표에서 읽는 편이 쿼리가 덜 갈라진다.
- 결정 2. 알림 줄은 트리거가 쓴다. 기존 판의 함수(`nuno_follow`, `nuno_add_comment`, `nuno_like_post`)는 고치지 않는다.
  - `follows` AFTER INSERT: 받는 사람은 `followee_id`.
  - `post_comments` AFTER INSERT: 받는 사람은 게시물 작성자.
  - `post_likes` AFTER INSERT: 받는 사람은 게시물 작성자.
  - 셋 다 한 사람과 받는 사람이 같으면 쓰지 않는다(자기 글에 자기가 한 행동).
  - 셋 다 한 사람의 `profile_visibility` 가 `public` 이 아니거나 `status` 가 `active` 가 아니면 쓰지 않는다. 나만 보기 계정의 좋아요가 나중에 공개로 바꿀 때 뒤늦게 나타나지 않게 한다.
  - 버린 안: 세 함수를 `CREATE OR REPLACE` 로 다시 쓰기. 머지된 함수 본문을 옮겨 적어야 해서 틀릴 자리가 크다.
- 결정 3. 되돌린 행동의 알림은 지운다.
  - `follows` AFTER DELETE 는 그 쌍의 follow 알림을, `post_likes` AFTER DELETE 는 그 사람과 게시물의 like 알림을 지운다.
  - 댓글과 게시물 삭제는 외래 키 CASCADE 가 지운다.
  - 차단은 기존 트리거가 팔로우와 좋아요를 지우므로 위 DELETE 트리거가 따라 지운다. 댓글 알림은 새 트리거 `blocks_drop_notifications`(blocks AFTER INSERT, `nuno_follow_pair_lock` 먼저)가 두 사람 사이 알림을 모두 지운다. 그래서 차단을 풀어도 되살아나지 않는다.
- 결정 4. 읽을 때 한 번 더 거른다(`nuno_social_notifications`, SECURITY DEFINER, `nuno_api` 에 실행 권한).
  - 한 사람이 받는 사람에게 보여야 한다: `nuno_social_row_visible(actor, recipient)`. 나중에 나만 보기로 바꾼 계정, 정지, 삭제 신청, 차단을 거른다.
  - like, comment 는 게시물이 받는 사람에게 열려 있어야 한다: `nuno_post_visible(post, recipient)`. 신고로 숨긴 게시물, 숨기거나 지운 결과를 거른다.
  - comment 는 `hidden_at IS NULL` 이어야 한다. 신고로 숨긴 댓글과 작성자가 「숨기기」 한 댓글을 거른다.
  - 피드 스위치가 꺼지면 주소가 503 `switch_off` 다. 별도 알림 스위치는 만들지 않는다.
  - 기간과 상한은 생성 알림과 같은 30일, 50줄이다(묶은 좋아요 한 줄을 한 줄로 센다).
- 결정 5. 좋아요는 게시물마다 한 줄로 묶는다(서버 함수가 묶는다).
  - 그 게시물의 거른 좋아요 알림 가운데 가장 최근 줄의 한 사람 이름을 쓰고, 나머지 사람 수를 `othersCount` 로 준다.
  - 묶음의 ID 는 `like:<게시물 ID>:<가장 최근 알림 ID>` 다. 새 좋아요가 오면 ID 가 바뀌어 다시 읽지 않음이 된다. 시각은 가장 최근 줄의 시각이다.
  - 문구: 한 명 「리아님이 회원님의 게시물을 좋아해요」, 여럿 「지호님 외 12명이 회원님의 게시물을 좋아해요」.
- 결정 6. 문구(와이어프레임 낱말).
  - 팔로우 「<이름>님이 회원님을 팔로우해요」, 댓글 「<이름>님이 댓글을 남겼어요」.
  - 와이어프레임 댓글 줄의 「니트 정보가 궁금하대요」 는 댓글 요약이라 만들 길이 없어 쓰지 않는다. 댓글 원문도 알림에 넣지 않는다(신고 전 내용이 알림에 남지 않게).
  - 이름이 없으면 `UNNAMED_USER` 를 쓴다.
- 결정 7. 서버 주소는 `GET /v1/social-notifications` 로 따로 낸다. 자리는 `apps/api/src/social/notification-routes.ts`.
  - 응답 줄: `{ id, kind, actorId, actorName, othersCount, postId, createdAt }`.
  - 기존 `GET /v1/notifications` 는 고치지 않는다. 1차 출시 화면과 기존 DB 시험이 그대로다.
  - 버린 안: 기존 주소에 섞어 주기. 1차 앱이 모르는 종류를 받게 되고 `generation` 컨텍스트가 소셜 표를 읽게 된다.
- 결정 8. 앱 규칙은 `packages/social` 도메인 `notification.ts` 에 둔다: `SocialNotification` 꼴, `socialNotificationText`, `socialNotificationTarget`, 칩 목록 `NOTIFICATION_CHIPS`(`like` 「좋아요」, `comment` 「댓글」, `follow` 「팔로우」), `nameInitial`.
  - 두 목록을 합치는 일(시각 최근 순, 칩 거르기, 읽음 표시 붙이기)은 `apps/mobile/src/composition/notifications.ts` 가 한다. 컨텍스트끼리 직접 import 하지 않는다.
  - 칩을 고르면 소셜 알림 그 종류만 보인다. 생성 알림은 칩을 고르지 않았을 때만 보인다.
- 결정 9. 읽음 표시는 지금 기기 표를 그대로 쓴다. 소셜 알림 ID 는 서버 uuid(팔로우, 댓글)나 결정 5 의 묶음 ID 이고, `finished_at` 칸에 `createdAt` 을 넣는다. 기기 판을 새로 만들지 않는다.
- 결정 10. 2차 화면은 `canUseFeed()` 가 참일 때만 그린다. 거짓이면 지금 1차 화면을 한 줄도 바꾸지 않고 `/v1/social-notifications` 를 부르지 않는다.
  - 2차 화면에서 「모두 읽음」 은 칩 줄 오른쪽에 늘 보인다. 읽지 않은 알림이 없으면 눌리지 않는다(회색 그대로, 접근 속성 disabled). 목록이 비어도 보인다.
  - 2차 화면의 읽은 줄은 와이어프레임처럼 글 굵기와 색을 바꾸지 않는다. 읽음은 오른쪽 점으로만 보인다.
  - 소셜 목록을 읽지 못하면(망 오류, 503) 생성 알림만 보이고 알림 띠를 띄우지 않는다. 생성 목록을 읽지 못하면 지금처럼 「알림을 불러오지 못했어요」 다.
- 결정 11. 홈 종 점은 2차에서 소셜 알림의 안 읽음도 센다(`hasUnreadNotifications` 가 합친 목록을 본다).
- 결정 12. 푸시 알림은 만들지 않는다. 알림 목록 화면 안의 줄만이다.
- 결정 13. 기존 `e2e/notifications.spec.ts` 는 로그인한 2차 화면에서 돈다. 「모두 읽음」 이 칩 줄로 옮겨 가 이름이 그대로이고 `unread-dot` testID 를 오른쪽 점에 그대로 단다. 그래서 단언 대부분이 그대로다. 로그인한 빈 목록에서 「모두 읽음」 이 없다는 단언이 있으면 결정 10 에 맞게 「보이고 눌리지 않는다」 로 고친다.

## DoD

- [ ] D1 [DB] 판 0038 뒤 A 가 B 를 팔로우하면 `GET /v1/social-notifications`(B 로)에 kind `follow`, `actorId` A, `actorName` A 닉네임 한 줄이 온다. A 가 끊으면 0줄이고, 다시 팔로우하면 1줄이다. 전체 공개 계정 E 가 B 를 팔로우한 뒤 나만 보기로 바꾸면 E 의 팔로우 줄은 B 목록에서 빠진다.
- [ ] D2 [DB] A 가 B 의 게시물에 댓글을 쓰면 B 목록에 kind `comment`, `postId` 한 줄이 온다. B 가 자기 게시물에 쓴 댓글은 줄을 만들지 않는다(`social_notifications` 0건). 댓글을 지우면 0줄이다. 신고로 숨긴 댓글과 B 가 「숨기기」 한 댓글의 줄은 목록에 없다.
- [ ] D3 [DB] 게시물 하나에 13명이 차례로 좋아요를 누르면 B 목록에 like 한 줄이 오고, `actorName` 은 마지막으로 누른 사람, `othersCount` 는 12다. 한 명 더 누르면 줄의 `id` 가 바뀌고 `othersCount` 는 13이다. 마지막 사람이 좋아요를 끄면 `actorName` 이 그 앞 사람으로 돌아간다. B 가 자기 게시물에 누른 좋아요는 줄을 만들지 않는다. 나만 보기 계정이 누른 좋아요도 줄을 만들지 않는다.
- [ ] D4 [DB] A 와 B 사이에 어느 쪽이든 차단 줄이 생기면 둘 사이 follow, comment, like 알림이 `social_notifications` 에서 0건이 되고, 차단을 풀어도 0건이다. 한 사람이 정지나 삭제 신청 상태이면 그 사람의 줄이 목록에 없다. B 의 게시물이 신고로 숨겨지거나 그 결과가 숨겨지면 그 게시물의 like, comment 줄이 목록에 없다. 게시물을 지우면 0건이다.
- [ ] D5 [DB] 목록은 30일 안의 줄만 최근 순으로 50줄까지 준다(묶은 좋아요 한 줄은 한 줄로 센다). `feed_posts` 가 꺼지면 503 `switch_off` 다. 한 사람이나 받는 사람의 계정 삭제를 확정하면 그 사람의 줄이 0건이고, `deletion.db.test.ts` 의 외래 키 목록 시험이 `social_notifications` 의 네 키를 CASCADE 로 확인한다. 출시 DB 꼴에서 `nuno_api` 가 `social_notifications` 를 SELECT 하면 권한 오류이고 `nuno_social_notifications` 는 부를 수 있다.
- [ ] D6 [웹화면] 2차 출시 범위에서 로그인한 계정으로 홈 종 버튼을 누르면 머리 「알림」 아래 칩 「좋아요」, 「댓글」, 「팔로우」 와 오른쪽 끝 「모두 읽음」 이 한 줄에 보인다. 머리 오른쪽에는 「모두 읽음」 이 없다. 스크린숏을 `docs/plans/evidence/W4B/wf/wf-01-notif.png` 와 나란히 놓고 결정 6, 10 의 차이 말고는 같다.
- [ ] D7 [웹화면] 계정 B 의 알림 목록에 「하루님이 회원님을 팔로우해요」, 「민지님이 댓글을 남겼어요」, 「지호님 외 12명이 회원님의 게시물을 좋아해요」 와 완성 룩 알림이 최근 순으로 보인다. 소셜 줄 왼쪽 원에는 「하」, 「민」, 「지」 가, 완성 룩 줄 왼쪽에는 빈 원이 있다. 줄마다 아래에 「방금」 같은 시각이 있다.
- [ ] D8 [웹화면] 칩 「좋아요」 를 누르면 칩이 먹색으로 바뀌고 좋아요 줄만 남는다. 「팔로우」 를 누르면 팔로우 줄만 남는다. 「팔로우」 를 한 번 더 누르면 칩이 풀리고 완성 룩 알림까지 모든 줄이 돌아온다. 고른 종류의 줄이 없으면 「새 알림이 오면 여기에 보여요」 다.
- [ ] D9 [웹화면] 읽지 않은 줄 오른쪽에만 체리색 점(`unread-dot`)이 있다. 줄 하나를 누르고 뒤로 오면 그 줄의 점만 없다. 「모두 읽음」 을 누르면 점이 0개이고 「모두 읽음」 은 눌리지 않는다. 새로 고쳐도 같다. 소셜 알림만 읽지 않은 채이면 홈 종 버튼에 점이 있고, 모두 읽으면 없다. B 가 읽은 뒤 C 가 같은 게시물에 좋아요를 누르면 그 좋아요 줄에 다시 점이 붙는다.
- [ ] D10 [웹화면] 팔로우 줄을 누르면 그 사람 프로필(머리 줄에 그 이름)이 열린다. 좋아요 줄과 댓글 줄을 누르면 그 게시물 상세가 열린다.
- [ ] D11 [웹화면] B 가 알림 줄로 연 A 의 프로필에서 「⋯」 → 「이 사용자 차단」 → 「차단하기」 를 누른 뒤 알림 목록으로 돌아오면 A 의 팔로우, 댓글, 좋아요 줄이 없다. 설정 「차단 목록」 에서 A 를 해제해도 그 줄은 돌아오지 않는다.
- [ ] D12 [웹화면] e2e 가 출시 범위를 `first` 로 주면 알림 목록은 지금 1차 화면(머리 오른쪽 「모두 읽음」, 줄 왼쪽 점, 칩 없음, 얼굴 원 없음)이고 `/v1/social-notifications` 요청이 0건이다. 가입 전 알림 목록도 같다.
- [ ] D13 [명령] `packages/social` 단위 시험: 세 종류 문구, 묶음 문구(`othersCount` 0, 1, 12), 이름 없는 사용자 문구, 갈 곳(follow 는 프로필, comment 와 like 는 게시물), 이름 첫 글자(한글, 영문 소문자, 빈 이름). `pnpm verify:fast` 통과.
- [ ] D14 [명령] 새 `e2e/social-notifications.spec.ts` 와 이웃 e2e(`notifications`, `feed-posts`, `wishlist-likes`, `profile-follow`, `blocks`, `reports`, `release-scope` 를 쓰는 시험, `tabs`, `account-switch`, `account-deletion`) 로컬 통과. `pnpm test:db` 전체 통과(0038 앞 빈 자리 없이 main 이 0037 이므로 자리표시 판은 필요 없다). PR CI `verify` 통과.

## 바꿀 파일과 새 파일

- 서버(W4B-1)
  - 새 판 `apps/api/db/migrations/0038_social_notifications.sql`: 표, 트리거 함수 다섯(follow 넣기, follow 지우기, 댓글 넣기, 좋아요 넣기, 좋아요 지우기), 차단 트리거 `blocks_drop_notifications`, 읽기 함수 `nuno_social_notifications(recipient, since, until, limit)`, 권한.
  - 새 `apps/api/src/social/notification-routes.ts`(`GET /v1/social-notifications`), `apps/api/src/app.ts`(꽂기).
  - 새 DB 시험 `apps/api/src/social/notification.db.test.ts`(2050년).
  - `apps/api/src/account/deletion.db.test.ts`(외래 키 목록 네 줄, 확정 뒤 0건).
  - `scripts/test-db.mjs`(출시 DB 꼴: 표 권한 오류, 함수 실행 가능).
  - `apps/api/AGENTS.md`(2050 배정 줄, 소셜 알림 한 줄).
- 앱 공통(W4B-2)
  - 새 `packages/social/src/domain/notification.ts`와 시험, `packages/social/src/index.ts`(이름 하나씩 내보내기).
  - `apps/mobile/src/composition/notifications.ts`(소셜 목록 부르기, 합치기, 칩 거르기, 종 점).
  - `GLOSSARY.md`(소셜 알림, 알림 칩, 얼굴 원, 칩 줄 「모두 읽음」 을 먼저 더한다).
  - 루트 `AGENTS.md` 「무엇을 바꾸려면」 표에 「소셜 알림 문구, 칩, 서버 알림 표」 줄.
- 앱 화면(W4B-3)
  - `apps/mobile/app/notifications.tsx`: `canUseFeed()` 로 1차와 2차를 가른다. 2차 부분은 새 `apps/mobile/src/ui/notification-list-v2.tsx` 로 뺀다. 이름 첫 글자 원은 기존 `apps/mobile/src/ui/initial-avatar.tsx` 를 쓴다.
- e2e: 새 `e2e/social-notifications.spec.ts`, 필요하면 `e2e/notifications.spec.ts`(결정 13). 준비 도우미는 `e2e/social-accounts.ts`, `e2e/server-looks.ts` 를 넓힌다.
- 증거: `docs/plans/evidence/W4B/`(와이어프레임 그림은 `wf/`).

## subtask 순서

- W4B-0 와이어프레임 v34 `S35 알림` 을 `cap.mjs` 로 찍어 `docs/plans/evidence/W4B/wf/` 에 둔다.
- W4B-1 서버: 판 0038, 트리거, 읽기 함수, 주소, DB 시험, 출시 DB 꼴, 삭제 외래 키 (D1~D5). 판, 라우트, 시험이 한 묶음이라 300줄을 넘어도 나누지 않고 PR 본문에 까닭을 쓴다.
- W4B-2 앱 공통: `packages/social` 규칙과 시험, composition, GLOSSARY (D13).
- W4B-3 앱 화면: 2차 알림 목록, 홈 종 점 (D6~D12).
- 마감: e2e 전부, `test:db` 전체, 판정 (D14). 한 PR 로 올린다.

## 화면 테스트 시나리오

- 준비: `COMPOSE_PROJECT_NAME=nuno-w4b NUNO_E2E_PORT=8851 NUNO_E2E_API_PORT=9551 NUNO_DB_PORT=54751 NUNO_TEST_DB_PORT=54752 NUNO_TEST_RESTORE_PORT=54753 NUNO_TEST_S3_PORT=39351`, `COMPOSE_FILE="docker-compose.yml:<scratchpad>/compose-bridge.yml"`. 개발 서버 포트 8787, 54329, 8090 은 쓰지 않는다.
  - 계정 B(전체 공개, 게시물 하나), 「하루」, 「민지」, 「지호」 와 좋아요용 계정 12개(전체 공개), 나만 보기 계정 E 를 만든다.
  - 하루가 B 를 팔로우, 민지가 B 게시물에 댓글, 12명 뒤 지호가 B 게시물에 좋아요, E 가 좋아요. B 는 가짜 공급사로 완성 룩 하나를 끝내 둔다.
- D6: B 로 로그인 → 홈 종 → 칩 줄과 「모두 읽음」 → 스크린숏을 `wf-01-notif.png` 와 비교.
- D7: 같은 화면에서 문구 넷, 원 글자, 빈 원, 시각을 본다. E 의 좋아요가 숫자에 들지 않았는지(「외 12명」) 본다.
- D8: 「좋아요」 → 「팔로우」 → 「팔로우」 다시 → 전체. 「댓글」 을 고른 채 민지 댓글을 API 로 지우고 다시 열어 빈 글을 본다.
- D9: 팔로우 줄 누르고 뒤로 → 점 수 → 「모두 읽음」 → 새로 고침 → 홈 종 점 없음 → 계정 C 로 B 게시물 좋아요(API) → B 로 다시 열어 좋아요 줄 점.
- D10: 팔로우 줄 → 하루 프로필, 뒤로 → 좋아요 줄 → 게시물 상세, 뒤로 → 댓글 줄 → 게시물 상세.
- D11: 팔로우 줄 → 하루 프로필 「⋯」 → 차단 → 알림 목록 → 하루 줄 없음 → 설정 「차단 목록」 해제 → 알림 목록 다시.
- D12: e2e 가 `first` 를 준 상태로 알림 목록 → 1차 화면, 네트워크에서 `/v1/social-notifications` 0건.
- 매 항목 스크린숏을 `docs/plans/evidence/W4B/` 에 두고 Read 로 직접 열어 와이어프레임 그림과 비교한다. 콘솔과 네트워크 오류도 본다.

## 위험과 되돌리는 법

- 1. 좋아요를 껐다 켜기를 되풀이하면 묶음 ID 가 바뀌어 받는 사람 목록에 점이 다시 붙는다. 줄 수는 늘지 않는다(묶음 한 줄). 문제가 되면 묶음 ID 를 「게시물 ID + 마지막으로 읽은 뒤 생긴 줄 있음」 판정으로 바꾸는 판을 낸다.
- 2. 팔로워가 많은 계정은 읽을 때마다 `nuno_social_row_visible`, `nuno_post_visible` 을 줄마다 부른다. 30일, 받는 사람 색인(`recipient_id, created_at DESC`)으로 범위를 좁힌다. 느려지면 집계 칸을 더하는 판을 따로 낸다.
- 3. 와이어프레임과 다른 점: 얼굴 사진 대신 첫 글자, 「제안」 칩 없음, 「룩북」 대신 「게시물」, 댓글 요약 문장 없음, 읽은 줄 글자 색 그대로. PR 본문에 목록으로 적는다.
- 4. 판 번호는 미리 나눠 받은 0038 이다. 0039, 0040 갈래가 먼저 머지되지 않는 한 그대로다. 다른 갈래가 0038 을 먼저 머지하면 PR 본문에 알리고 기획자 지시를 따른다.
- 5. 알림이 잘못 보이면 운영 명령 `ops switch feed_posts off` 로 소셜 알림 주소가 바로 503 이 되고, 앱은 생성 알림만 보인다(결정 10).
- 6. 기존 `e2e/notifications.spec.ts` 가 2차 화면에서 돌게 된다(결정 13). 깨지는 단언은 새 결정에 맞게 고치고 지우지 않는다.

## 리뷰 반영

리뷰(2026-12-06)의 18개 지적을 아래처럼 반영했다. 위 결정과 부딪치면 이 절이 앞선다.

- 1. 세 INSERT 트리거(팔로우, 댓글, 좋아요)는 모두 `nuno_follow_pair_lock(한 사람, 받는 사람)` 을 먼저 잡는다.
  잠금 뒤 `nuno_social_row_visible(한 사람, 받는 사람)` 이 거짓이면 알림 줄을 쓰지 않는다.
  이 판정은 활성, 전체 공개, 두 사람 사이 차단 없음을 함께 본다. 그래서 결정 2 의 공개 범위와 상태 판정도 이 함수로 한다.
  댓글 함수는 쌍 잠금을 잡지 않으므로, 차단 트리거보다 늦게 커밋되는 댓글도 이 판정에서 걸러진다.
- 2. D5 의 외래 키 목록 시험은 `social_notifications.actor_id`, `recipient_id` 두 키만 CASCADE 로 확인한다.
  `post_id` 의 CASCADE 는 D4(게시물 삭제 뒤 0건), `comment_id` 의 CASCADE 는 D2(댓글 삭제 뒤 0건)로 판정한다.
- 3. 화면 테스트 시나리오를 둘로 나눈다.
  첫째 계정 B 는 D6, D7, D8(빈 글 제외), D9, D10 을 본다. 댓글을 지우지 않는다.
  둘째 계정 B2 는 계정 「소라」 가 B2 를 팔로우하고, B2 게시물에 댓글을 달고, 좋아요를 누른 상태에서 D11 을 본다.
  D11 은 소라의 팔로우, 댓글, 좋아요 줄 셋이 모두 사라지는지 본다. 차단 뒤 칩 「댓글」 을 고르면 빈 글이 보이는지(D8 빈 글)도 여기서 본다.
- 4. 위험 4 와 D14 의 「자리표시 판이 필요 없다」 는 W4B 가 0039, 0040 보다 먼저 main 에 머지된다는 전제다.
  `migrate.ts` 는 번호가 비거나 적용된 판 이름이 바뀌면 실패한다. 그래서 머지 순서(B 0038 → C 0039 → E 0040)는 기획자 쪽에서 정한다.
  로컬 `test:db` 는 지금 main 이 0037 이라 자리표시 없이 돈다.
- 5. 다른 묶음과 겹칠 파일: `apps/api/AGENTS.md` 해 배정(이 묶음은 2050), `deletion.db.test.ts` 외래 키 목록, `scripts/test-db.mjs` 출시 DB 꼴 목록,
  `apps/api/src/app.ts` 라우트 꽂기, `GLOSSARY.md`, 루트 `AGENTS.md` 표, `e2e/social-accounts.ts`, `packages/social/src/index.ts`. 모두 줄을 더하기만 한다.
- 6. 시스템 알림의 빈 원은 `InitialAvatar` 를 고치지 않고 화면 쪽 `View` 로 따로 그린다.
- 7. `nameInitial` 을 만들지 않는다. 이름 첫 글자는 `InitialAvatar` 가 계산한다. D13 의 첫 글자 시험도 뺀다.
- 8. 응답 `actorName` 은 `string | null` 이다. 도메인 문구 함수는 이름이 없을 때 쓸 말을 인자로 받는다.
  composition 이 `UNNAMED_USER` 「이름을 정하지 않은 사용자」 를 넘기고, 문장은 「이름을 정하지 않은 사용자가 회원님을 팔로우해요」 처럼 「님이」 대신 「가」 를 붙인다.
  이름 없는 사람의 원은 시스템 알림과 같은 빈 원이다.
- 9. 댓글 거르기는 기존 `nuno_comment_row_visible(c.user_id, c.hidden_at, recipient)` 를 부른다.
- 10. 부분 고유 색인 둘: follow 는 `(recipient_id, actor_id) WHERE kind = 'follow'`, like 는 `(actor_id, post_id) WHERE kind = 'like'`.
- 11. 칩을 고른 채 「모두 읽음」 을 누르면 칩과 상관없이 목록 전체(생성 알림 포함)를 읽음으로 적는다. 단추 이름이 「모두 읽음」 이기 때문이다.
  두 목록을 합친 화면은 생성 50줄과 소셜 50줄을 합쳐 최대 100줄이다. 따로 자르지 않는다.
- 12. 와이어프레임과 다른 점에 둘을 더한다. 「모두 읽음」 은 읽지 않은 알림이 없으면 눌리지 않는다(기존 e2e 가 `toBeDisabled` 를 기대한다).
  v34 견본 n1(리아의 좋아요)은 누르면 프로필로 가지만, 앱은 좋아요 줄을 모두 게시물 상세로 보낸다. 좋아요 대상이 게시물이기 때문이다.
- 13. 줄은 세로 가운데 맞춤이다. 칩은 좌우 여백 11, 칩 사이 6, 글자 13 굵기 600, 높이 34, 모서리 8 이다. 원 글자는 15 굵기 800 이다.
- 14. D6 은 아래 값을 하나씩 본다: 칩 높이 34, 줄 왼쪽 원 42, 오른쪽 체리색 점 8, 머리 줄 오른쪽 빔, 칩 줄 오른쪽 끝 「모두 읽음」, 줄 세로 가운데 맞춤.
  와이어프레임의 「제안」 칩과 얼굴 사진은 결정에 따라 앱에 없으므로 비교에서 뺀다.
- 15. W4B-0 은 `cap.mjs` 에 알림 화면을 여는 spec 항목(`stack:[{s:'notif'}]`)을 따로 만들어 찍는다. spec 파일은 저장소 밖 scratchpad 에 둔다.
- 16. 칩 줄과 「모두 읽음」 은 「알림 목록」 영역 밖에 둔다. 줄의 접근 이름은 「읽지 않은 알림, <문장>, <시각>」 꼴을 그대로 지킨다.
- 17. 2차 범위에서 `feed_posts` 만 꺼지면 `canUseFeed()` 가 거짓이라 1차 화면이 나온다. 서버 소셜 알림 주소도 503 이므로 의도한 동작이다.
- 18. 팔로우를 끊었다 다시 하면 새 uuid 가 생겨 받는 사람 목록에 점이 다시 붙는다. 좋아요와 같은 성질이고 위험 1 에 함께 둔다. 줄 수는 늘지 않는다.

## 구현 중 바뀐 것

- 세 INSERT 트리거의 판정은 함수 하나 `nuno_social_notify_allowed(한 사람, 받는 사람)` 로 모았다. 자기 자신이면 거짓, 아니면 쌍 잠금 뒤 `nuno_social_row_visible` 이다.
- 계정 삭제 확정 뒤 0건은 `deletion.db.test.ts` 의 「확정 뒤 보존한 표」 시험에 소셜 알림 두 방향 줄을 더해 `rowsMentioning` 이 확정 뒤 비는지로 본다.
- 차단과 댓글이 동시에 들어오는 경우를 DB 시험 하나로 더했다. 차단 트랜잭션이 쌍 잠금을 쥔 채 댓글을 보내고, 차단 커밋 뒤 알림 줄이 0건인지 본다.
- 2차 화면의 머리 「알림」 은 와이어프레임대로 ‹ 바로 오른쪽에 왼쪽 정렬한다. `OverlayHeader` 에 `titleAlign="left"` 를 더했고 기본은 가운데 그대로다.
- 얼굴 원은 `InitialAvatar` 를 쓰지 않고 알림 줄이 직접 그린다. 글자는 15, 굵기 800, 먹색이다. `InitialAvatar` 는 고치지 않았다.
- 새 e2e 는 기본 기능(차단한 사이의 알림, 1차 출시 화면 보존)이라 `e2e/ci-specs.txt` 의 「개인정보와 안전」 묶음에 넣었다.

## DoD 판정

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과 | `social/notification.db.test.ts` 「팔로우 알림」 |
| D2 | 통과 | 같은 파일 「댓글 알림」. 댓글 지우기 뒤 0건이 `comment_id` CASCADE 판정 |
| D3 | 통과 | 같은 파일 「좋아요 알림」 |
| D4 | 통과 | 같은 파일 「닫힌 사이와 닫힌 게시물」 셋(차단과 댓글 동시 커밋 포함). 게시물 삭제 뒤 0건이 `post_id` CASCADE 판정 |
| D5 | 통과 | 같은 파일 「기간, 상한, 스위치」, `deletion.db.test.ts` 외래 키 목록과 확정 뒤 표, `test:db` 출시 DB 꼴 줄 「소셜 알림 읽기 함수는 부르고 알림 표와 판정 함수는 권한 오류: 확인」 |
| D6 | 통과 | `evidence/W4B/D6-notif.png` 와 `wf/wf-01-notif.png`. 칩 높이 34, 오른쪽 점 8, 줄 세로 가운데, 머리 오른쪽 빔, 칩 줄 오른쪽 끝 「모두 읽음」, 머리 「알림」 왼쪽 정렬, 원 글자 15/800/먹색을 e2e 가 잰다 |
| D7 | 통과 | `D6-notif.png`, e2e D6~D10 시험의 문구, 원 글자, 빈 원, 「방금」 단언 |
| D8 | 통과 | `D8-1-chip-like.png`, `D8-2-chip-empty.png` |
| D9 | 통과 | `D9-1-one-read.png`, `D9-2-all-read.png`, `D9-3-new-like.png`, 종 점 단언 |
| D10 | 통과 | `D10-1-profile.png`, `D10-2-post-from-like.png`, 댓글 줄 주소 단언 |
| D11 | 통과 | `D11-1-before-block.png`, `D11-2-after-block.png`, `D11-3-after-unblock.png` |
| D12 | 통과 | `D12-first-scope.png`, 소셜 알림 요청 0건 단언, 가입 전 목록 |
| D13 | 통과 | `packages/social` `notification.test.ts`(이름 첫 글자 시험은 리뷰 7 로 뺐다), `pnpm verify:fast` 통과 |
| D14 | 로컬 통과, CI 는 PR 에서 확인 | 새 e2e 3건과 이웃 e2e 15개 파일 77건 통과, `pnpm test:db` 46개 파일 429건 두 번(판 적용본, 덤프 복원본) 통과 |
