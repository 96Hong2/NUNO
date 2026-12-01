# T10 명령 출력

## PR A: 서버 트윈 기준 사진과 판 번호 (2026-12-02, 브랜치 app/t10-server)

워크트리 포트: `COMPOSE_PROJECT_NAME=nuno-t10a`, DB 57191~57193, e2e API 8811, 웹 8821.

### pnpm verify:fast

- 타입 검사: tsconfig 15개 통과
- 린트 경고 0, 경계 검사 위반 없음(597 모듈)
- 단위 시험: 파일 51개, 시험 293개 통과
- 룰 색인 3개 확인

### pnpm test:db

- 판 옮기기: 0 → 22
- DB 시험 1/2(판을 옮긴 test-a): 파일 26개, 시험 252개 통과
- DB 시험 2/2(test-a 덤프를 넣은 test-b, 판 22, 판 옮기기 없이): 파일 26개, 시험 252개 통과
- 출시 DB 꼴: nuno_api 로 기능 스위치 5줄을 읽고, 시험 장치 7개가 모두 42501

`apps/api/src/generation/twin-reference.db.test.ts` 가 판정한 것

| DoD | 시험 |
| --- | --- |
| D8 | 검사에 걸린 사진은 422 `twin_image_blocked`, 검사 1회, 행 0건, `u/<사용자>/twin/` 파일 0개. 통과 사진은 검사 1회, 201, 판 2 |
| D12 | 외래 키 `confdeltype = c`. 사진 둘을 올린 사용자를 `nuno_deletion_confirm` 과 `u/<사용자>/` 접두어 삭제로 확정하면 행 0건, 파일 0개, 프리셋 행 여섯 남음 |
| D21 | 같은 `paramsHash` 두 번은 행 1건 판 2, 다른 값은 3, 다른 사용자는 2 |
| D21 | 첫 판 PUT 둘 동시: 다른 값이면 201 둘과 판 2, 3. 같은 값이면 201 과 200, 판 2 하나 |
| D21 | 하루 상한 20 뒤 21번째는 429, 검사 호출 20 그대로. 다음 날은 201 |
| D21 | 정지 계정: PUT 401, 검사 0회. `nuno_add_twin_reference` 는 `account_inactive`, 행 0건 |
| D21 | 마지막 판 파일을 지우거나 바꾸면 `latest` 가 null, 같은 `paramsHash` PUT 이 새 판 3, 4 |

`apps/api/src/account/deletion.db.test.ts` 외래 키 목록 시험에 `twin_reference_sets.user_id` CASCADE 한 줄을 더해 통과했다.

### D22: 출시 설정 API

`release-config.test.ts` 「출시 설정 API 에 가짜 이미지 검사를 꽂으면 시작하지 않고, 실제 검사면 오류가 없다」 통과.

```
$ NUNO_RELEASE=1 NUNO_PUBLIC_API_URL=https://api.example.com DATABASE_URL=… NUNO_FILE_URL_SECRET=x node src/composition/main.ts
출시 설정(NUNO_RELEASE=1)으로 API 를 시작하지 않는다:
- API 에 트윈 사진 올리기의 실제 이미지 검사 어댑터가 없다(가짜 검사)
exit=1
```

### 프리셋 사진 넣기 명령

```
$ NUNO_RESULT_DIR=<임시 폴더> NUNO_FILE_URL_SECRET=x pnpm --filter api seed-preset-twins
프리셋 트윈 기본 사진 6장을 넣었다: preset/yuna/1.jpg, preset/harin/1.jpg, preset/serin/1.jpg, preset/moa/1.jpg, preset/lulu/1.jpg, preset/noel/1.jpg
```

넣은 파일과 앱 `assets/twins/<프리셋>/base.jpg` 를 `cmp` 로 견줘 같았다.

### pnpm e2e

- 122개 통과, 실패 0(8.5분). 화면 변화가 없는 PR 이라 기존 e2e 가 깨지지 않는지만 봤다.
