# plan_W4F: wave4 리뷰에서 나온 다섯 가지 손보기

> 작성 2026-12-06, 상태: 계획, 리뷰 전

## 목표

wave4 묶음 W4A~W4E 의 리뷰에서 나온 비용, 읽음 표시, 실패 화면, CI 흔들림, 기록 다섯 가지를 고친다.
「담은 옷」 출처 닉네임은 가벼운 주소 한 번으로 받고, 읽은 좋아요 묶음은 걸러져도 다시 안 읽음이 되지 않는다.
2차 알림 화면은 두 목록 가운데 하나만 실패해도 받은 알림을 보여 준다. `e2e/explore.spec.ts` D14 는 CI 에서 흔들리지 않는다.

## 지시 원문

워크플로 작업 지시(2026-12-06)의 묶음 W4F 다섯 줄을 줄여 옮긴다.

1. 「담은 옷」 피드 출처 닉네임 비용: 칸에 들어올 때마다 글쓴이마다 `GET /v1/users/:id/profile`(룩 그림 서명까지 하는 무거운 주소)을 부른다. 닉네임만 주는 가벼운 길로 바꾼다. 차단, 비공개, 삭제 사용자를 거르는 지금 동작은 지킨다.
2. 읽은 좋아요 묶음 알림이 다시 안 읽음이 되는 문제: A, B 좋아요 → 「B 외 1명」 읽음 → B 가 걸러짐 → 묶음 ID 가 A 의 ID 로 돌아가 안 읽음 점과 홈 종 점이 다시 뜬다. 새 좋아요가 오면 다시 안 읽음이 되는 것은 지킨다.
3. 2차 알림 화면 목록 하나 실패 비대칭: 두 목록을 같은 규칙으로 다룬다. 받은 쪽은 보여 주고 실패한 쪽이 있으면 목록 위에 한 줄 안내를 둔다. 스위치가 꺼져 소셜 목록이 빈 것은 실패가 아니다. 둘 다 실패면 지금처럼 전체 실패 화면.
4. CI 에서 가끔 실패하는 `e2e/explore.spec.ts` D14: 실패 로그를 읽고 원인을 찾아 고친다. 단언을 약하게 하지 않는다. 로컬에서 `--repeat-each 5` 로 통과를 보인다.
5. 기록: `docs/roadmap.md` 의 T19, T20, T21, T23 상태와 wave4 한 줄, `plan_W4A.md`~`plan_W4E.md` 의 머지 커밋.

## 착수 실측

### 1. 「담은 옷」 출처 닉네임

- `apps/mobile/src/composition/wardrobe.ts` 의 `loadFeedSourceNicknames`(108줄~)가 출처 글쓴이를 모아 글쓴이마다 `apiRequest("/v1/users/<id>/profile")` 를 `Promise.all` 로 부른다. 한도는 `FEED_SOURCE_TIMEOUT_MS` 8초다.
- 부르는 곳은 `app/(tabs)/fitting/closet.tsx` 129줄 하나다. 2차 출시 범위의 「담은 옷」 칸에 들어올 때마다(`useFocusEffect`) 부른다.
- 서버 `apps/api/src/social/profile-routes.ts` 60줄 주소는 `nuno_social_profile(owner, viewer)` 한 번 뒤에 `nuno_visible_lookbook_looks`, `nuno_visible_featured_looks`, `nuno_visible_worn_items` 세 질의를 돌고 룩마다 `store.signedUrl` 로 서명한다. 앱은 이 가운데 `nickname` 만 쓴다.
- 차단, 나만 보기, 정지, 삭제 신청, 없는 사용자는 `nuno_social_profile` 이 줄을 주지 않아 404 다. 이 판정 한 곳이 「거르기」 의 근거다. `profile_follow` 가 꺼지면 503 이다.
- 시험: `e2e/fitting-settings-w4d.spec.ts` 211줄(차단, 1차 출시 범위), 354줄(닉네임 바꾸기, 글쓴이가 나를 차단, 계정 삭제). 비공개(나만 보기) 경우는 시험이 없다.

### 2. 좋아요 묶음 읽음

- `apps/api/db/migrations/0038_social_notifications.sql` 의 `nuno_social_notifications` 가 좋아요를 게시물마다 묶는다. 묶음 ID 는 `'like:' || post_id || ':' || <가장 최근 알림 ID>` 이고 `created_at` 은 가장 최근 줄의 시각이다. 0039, 0040 은 이 함수를 다시 만들지 않는다.
- 걸러진 줄(좋아요 취소는 DELETE 트리거가 줄을 지움, 나만 보기와 정지와 차단은 읽을 때 `nuno_social_row_visible` 로 거름)이 빠지면 남은 줄 가운데 가장 최근이 묶음 ID 와 시각이 된다.
- 기기 읽음 표는 `packages/generation/src/application/notification-read-store.ts` 의 `notification_reads(notification_id, finished_at, read_at)` 다. `listReadNotificationIds` 는 ID 만 돌려준다. 화면(`app/notifications.tsx` 182줄 `readRecord`)은 `finished_at` 에 그 줄의 시각(`entry.at`, 묶음이면 가장 최근 좋아요 시각)을 적는다.
- 안 읽음 판정은 `readIds.has(entry.id)` 다(화면 180, 239줄, `hasUnreadNotification`). 그래서 묶음 ID 가 바뀌면 읽은 묶음도 안 읽음이 된다.
- 시험: `apps/api/src/social/notification.db.test.ts`(2050년, 253줄이 ID 꼴 `like:<게시물>:<uuid>` 를 확인), `e2e/social-notifications.spec.ts` D6~D12.

### 3. 2차 알림 화면 실패

- `apps/mobile/src/composition/notifications.ts` 의 `loadSocialNotifications`(100줄)는 `result.ok` 가 아니면 `[]` 다(망 오류, 500, 503 을 가리지 않는다).
- `loadNotificationScreen`(112줄)은 완성 룩 목록(`loadNotifications`)이 `ready` 가 아니면 받은 소셜 알림을 버리고 `{ kind: "failed" }` 를 준다. 읽음 표(`listReadNotificationIds`)도 완성 룩 목록이 성공해야만 읽는다.
- 화면 `app/notifications.tsx` 의 `SecondNotifications` 는 `failed` 면 「알림을 불러오지 못했어요」 와 「다시 불러오기」 만 그린다(222줄). 홈 종 점(`hasUnreadNotifications`)은 `ready` 가 아니면 점을 달지 않는다.
- 서버 `GET /v1/social-notifications` 는 피드 스위치가 꺼지면 503 `switch_off` 다(`notification-routes.ts`).

### 4. D14 CI 실패

- 실패 실행 둘을 `gh run view --log-failed` 로 내려받아 읽었다: main 2295179(실행 47546348786), main ffd767d(실행 47554937948). 둘 다 같은 줄에서 시간 초과다.
  - `Error: locator.click: Test timeout of 150000ms exceeded.` / `waiting for getByRole('link', { name: '#오피스룩 유저 찾기' })` / `> 497 | await page.getByRole("link", { name: "#오피스룩 유저 찾기" }).click();`
- PR 157, 159 의 첫 실행은 실패가 아니었다(47550104326, 47554813486 은 취소, 47550812508, 47551014038 은 성공). 그 밖의 PR 실패(47553383621, 47552045530, 47567715528)는 「판 번호가 이어지지 않는다」 이고, 47571996454 는 `post-saves.spec.ts` D15 다. D14 와 상관없다.
- `canvaskit` wasm 끊김 로그(`wasm streaming compile failed … Response body loading was aborted`)는 2295179 에서 17:20:20 에 찍혔다. D14 가 실패로 끝난 17:19:44 보다 36초 뒤라 다음 파일의 페이지 이동 때 생긴 것이다. ffd767d 실행에는 D14 근처에 이 로그가 없다. 원인이 아니다.
- Metro 로그로 본 페이지 적재 수가 다르다. 페이지를 한 번 열 때마다 `entry.js` 묶기, React DevTools 안내, `worker.ts` 묶기가 한 벌씩 찍힌다.
  - 성공 실행(47571164012, 47565991322)의 D14: 세 벌(로그인, `/home`, `/user/<B>`).
  - 실패 2295179: 17:17:14.35 와 17:17:15.19 에 두 벌 뒤, `17:17:17.0244 entry.js` 와 `17:17:17.0427 entry.js` 가 18ms 사이로 두 번 찍히고 DevTools 안내와 `worker.ts` 는 한 번뿐이다. 그 뒤 2분 넘게 아무 적재가 없다.
  - 실패 ffd767d: `18:46:39.8836 entry.js` 와 `18:46:39.9385 entry.js` 가 두 번, 안내와 `worker.ts` 는 한 번이다. 같은 꼴이다.
- 시험 497줄 바로 앞은 피팅룸 1차 「검색」 화면의 「뒤로」 누르기(494줄)다. `app/search.tsx` 57줄 `close` 는 `router.canGoBack() ? router.back() : router.replace(...)` 이고 웹에서 `history.back()` 은 바로 끝나지 않는다. 시험은 「뒤로」 를 누르고 결과를 기다리지 않고 바로 `page.goto('/user/<B>')` 를 부른다.
- 가설: 「뒤로」 의 `history.back()` 과 `page.goto` 가 겹쳐 문서 적재가 두 번 일어나고, 남은 문서가 `/user/<B>` 가 아니거나(뒤로 간 기록으로 덮임) 앱이 반쯤 뜬 채 멈춘다. 프로필 화면이 아니니 「#오피스룩 유저 찾기」 링크가 끝내 없다. 성공 실행에서는 `history.back()` 이 먼저 끝나 적재가 한 번이다.
  - `useFeedOn()` 이 스위치를 읽지 못해 칩을 그냥 글로 그린 경우도 따졌다. `canUseFeed` 는 읽지 못하면 앞 값을 두거나 거짓으로 정하고, 프로필 화면은 다시 판정하지 않는다. 그러나 이 경우는 적재가 한 번이라 로그의 두 번 꼴과 맞지 않는다. 구현 때 같이 확인한다(결정 7).
- `playwright.config.ts` 는 `workers: 1`, `retries: 0` 이다. 다른 시험이 서버 스위치를 동시에 바꾸는 경쟁은 없다. 다른 시험은 스위치를 `page.route` 로 그 페이지에서만 바꾼다.

### 5. 기록

- `docs/roadmap.md` 표: T19, T20, T21, T23 이 「대기」 다. 표 아래 41줄이 UX1~UX6 묶음 줄이다.
- `docs/plans/plan_W4A.md`~`plan_W4E.md` 다섯 파일이 모두 있다. 머리 줄은 `> 작성 2026-12-06, 상태: …` 꼴이고 머지 커밋 줄은 없다. `plan_UX7.md`, `plan_UX8.md` 도 있다.

## 결정과 버린 안

### 1. 「담은 옷」 출처 닉네임

- 결정 1. 서버에 `GET /v1/users/nicknames?ids=<id>,<id>…` 를 새로 둔다. 같은 `socialRoutes` 안에서 `auth` 와 `switchOn`(`profile_follow`)을 거친다.
  - 질의 하나로 `unnest($1::uuid[])` 의 ID 마다 `nuno_social_profile(id, viewer)` 를 `LATERAL` 로 불러 닉네임이 있는 줄만 준다. 보는 사람 자신의 ID 는 뺀다. 서명과 룩 질의는 없다.
  - 답은 `{ nicknames: { "<userId>": "<닉네임>" } }` 다. 닫힌 사용자는 404 대신 답에서 빠진다. 거르기 판정은 프로필 주소와 같은 `nuno_social_profile` 한 곳이다.
  - ID 는 UUID 꼴만 받는다. 한 번에 `NICKNAME_BATCH_LIMIT`(100, 옷장 칸 상한과 같은 크기) 개까지이고 넘거나 비면 400 이다. 앱은 100 개씩 나눠 부른다.
  - 판 옮기기는 없다. `nuno_social_profile` 은 이미 `nuno_api` 에 EXECUTE 권한이 있다(프로필 주소가 쓴다).
- 결정 2. 앱 `loadFeedSourceNicknames` 는 글쓴이마다 부르던 것을 이 주소 한 번(100명 넘으면 나눠서)으로 바꾼다. 실패하면 지금처럼 출처 글을 모두 숨긴다.
- 버린 안 1-a: 앱이 한 번 받은 닉네임을 기억한다. 칸에 다시 들어올 때 차단, 비공개, 삭제를 곧바로 반영하지 못해 지금 동작을 깬다.
- 버린 안 1-b: 프로필 주소에 `?fields=nickname` 을 단다. 글쓴이마다 요청하는 수는 그대로이고, 한 주소의 답 꼴이 둘이 된다.
- 버린 안 1-c: 공유 링크나 피드 카드처럼 이미 있는 주소를 다시 쓴다. 출처 글쓴이 ID 로 닉네임만 주는 주소가 없다.

### 2. 좋아요 묶음 읽음

- 결정 3. 서버 함수와 묶음 ID 는 바꾸지 않는다. 기기가 이미 적어 두는 `notification_reads.finished_at`(읽을 때 그 묶음의 가장 최근 좋아요 시각)으로 판정한다. 그래서 판 0041 은 만들지 않는다.
  - 규칙: 좋아요 묶음 G(게시물 P, 시각 t)는 ID 가 읽음 표에 있거나, 읽음 표에 같은 게시물 P 의 좋아요 묶음 줄이 있고 그 `finished_at` 이 t 이상이면 읽음이다.
  - A, B 좋아요 → 「B 외 1명」(t_B) 읽음 → B 취소 → 묶음 「A」(t_A < t_B) → 읽음. 그 뒤 C 좋아요(t_C > t_B) → 안 읽음. 「모두 읽음」 뒤 C 를 취소해도 t_B ≤ t_C 라 읽음이다.
- 결정 4. 순수 도메인 함수는 `packages/social/src/domain/notification.ts` 에 둔다.
  - `likeGroupPostId(id)`: `like:<게시물>:<알림>` 꼴이면 게시물 ID, 아니면 null.
  - `readSocialNotificationIds(entries, reads)`: 받은 목록(`id`, `kind`, `postId`, `createdAt`)과 읽음 줄(`id`, `finishedAt`)로 「읽음으로 보는 ID」 집합을 낸다. 좋아요 묶음이 아닌 줄은 ID 가 같을 때만 읽음이다. 시각은 `Date.parse` 로 비교한다.
- 결정 5. `packages/generation` 읽음 저장에 `listNotificationReads(db)`(ID 와 `finished_at`)를 더한다. 기기 표 꼴은 그대로라 기기 판 옮기기가 없다.
  - 조립(`composition/notifications.ts`)이 이 줄과 소셜 목록으로 `readSocialNotificationIds` 를 불러 `readIds` 에 합친다. 화면과 홈 종 점은 지금처럼 `readIds.has(id)` 만 본다.
- 버린 안 2-a(지시 예): 판 0041 로 묶음 ID 에 가장 최근 좋아요 시각을 넣고 기기가 ID 의 시각을 비교한다. 서버 판과 ID 꼴이 바뀌고, 이미 기기에 남은 옛 ID 꼴 읽음 줄은 맞추지 못해 한 번 더 안 읽음이 된다. 결정 3 은 이미 적어 둔 시각으로 같은 규칙을 판 없이 낸다.
- 버린 안 2-b: 묶음 ID 를 `like:<게시물>` 로 고정한다. 새 좋아요가 와도 읽음으로 남아 「새 좋아요는 다시 안 읽음」 을 깬다.
- 서버 쪽 약속(걸러지면 묶음 시각이 남은 가장 최근 줄로 돌아가고, 새 좋아요면 그 시각이 된다)은 `notification.db.test.ts` 에 시험 한 건으로 묶는다. 판을 바꾸지 않으므로 그 파일의 해 2050년을 그대로 쓰고 `apps/api/AGENTS.md` 배정 줄은 고치지 않는다.

### 3. 2차 알림 화면 실패

- 결정 6. `loadNotificationScreen` 은 두 목록과 기기 읽음 표를 따로 읽는다.
  - 소셜 목록: 성공이면 그 목록, 503 `switch_off` 면 빈 목록(실패 아님), 401 이면 로그아웃 처리, 그 밖의 오류는 「실패」.
  - 완성 룩 목록: 지금 `loadNotifications` 판정 그대로(401 로그아웃, 그 밖은 실패).
  - 둘 다 실패면 지금 `{ kind: "failed" }`. 하나만 실패면 `{ kind: "ready", entries, readIds, partial: true }` 로 받은 쪽만 담는다.
  - 기기 읽음 표 읽기와 정리(`pruneNotificationReads`)는 어느 한 목록이라도 받으면 한다.
- 화면: `partial` 이면 칩 줄 아래, 「알림 목록」 위에 「일부 알림을 불러오지 못했어요」 와 「다시 시도」 한 줄을 둔다. 「다시 시도」 를 누르면 두 목록을 다시 읽는다. 둘 다 실패한 전체 실패 화면 문구 「알림을 불러오지 못했어요」, 「다시 불러오기」 는 그대로다.
- 홈 종 점: `partial` 이어도 받은 줄에 안 읽음이 있으면 점을 단다.
- 문구는 `packages/social` 의 상수(`NOTIFICATIONS_PARTIAL_FAILED`, `NOTIFICATIONS_RETRY`)로 둔다.
- 버린 안 3-a: 실패한 쪽을 토스트로 알린다. 화면에 남지 않아 「다시 시도」 를 누를 자리가 없다.

### 4. D14

- 결정 7. 「뒤로」 를 누른 뒤 `/fitting/closet` 주소와 「피팅룸 칸」 의 「옷장」 탭 선택을 기다린 다음 `page.goto` 한다. 홈 탐색 검색의 「뒤로」 뒤에도 홈 주소를 기다린다. 기다리는 대상은 화면이 실제로 돌아온 상태라 단언을 약하게 하지 않는다.
  - 구현 전에 가설을 확인한다. 저장소 밖 임시 시험(커밋하지 않음)에서 「뒤로」 누르기와 `page.goto` 사이에 `history.back()` 이 늦게 끝나도록 `page.evaluate` 로 겹치게 해 링크가 끝내 없는 꼴이 되는지 본다. 같은 꼴이 나오지 않으면 `useFeedOn` 의 스위치 읽기 실패 경우를 `page.route` 로 지연해 다시 본다. 그 경우가 원인이면 앱 쪽(`use-feed-on.ts` 가 스위치를 못 읽었을 때 다시 판정)을 고친다.
- 버린 안 4-a: 시간 한도를 늘리거나 `retries` 를 켠다. 원인을 덮는다.

### 5. 기록

- 결정 8. `docs/roadmap.md` 표의 T19, T20, T21, T23 상태 칸만 「완료」 로 바꾼다. 41줄 UX 묶음 줄 아래에 한 줄을 더한다: 「로드맵 밖 와이어프레임 v34 맞춤 묶음 W4A~W4E(PR 157~161)와 UX7, UX8 을 2026-12-06 까지 머지했다. 계획과 판정은 `docs/plans/plan_W4<영문자>.md`, `plan_UX7.md`, `plan_UX8.md` 에 있다.」
- `plan_W4A.md`~`plan_W4E.md` 머리 줄 아래에 `> 머지: <커밋> (PR #<번호>)` 한 줄을 더한다. W4A ffd767d #158, W4B 38d49bb #157, W4C e8f2fa9 #161, W4D 3774e9c #159, W4E ddd07f8 #160. 다른 DoD 문장은 바꾸지 않는다.

## DoD

- [ ] D1 [DB] `GET /v1/users/nicknames?ids=` 는 열린 사용자 닉네임만 준다. 보는 사람과 어느 쪽이든 차단한 사이, 나만 보기, 정지, 삭제 신청, 없는 ID, 보는 사람 자신의 ID 는 답에 없다. 닉네임을 바꾸면 새 닉네임이다. UUID 가 아닌 ID, 빈 목록, 101개는 400 이고 `profile_follow` 가 꺼지면 503 `switch_off` 다.
- [ ] D2 [웹화면] 2차 출시 범위에서 남의 게시물 두 글쓴이(B, C)의 옷을 「담은 옷」 에 담고 피팅룸 「옷장」 의 「담은 옷」 칸에 들어가면 카드에 「B 피드에서」, 「C 피드에서」 가 보인다. 그동안 e2e 가 센 `/v1/users/*/profile` 요청은 0건이고 `/v1/users/nicknames` 요청은 칸에 들어갈 때마다 1건이다.
- [ ] D3 [웹화면] D2 뒤 B 가 설정 「공개 범위」 를 「나만 보기」 로 바꾸고 다시 「담은 옷」 칸에 들어가면 「B 피드에서」 가 없고 「C 피드에서」 는 있다. `fitting-settings-w4d.spec.ts` 의 차단, 계정 삭제, 1차 출시 범위 시험(211, 354줄)이 그대로 통과한다.
- [ ] D4 [명령] `packages/social` 단위 시험: `likeGroupPostId` 와 `readSocialNotificationIds` 가 다음을 판정한다. 같은 ID 읽음, 같은 게시물 묶음 읽음 시각 ≥ 지금 시각이면 읽음, 읽음 시각 < 지금 시각이면 안 읽음, 다른 게시물 묶음 읽음은 무관, 팔로우와 댓글은 ID 가 같을 때만 읽음.
- [ ] D5 [DB] `notification.db.test.ts`: A, B 가 좋아요한 뒤 묶음 시각은 B 의 시각이고, B 가 좋아요를 취소하면 묶음 시각이 A 의 시각으로 돌아가며 `othersCount` 는 0 이다. 그 뒤 C 가 좋아요하면 묶음 시각은 C 의 시각이고 `othersCount` 는 1 이다.
- [ ] D6 [웹화면] 받는 사람 R 의 게시물에 A, B 가 좋아요한다. R 이 알림 화면에서 「B님 외 1명이 회원님의 게시물을 좋아해요」 줄을 눌러 읽는다. B 가 좋아요를 취소한 뒤 R 이 홈으로 오면 종에 안 읽음 점이 없고, 알림 화면의 「A님이 회원님의 게시물을 좋아해요」 줄에 오른쪽 점이 없다.
- [ ] D7 [웹화면] D6 뒤 C 가 같은 게시물에 좋아요하면 R 의 홈 종에 점이 다시 뜨고, 알림 화면의 「C님 외 1명이 …」 줄에 오른쪽 점이 있다. B 를 좋아요 취소 대신 차단으로 걸러도 D6 과 같다.
- [ ] D8 [웹화면] e2e 가 `/v1/social-notifications` 에 500 을 주면 2차 알림 화면에 완성 룩 알림 줄이 보이고, 칩 줄 아래에 「일부 알림을 불러오지 못했어요」 와 「다시 시도」 가 있다. 가로채기를 풀고 「다시 시도」 를 누르면 안내 줄이 사라지고 소셜 알림 줄이 함께 보인다.
- [ ] D9 [웹화면] e2e 가 `/v1/notifications` 에 500 을 주면 소셜 알림 줄이 보이고 D8 과 같은 안내 줄이 있다. 홈 종은 소셜 알림에 안 읽음이 있으면 점이 있다.
- [ ] D10 [웹화면] e2e 가 두 주소 모두 500 을 주면 지금처럼 「알림을 불러오지 못했어요」 와 「다시 불러오기」 만 보인다. e2e 가 `/v1/social-notifications` 에 503 `switch_off` 를 주면 완성 룩 알림만 보이고 안내 줄이 없다.
- [ ] D11 [명령] `e2e/explore.spec.ts` D14 를 이 worktree 포트로 `--repeat-each 5` 돌려 5번 모두 통과한다. 고치기 전 가설 확인(결정 7)의 결과를 「구현 중 바뀐 것」 에 적는다. `explore.spec.ts` 전체도 한 번 통과한다.
- [ ] D12 [문서] `docs/roadmap.md` 표의 T19, T20, T21, T23 이 「완료」 이고, UX 묶음 줄 아래에 wave4 한 줄과 계획 파일 위치가 있다. `plan_W4A.md`~`plan_W4E.md` 머리에 머지 커밋과 PR 번호가 있다. 다른 DoD 문장은 그대로다.
- [ ] D13 [명령] `pnpm verify:fast` 통과. `pnpm test:db` 통과. `social-notifications.spec.ts`, `fitting-settings-w4d.spec.ts`, `explore.spec.ts`, `notifications*.spec.ts`(있는 것) 로컬 통과.

## 바꿀 파일과 새 파일

- 서버: `apps/api/src/social/profile-routes.ts`(닉네임 묶음 주소), `apps/api/src/social/social.db.test.ts`(D1), `apps/api/src/social/notification.db.test.ts`(D5).
- 도메인: `packages/social/src/domain/notification.ts`, `notification.test.ts`, `index.ts`, 공개 면 `src/index.ts`(D4, 문구 상수).
- 기기 읽음: `packages/generation/src/application/notification-read-store.ts`(`listNotificationReads`)와 공개 면.
- 앱 조립: `apps/mobile/src/composition/wardrobe.ts`(D2), `apps/mobile/src/composition/notifications.ts`(D6~D10).
- 앱 화면: `apps/mobile/app/notifications.tsx`(안내 줄).
- e2e: `e2e/fitting-settings-w4d.spec.ts`(D2, D3), `e2e/social-notifications.spec.ts`(D6~D10), `e2e/explore.spec.ts`(D14 기다리기).
- 문서: `docs/roadmap.md`, `docs/plans/plan_W4A.md`~`plan_W4E.md`, 이 파일. 새 이름이 생기면 `GLOSSARY.md`.

## subtask 순서

1. D14 가설 확인과 시험 고치기(다른 항목의 e2e 를 돌 때 흔들림을 먼저 없앤다).
2. 닉네임 묶음 주소, DB 시험, 앱 조립, e2e.
3. 좋아요 묶음 읽음 도메인, 기기 읽음 함수, 조립, DB 시험, e2e.
4. 알림 화면 실패 규칙, 안내 줄, e2e.
5. 기록.

## 화면 테스트 시나리오

- 준비: 이 worktree 포트로 돈다(`COMPOSE_PROJECT_NAME=nuno-w4f`, `NUNO_E2E_PORT=8891`, `NUNO_E2E_API_PORT=9591`, `NUNO_DB_PORT=54791`, `NUNO_TEST_DB_PORT=54792`, `NUNO_TEST_RESTORE_PORT=54793`, `NUNO_TEST_S3_PORT=39391`). Claude 브라우저 창은 같은 포트의 Expo 웹을 연다.
- D2: A 로그인, B, C 게시물 상세에서 입은 옷 「옷장에 담기」 → 피팅룸 → 「옷장」 → 「담은 옷」 칸 → 카드 두 출처 글 확인. e2e 는 `page.on("request")` 로 두 주소 요청 수를 센다. 스크린숏 `D2-wanted-sources.png`.
- D3: B 를 API 로 「나만 보기」 → 「마이」 갔다가 「담은 옷」 칸으로 다시 → 「B 피드에서」 없음, 「C 피드에서」 있음. 스크린숏 `D3-private-hidden.png`.
- D6: R 게시물에 A, B 좋아요(API) → R 로 알림 화면 → 「B님 외 1명이 …」 줄 누르기 → 게시물 상세 → 뒤로 → B 좋아요 취소(API) → 홈 → 종 점 없음 → 알림 화면 → 「A님이 …」 줄 점 없음. 스크린숏 `D6-1-read-group.png`, `D6-2-after-unlike.png`.
- D7: C 좋아요(API) → 홈 종 점 → 알림 화면 「C님 외 1명이 …」 점. 따로 B 를 R 이 차단하는 경우를 한 번 더 돈다. 스크린숏 `D7-new-like.png`.
- D8~D10: `page.route` 로 두 주소에 500 또는 503 → 알림 화면 → 안내 줄과 목록 확인 → 가로채기 풀고 「다시 시도」. 스크린숏 `D8-social-failed.png`, `D9-looks-failed.png`, `D10-both-failed.png`.
- D11: `pnpm exec playwright test e2e/explore.spec.ts -g "D14" --repeat-each 5`. 출력은 `docs/plans/evidence/W4F/D11-repeat.txt`.
- 증거는 `docs/plans/evidence/W4F/` 에 두고 Read 로 열어 판정한다. e2e 가 덮어쓴 다른 Task 증거 그림은 `git checkout -- docs/plans/evidence` 로 되돌린다(W4F 증거는 남긴다).

## 위험과 되돌리는 법

- 위험 1. 닉네임 묶음 주소의 경로 `/v1/users/nicknames` 가 `/v1/users/:userId/profile` 과 겹치지 않는지 본다. 깊이가 달라 Hono 가 가리지만, `:userId` 하나짜리 주소가 새로 생기면 겹친다. DB 시험에 두 주소를 함께 부르는 줄을 둔다.
- 위험 2. 결정 3 은 서버 묶음 ID 꼴 `like:<게시물>:<알림>` 에 기댄다. 서버가 이 꼴을 바꾸면 기기 판정이 조용히 ID 일치로만 돌아간다. 꼴은 `notification.db.test.ts` 253줄이 이미 붙잡고 있고, D4 단위 시험이 같은 꼴을 쓴다.
- 위험 3. 읽은 뒤 예전에 걸러졌던 좋아요(읽기 전 시각)가 다시 보이게 되면(나만 보기를 풀었을 때) 그 묶음은 읽음으로 남는다. 새로 일어난 좋아요가 아니므로 받아들인다. PR 본문에 적는다.
- 위험 4. D14 가설이 틀리면 결정 7 의 두 번째 갈래(앱 `useFeedOn` 고치기)로 간다. 그때 바꿀 파일은 `apps/mobile/src/ui/use-feed-on.ts` 와 `composition/account.ts` 이고 `explore.spec.ts`, `profile-follow.spec.ts` 를 함께 돈다.
- 위험 5. 알림 조립을 고치면 1차 화면 길(`loadNotifications`)도 지나간다. 1차 경로는 바꾸지 않고 `social-notifications.spec.ts` D12 와 1차 알림 e2e 로 확인한다.
- 되돌리기: 판 옮기기가 없어 PR 을 되돌리면 끝난다. 닉네임 묶음 주소는 `profile_follow` 스위치 뒤에 있다.
