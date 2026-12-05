# UX8 2차 출시 화면의 「AI 생성」 딱지 정리

## 목표

2차 출시 화면에 다시 들어온 검은 알약 「AI 생성」 딱지를 지운다.
UX2 가 1차 화면에 정한 규칙을 그대로 따른다.

## 기획자 지시 원문 (2026-12-04)

「AI생성도 제거해. 이거는 내 앱이고 굳이 표시 안해도 될 거 같은데 이거 법적으로 반드시 해야하는거 아니면 다 제거해. 모든 화면에서.」

## 결정 근거

- `plan_UX2.md` 「법적 판단」 절: 「AI 생성」 표시는 인공지능 기본법 제31조로 필수다.
- 그래서 사진 위 큰 딱지는 지우고, 큰 사진 바로 아래에 회색 작은 글자 「AI로 만든 이미지」 한 줄만 둔다.
- UX2 는 홈 카드 같은 작은 카드에서 딱지를 지우고 아무것도 두지 않았다. 카드를 누르면 여는 큰 화면에 한 줄이 있다.
- 공유 사본 그림 안에 서버가 굽는 작은 표시는 밖으로 나가는 그림이라 그대로 둔다.
- 문구는 `@nuno/generation` 의 `AI_IMAGE_NOTE` 를 다시 쓴다.

## 바꾼 곳

| 화면 | 바꾼 내용 |
| --- | --- |
| 홈 피드 큰 판(`feed-hero.tsx`) | 딱지 삭제 |
| 피드 카드(`feed-card.tsx`): 홈, 탐색, 챌린지, 남의 프로필 크게 보기 | 딱지 삭제 |
| 탐색 「추천」 트윈 룩 카드(`explore-look-card.tsx`) | 딱지 삭제 |
| 탐색 「코디」 격자(`explore-coordi.tsx`) | 딱지 삭제 |
| 남의 프로필 대표 룩 작은 사진, 「전체」 격자(`user/[userId]/index.tsx`) | 딱지 삭제 |
| 게시물 상세(`post/[postId].tsx`) | 딱지 삭제, 사진 아래 「AI로 만든 이미지」 |
| 남의 대표 룩 보기(`user/[userId]/featured.tsx`) | 큰 사진과 작은 사진 줄의 딱지 삭제, 큰 사진 아래 한 줄 |
| 남의 프로필 「룩북」 카드(`profile-lookbooks.tsx`) | 딱지 삭제, 사진 아래 한 줄 |
| 피팅룸 「룩북」 내 대표 룩 무대(`featured-look-stage.tsx`) | 딱지 삭제, 사진 아래 한 줄 |

## 확인 항목과 판정

| 번호 | 확인 항목 | 판정 | 근거 |
| --- | --- | --- | --- |
| A1 | `grep -rn "AI 생성" apps/mobile` 이 0건이다 | 통과 | grep 0건 |
| A2 | 홈 「추천」 의 큰 판과 피드 카드에 「AI 생성」 이 없다 | 통과 | `feed-posts.spec.ts` D9, `evidence/UX8/01-home-feed-hero-card.png` |
| A3 | 게시물 상세 사진 아래에 「AI로 만든 이미지」 가 있고 딱지가 없다 | 통과 | `feed-posts.spec.ts` D12, `02-post-detail-note.png` |
| A4 | 탐색 「추천」 카드와 「코디」 격자에 딱지가 없다 | 통과 | `explore.spec.ts`, `03-explore-recommended.png`, `04-explore-coordi-grid.png` |
| A5 | 남의 대표 룩 보기 큰 사진 아래에 한 줄이 있고, 큰 사진과 작은 사진 줄에 딱지가 없다 | 통과 | `profile-follow.spec.ts` D14, `05-user-featured-note.png` |
| A6 | 남의 프로필 「룩북」 카드 사진 아래에 한 줄이 있고 프로필에 딱지가 없다 | 통과 | `profile-follow.spec.ts` D16, `06-user-lookbook-note.png`, `09-user-profile-grid.png` |
| A7 | 내 대표 룩 무대 사진 아래에 한 줄이 있고 딱지가 없다 | 통과 | `lookbook-visibility.spec.ts` D10, `07-my-featured-stage-note.png` |
| A8 | 챌린지 카드와 둘레 피드 카드에 딱지가 없다 | 통과 | `08-challenge-card.png` |
| A9 | 피드 카드에 딱지를 되살리면 `feed-posts.spec.ts` D9 가 실패한다 | 통과 | 일부러 되살려 300번째 줄 `toHaveCount(0)` 실패 확인 뒤 원래대로 |
| A10 | `pnpm verify:fast` 와 관련 e2e 가 통과한다 | 통과 | 단위 571건, e2e 72건(feed-posts, lookbook-visibility, explore, profile-follow, challenge, wishlist-likes, home, ux7-stage-polish, tabs, lookbook) |
