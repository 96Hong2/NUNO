# plan_UX45: 올해가 아닌 게시물 날짜에 연도 붙이기

> 로드맵 밖 작업. 작성 2026-12-23, 상태: 완료(PR 205, main 9bc54c2)

## 무엇이 어긋나나

- 게시물 상세의 날짜는 늘 「12월 23일」 꼴이다. 해가 바뀌면 지난해 글인지 올해 글인지 알 수 없다.

## 결정

- 한국 날짜로 올해 올린 글은 지금처럼 「12월 23일」, 아니면 「2025년 12월 23일」 로 쓴다.
- 알림은 보여 주는 기간이 짧고, 공유 링크 카드는 만료일이 함께 있어 그대로 둔다.
- 옷 상세의 「수정」 버튼도 누르는 범위를 44포인트로 넓힌다(UX44 에서 빠진 자리).

## DoD

- [x] K1 [e2e] 올해 올린 게시물의 상세에는 월과 일만 보인다.
- [x] K2 [e2e] 앞선 해에 올린 게시물의 상세에는 연도까지 보인다.
- [x] K3 [명령] `pnpm verify:fast` 와 전체 e2e 가 통과한다.

## 바꿀 파일

- `packages/feed/src/domain/feed.ts`, `apps/mobile/src/composition/feed.ts`, `apps/mobile/app/post/[postId].tsx`,
  `garment/[id].tsx`, 새 시험 `e2e/post-year.spec.ts`.
