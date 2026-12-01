# T10 명령 출력: PR B 접수와 worker 의 트윈 사진

2026-12-02, 브랜치 `app/t10-worker`(PR A `app/t10-server` 위).
워크트리 포트: `COMPOSE_PROJECT_NAME=nuno-t10b`, DB 57491~57493, e2e API 8814, 웹 8824.
화면 변화가 없는 PR 이라 스크린숏 대신 명령 출력을 적는다.

## pnpm verify:fast

- 타입 검사: tsconfig 15개 통과
- 린트 경고 0, 경계 검사 위반 없음(597 모듈, 1877 의존)
- 단위 시험: 파일 51개, 시험 293개 통과
- 룰 색인 3개 확인

## pnpm test:db

- 판 옮기기: 0 → 22
- DB 시험 1/2(판을 옮긴 test-a): 파일 26개, 시험 258개 통과
- DB 시험 2/2(test-a 덤프를 넣은 test-b, 판 22, 판 옮기기 없이): 파일 26개, 시험 258개 통과
- 출시 DB 꼴: nuno_api 로 기능 스위치 5줄을 읽고, 시험 장치 7개가 모두 42501

`apps/api/src/generation/twin-reference.db.test.ts` 에 더한 시험(2034년 4~5월)

| DoD | 시험 |
| --- | --- |
| D1 | 사진 PUT 뒤 판 2 로 접수, 첫 차례 검사를 떨어뜨려 둘째 차례까지. 공급사 호출 2회, 두 `twinImage` 해시 = PUT 응답 해시 = 행 해시 |
| D2 | 같은 작업을 「내 룩북에 저장」 하면 `looks.twin_version` = manifest `twin.version` = 2 |
| D7 | 판 1 로 접수하면 공급사가 받은 바이트 해시 = 앱 `assets/twins/serin/base.jpg` 해시. 기본 사진이 없는 저장소의 worker 는 호출 0회, `failed`, `input_invalid` |
| D7 | 번호 칸이 없는 `twin {preset}` 은 판 1 로 받아 기본 사진을 넘김 |
| D9 | 남의 판 2, 없는 판 9, 다른 프리셋의 판 2, 모르는 프리셋, 판 0, 글자 "2", 객체가 아닌 칸 일곱 경우 모두 422 `invalid_twin`, 작업 0건, `gold_holds` 0건 |
| D10 | 행이 가리키는 파일 바이트를 바꾼 경우와 지운 경우 각각 호출 0회, `failed`, `input_invalid` |
| D11 | 「다른 룩북에 추가」 로 만든 룩의 `twin_version` = 원래 룩 = 2 |
| D11 | 새 DB 에 판 21까지 적용하고 룩 둘(manifest 판 1, 빈 manifest)을 넣은 뒤 판 22 적용: 둘 다 1. 시험 DB 의 `twin_version IS NULL` 0건 |

일부러 깨뜨려 확인: worker 가 예전처럼 빈 트윈 사진을 넘기게 바꾸면 위 시험 넷(D1, D7 두 개, D10)이 실패했다
(파일 1개 실패, 시험 4개 실패, 254개 통과). 되돌린 뒤 다시 돌려 모두 통과했다.

기존 DB 시험 14개 파일에는 `seedPresetTwins(store)` 준비 한 줄과 import 한 줄만 더했다. 단언은 바꾸지 않았다.

## pnpm e2e

- 122개 통과, 실패 0(9.0분)
- `scripts/e2e-api.mjs` 가 띄우기 전에 프리셋 기본 사진 여섯을 넣고, 스위치 `twin_reference_upload` 를 켠다.
  앱은 아직 판 번호를 보내지 않아(판 1) 기존 「이대로 입히기」 e2e 가 기본 사진으로 그대로 돈다.
