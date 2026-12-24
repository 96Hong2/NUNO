# plan_UX59: 한 문장 게시물에서 같은 문장을 한 번만 보이기

> 로드맵 밖 작업. 작성 2026-12-24, 상태: 완료, PR 208 로 머지(main d06b044)

## 무엇이 어긋나나

- 게시물 제목은 글의 첫 문장이다. 글이 한 문장뿐이면 게시물 상세에 같은 문장이 제목과 본문으로 두 번 보인다.

## 결정

- 제목이 글 전체와 같으면(끝의 마침표만 다르면) 상세에서 본문을 그리지 않는다.
- 글이 두 문장 이상이거나 40자가 넘어 제목이 잘렸으면 지금처럼 본문을 다 보인다.
- 서버에 저장한 글은 바꾸지 않는다.

## DoD

- [x] B1 [e2e] 「크림 니트로 출근했어요.」 한 문장 게시물 상세에 그 문장이 한 번만 보인다.
- [x] B2 [e2e] 두 문장 게시물은 제목과 본문이 모두 보인다.
- [x] B3 [단위] 40자가 넘는 한 문장, 줄바꿈이 있는 글, 마침표가 여럿인 글의 판정이 맞다.
- [x] B4 [명령] `pnpm verify:fast` 와 관련 e2e 가 통과한다.

## 바꿀 파일

- `packages/feed/src/domain/feed.ts` 와 시험, `apps/mobile/app/post/[postId].tsx`, `e2e/my-posts.spec.ts`.

## DoD 판정 (2026-12-24)

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| B1 | 통과 | `my-posts.spec.ts` B1, `evidence/UX59/B1-one-sentence.png` |
| B2 | 통과 | `evidence/UX59/B2-two-sentences.png` |
| B3 | 통과 | `feed.test.ts` `postBodyBelowTitle` |
| B4 | 통과 | 단위 692건, `feed-posts`, `post-touchups`, `challenge` |
