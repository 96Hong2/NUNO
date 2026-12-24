# plan_UX58: 내가 올린 게시물을 마이에서 모아 보기

> 로드맵 밖 작업. 작성 2026-12-24, 상태: 완료, PR 208 로 머지(main d06b044)

## 무엇이 어긋나나

- 내가 올린 게시물을 모아 볼 화면이 없다. 홈 피드를 내려 찾아야 하고, 「나만 보기」 로 올린 게시물도 마찬가지다.
- plan_T19 결정 16 이 자리가 정해지지 않아 남겨 둔 것이다.

## 결정

- 마이 「내 룩북」 아래에 「내 게시물 N개」 줄을 둔다. 「게시물 저장」 처럼 피드가 열렸을 때만 있다.
- 누르면 「내 게시물」 화면이 열린다. 「저장」 화면과 같은 사진 3열 격자이고, 누르면 게시물 상세다. 삭제는 상세의 「더 보기」 에 있는 것을 쓴다.
- 서버 주소 `GET /v1/me/posts` 를 더한다. 판 42 의 `nuno_user_posts` 를 그대로 부르므로 새 판은 없다.
- 「저장」 화면의 목록 읽기와 격자를 `use-post-pages.ts`, `post-page-grid.tsx` 로 빼서 두 화면이 함께 쓴다.
- 버린 안: 「저장」 화면에 탭 더하기. 내가 올린 것은 저장한 것이 아니라 찾기 어렵다.

## DoD

- [x] O1 [e2e] 게시물 둘을 올린 계정의 마이에 「내 게시물 2개」 가 보이고, 누르면 두 게시물이 최근 순으로 보인다.
- [x] O2 [e2e] 「나만 보기」 로 올린 게시물도 있고, 남의 게시물은 없다.
- [x] O3 [e2e] 칸을 누르면 그 게시물 상세가 열린다. 거기서 삭제하고 돌아오면 목록과 마이의 수에서 빠진다.
- [x] O4 [e2e] 게시물이 없으면 「아직 올린 게시물이 없어요」, 읽지 못하면 까닭과 「다시 불러오기」 가 보인다.
- [x] O5 [e2e] 1차 출시 범위에서는 마이에 줄이 없고, 주소로 열면 닫힘 글만 보인다.
- [x] O6 [DB] `GET /v1/me/posts` 는 토큰이 없으면 401, 피드 스위치가 꺼지면 503 이고, 내 게시물만 커서로 이어 준다.
- [x] O7 [e2e] 「저장」 화면 시험(`post-saves`)이 그대로 통과한다.
- [x] O8 [명령] `pnpm verify:fast`, `pnpm test:db`, 관련 e2e 가 통과한다.

## 바꿀 파일

- `apps/api/src/feed/feed-routes.ts` 와 DB 시험, `apps/mobile/src/composition/feed.ts`, `apps/mobile/app/(tabs)/my.tsx`, `saved-posts.tsx`,
  새 `my-posts.tsx`, `src/ui/use-post-pages.ts`, `src/ui/post-page-grid.tsx`, `packages/feed`, `GLOSSARY.md`, 새 시험 `e2e/my-posts.spec.ts`.

## DoD 판정 (2026-12-24)

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| O1 | 통과 | `my-posts.spec.ts`, `evidence/UX58/O1-*.png` |
| O2 | 통과 | 같은 시험 |
| O3 | 통과 | 같은 시험 |
| O4 | 통과 | `evidence/UX58/O4-*.png` |
| O5 | 통과 | 같은 파일의 O5 |
| O6 | 통과 | `feed.db.test.ts` 「내 게시물」 과 「스위치」 D7 |
| O7 | 통과 | `post-saves.spec.ts`, `list-ends.spec.ts` |
| O8 | 통과 | 단위 692건, DB 460건, 관련 e2e |
