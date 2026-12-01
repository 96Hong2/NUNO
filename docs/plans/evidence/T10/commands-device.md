# T10 PR D 명령 결과 (2026-12-02, 브랜치 app/t10-device)

포트: COMPOSE_PROJECT_NAME=nuno-t10d, NUNO_DB_PORT=57591, NUNO_TEST_DB_PORT=57592, NUNO_TEST_RESTORE_PORT=57593, NUNO_E2E_API_PORT=8815, NUNO_E2E_PORT=8825

| 명령 | 결과 |
| --- | --- |
| `pnpm verify:fast` | 타입 검사 tsconfig 15개, 린트, 경계 검사(610 모듈), 패키지 모양, 단위 시험 53파일 299건, 룰 색인 모두 통과 |
| `pnpm test:db` | 새 DB 26파일 258건 통과, 덤프 복원본 26파일 258건 통과 |
| `pnpm e2e` | 127건 통과, 실패 0 (9.9분). `twin-reference.spec.ts` 3건 포함 |

## twin-reference.spec.ts 판정

- D3: 가입 전 「얼굴 폭」 4 로 「저장」, 「이대로 입히기」 가입 시트까지 `/v1/twin-references` 요청 0건. `D3-saved-before-signup.png`
- D4: 가입 뒤 첫 접수에서 PUT 1건(201). 응답 sha256 = `twin_reference_sets` 행 sha256, 응답 판 2 = 입력 목록 `twin.version` = `looks.twin_version`. `D4-result-after-upload.png`
- D5: 다른 옷으로 접수하면 `GET …/latest` 1건, PUT 0건, 판 2. 접수 응답을 끊은 뒤 다시 만들기를 누르면 같은 요청 ID 로 조회만 하고 PUT 0건, 서버 접수 1건, 판 2. `D5-unanswered-notice.png`
- D6: 가입한 상태에서 「얼굴 폭」 -4 로 「저장」 하면 접수 전에 PUT 1건(201), 행 +1, 응답 판 3. 다음 접수는 PUT 0건, 판 3. `D6-saved-after-signup.png`
- D13: D6 저장 전후 홈 무대 `img src` 같음, D4 룩 결과 파일 sha256 같음. 「피팅룸」 「룩북」 칸의 「모든 룩」 에서 D4 룩 사진(1 / 1)이 열린다. `D13-home-stage-unchanged.png`, `D13-lookbook-after-save.png`
- D14: PUT 500, 422 `twin_image_blocked`, 429 `twin_reference_daily_limit` 마다 「화면 문구」 표 알림, 접수 요청 0건, 작업 0건, `/v1/gold` 응답 그대로. 접수 422 `invalid_twin` 은 서로 다른 요청 ID 로 2건 뒤 「완성 룩 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요」. `D14-*.png`
- D19(올라간 사진): 판 2(얼굴 폭 4)와 판 3(얼굴 폭 -4) 파일을 같은 값의 무대 그림과 견준 채널 평균 절대 차이 0.14%, 0.14%(상한 4%). 처음 값 무대와의 차이 0.20%, 0.19% 보다 작다. 파일 이름 해시 = 파일 sha256. `D19-uploaded-compare.json`, `D19-uploaded-v2-face4.jpg`, `D19-uploaded-v3-face-4.jpg`
- D20: 키만 6cm 늘려 저장한 트윈은 가입과 접수까지 `/v1/twin-references` 요청 0건, 입력 목록과 서버 작업 `twin.version` 1, 행 0건. `D20-height-only-result.png`
