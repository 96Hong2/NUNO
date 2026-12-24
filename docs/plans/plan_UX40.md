# plan_UX40: 시트가 떠 있으면 화면 읽어 주기가 시트 안만 읽게 하기

> 로드맵 밖 작업. 작성 2026-12-23, 상태: W3(실기기) 말고 완료(PR 204, main 40f9109)

## 무엇이 어긋나나

- 아이폰에서 화면 읽어 주기(VoiceOver)를 켜고 시트를 열면, 시트에 가려 보이지 않는 뒤 화면의 버튼도 읽힌다.
  「프로필 편집」 시트가 떠 있는데 뒤의 「설정」, 「내 골드」, 「충전」 이 접근성 목록에 있었다(`evidence/UX40/sheet-a11y.txt`).
- 두 손가락으로 Z 를 그리는 닫기 손짓도 듣지 않는다.

## 결정

- 시트 부품 `OverlaySheet` 와 피팅룸 「+」 메뉴의 바깥 층에 `accessibilityViewIsModal` 과 `onAccessibilityEscape` 를 준다.
- 하단 탭은 시트 밖에 있고 시트가 떠 있어도 누를 수 있어 그대로 읽힌다.
- 아이폰의 `Modal` 로 여는 시트는 시스템이 이미 처리해 고치지 않는다.

## DoD

- [x] W1 [iOS] 시트가 떠 있을 때 시트 층의 읽기 제한 값이 켜져 있고, 뒤 화면 요소가 그 층의 형제다.
- [x] W2 [명령] `pnpm verify:fast` 와 전체 e2e 가 통과한다.
- [ ] W3 [iOS 실기기] VoiceOver 를 켜고 시트를 열면 시트 안만 읽고, Z 손짓으로 닫힌다.

## 바꿀 파일

- `apps/mobile/src/ui/overlay-sheet.tsx`, `fitting-plus-menu.tsx`.

## 확인하지 못한 것

- W3 은 시뮬레이터에 VoiceOver 가 없어 보지 못했다. W1 은 디버거로 값을 읽어 확인했다.
