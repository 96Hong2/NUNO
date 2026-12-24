# plan_UX44: 작은 버튼을 조금 빗나가게 눌러도 눌리게 하기

> 로드맵 밖 작업. 작성 2026-12-23, 상태: 완료(PR 205, main 9bc54c2)

## 무엇이 어긋나나

- 애플이 권하는 누르는 범위는 44포인트인데, 보이는 크기만큼만 눌리는 작은 버튼이 많다.
  「내 댓글 삭제」 는 23x17, 「트윈 마켓」 하트는 28x28, 체형 편집 「+」 와 「-」 는 32x32 다.
- 「트윈 마켓」 하트를 조금 빗나가게 누르면 아무 일이 없거나 그 상품의 「입어 보기」 가 켜진다
  (`evidence/UX44/market-and-comment.jpg` 첫째).

## 결정

- 보이는 크기와 자리는 그대로 두고 누르는 범위(`hitSlop`)만 넓힌다.
- 이웃 버튼과 겹치지 않게 옆은 간격의 절반까지만 넓힌다.
- 웹에는 이 값이 듣지 않아 지금과 같다. 그래서 확인은 시뮬레이터로 한다.

## DoD

- [x] T1 [iOS] 「트윈 마켓」 하트의 바깥 4포인트 자리를 누르면 하트가 눌리고 「입어 보기」 는 켜지지 않는다.
- [x] T2 [iOS] 「내 댓글 삭제」 글자의 9포인트 아래를 누르면 삭제 확인 시트가 뜬다.
- [x] T3 [명령] `pnpm verify:fast` 와 전체 e2e 가 통과한다.

## 바꿀 파일

- `apps/mobile/app/twin-market/index.tsx`, `twin/body.tsx`, `(tabs)/my.tsx`, `(tabs)/wish.tsx`.
- `apps/mobile/src/ui/` 의 `comment-sheet.tsx`, `explore-coordi.tsx`, `explore-users.tsx`, `worn-items-sheet.tsx`,
  `featured-look-stage.tsx`, `feed-card.tsx`, `lookbook-visibility-sheet.tsx`, `home-market-row.tsx`.
