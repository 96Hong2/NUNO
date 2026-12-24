# plan_UX37: 아이폰을 눕혀도 세로 화면 그대로 두기

> 로드맵 밖 작업. 작성 2026-12-23, 상태: 완료(PR 203, main cc6ae9c)

## 무엇이 어긋나나

- 아이폰의 「화면 회전 잠금」 을 끄고 휴대폰을 눕히면 앱도 가로로 돈다. 피팅룸의 트윈이 아주 작아지고,
  「코디 추천」 이 「옷 비우기」 를, 「이대로 입히기」 가 「조정하기」 를 덮는다(`evidence/UX37/before-landscape.jpg`).
- `app.json` 에 `orientation` 이 없어 아이폰 설정이 네 방향을 모두 허용한 채 만들어졌다.
- 와이어프레임과 시안에는 가로 화면이 없다.

## 결정

- `app.json` 의 `orientation` 을 `portrait` 로 둔다. 아이폰과 안드로이드에 함께 걸린다.
- 가로 화면을 따로 그리지 않는다.

## DoD

- [x] P1 [iOS] 「홈」, 「피팅룸」, 「탐색」 에서 휴대폰을 왼쪽이나 오른쪽으로 눕혀도 화면이 세로 그대로다.
- [x] P2 [명령] `app.json` 으로 만들어지는 아이폰 설정의 허용 방향에 가로가 없다.
- [x] P3 [명령] `pnpm verify:fast` 가 통과한다.

## 바꿀 파일

- `apps/mobile/app.json`.

## DoD 판정(2026-12-23)

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| P1 | 통과(시뮬레이터) | `evidence/UX37/after-landscape.jpg`. 앞 세 장은 왼쪽, 넷째 장은 오른쪽으로 눕힌 때다 |
| P2 | 통과 | `expo config --type introspect` 의 `UISupportedInterfaceOrientations` 가 세로 둘뿐이다 |
| P3 | 통과 | `verify:fast` 통과. 웹은 이 설정을 쓰지 않아 e2e 는 돌리지 않았다 |
