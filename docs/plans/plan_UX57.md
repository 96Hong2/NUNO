# plan_UX57: 만드는 중 화면이 없는 알림을 약속하지 않게 하기

> 로드맵 밖 작업. 작성 2026-12-24, 상태: DoD 통과, PR 대기

## 무엇이 어긋나나

- 완성 룩을 만드는 중 화면에 「다 되면 알림을 보내 드려요」 가 보인다. 휴대폰 푸시 알림은 아직 없다(Apple 개발자 가입 뒤 붙인다).
- 앱을 닫고 기다리는 사용자는 아무 소식도 받지 못한다. 결과는 홈의 종 버튼으로 여는 「알림」 에 있다.

## 결정

- 문구를 「화면을 닫아도 계속 만들어요. 다 되면 홈의 「알림」에서 볼 수 있어요」 로 바꾼다.
- 푸시를 붙이는 묶음(T7 D16)에서 옛 문구로 되돌린다.

## DoD

- [x] N1 [e2e] 만드는 중 화면에 새 문구가 두 줄 안에 보인다.
- [x] N2 [e2e] 화면을 닫고 다 되면 홈의 「알림」 에 그 완성 룩 줄이 있다.
- [x] N3 [명령] `pnpm verify:fast` 와 관련 e2e 가 통과한다.

## 바꿀 파일

- `packages/generation/src/domain/generation.ts` 와 그 시험, `e2e/make-look-v27.spec.ts`, `GLOSSARY.md`.

## DoD 판정 (2026-12-24)

| 번호 | 판정 | 증거 |
| --- | --- | --- |
| N1 | 통과 | `make-look-v27.spec.ts` UX57, `evidence/UX57/N1-making-note.png`(한 줄) |
| N2 | 통과 | 같은 시험, `evidence/UX57/N2-notification-row.png` |
| N3 | 통과 | 단위 692건, `make-look-v27` 전체 |
