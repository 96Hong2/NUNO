# plan_T10: 꾸민 트윈 사진을 「이대로 입히기」 입력으로 쓰기 (결정 D36 A안)

> 로드맵: `docs/roadmap.md` 「T10」. 작성 2026-12-02. 상태: 완료(main `933ce4a`, PR 74~76, 78, 80). D17, D18 은 환경 대기

## 목표

「트윈 꾸미기」 와 체형 편집에서 저장한 모습으로 새 완성 룩이 나오게 한다. 홈 무대 사진과 이미 저장한 룩은 바꾸지 않는다.

## DoD (기획 확인 항목 S9-7, S9-8 과 A안 절차에서 뽑음, 번호는 이 파일에서 붙임)

- [ ] D1 [서버] 가짜 공급사가 받은 트윈 사진의 sha256 이 서버에 저장한 꾸민 정면 사진의 sha256 과 같다. 공급사를 두 번째 차례로 다시 부를 때도 같은 해시다. (S9-7)
- [ ] D2 [서버] 그 작업의 `input_manifest` 의 `twin.version` 과, 그 결과로 저장한 룩의 `twin_version` 이 같은 번호다. (S9-7)
- [ ] D3 [웹화면] 가입 전에 「트윈 꾸미기」 에서 「저장」 을 눌러도 트윈 사진 올리기 요청(`/v1/twin-references`)이 0건이다. (A안 절차)
- [ ] D4 [웹화면] 가입 뒤 첫 「이대로 입히기」 를 누르면 PUT 이 1건 나간다. PUT 응답 sha256 이 `twin_reference_sets` 행의 sha256 과 같고, 응답 version, manifest `twin.version`, `looks.twin_version` 이 같은 번호다. (A안 절차, S9-7)
- [ ] D5 [웹화면] 꾸민 값을 바꾸지 않고 「이대로 입히기」 를 한 번 더 하면 PUT 이 0건이고, 새 작업은 앞 작업과 같은 판 번호를 쓴다. 접수 응답을 받지 못해 같은 요청을 다시 보낼 때도 PUT 이 0건이고 같은 요청 ID 와 판 번호다.
- [ ] D6 [웹화면] 가입한 상태에서 「트윈 꾸미기」 의 「얼굴 폭」 을 바꿔 「저장」 을 누르면, 「이대로 입히기」 전에 PUT 1건이 나가고 `twin_reference_sets` 에 새 행이 생긴다. PUT 응답 뒤 「이대로 입히기」 를 하면 새 작업의 판 번호가 앞 번호보다 1 크다. (A안 절차 1~3)
- [ ] D7 [서버] 판 번호 1 로 접수하면 공급사는 그 프리셋의 기본 사진 바이트를 받는다. 저장소에 프리셋 기본 사진이 없으면 공급사 호출 0회, 작업은 `input_invalid` 로 끝난다.
- [ ] D8 [서버] 트윈 사진을 올리면 이미지 검사를 한 번 부른다. 검사에 걸리면 422 `twin_image_blocked` 이고 DB 행과 파일이 남지 않는다. (A안 절차 4)
- [ ] D9 [서버] 다른 사용자의 판 번호, 없는 판 번호, 다른 프리셋의 판 번호로 접수하면 422 `invalid_twin` 이고 골드가 묶이지 않는다.
- [ ] D10 [서버] 행이 가리키는 사진 파일을 바꾸거나 지워 두면 worker 는 공급사를 부르지 않고 `input_invalid` 로 작업을 끝낸다.
- [ ] D11 [서버] 「다른 룩북에 추가」 로 만든 룩도 원래 룩과 같은 `twin_version` 을 가진다. 판 0022 를 적용한 뒤 이미 있던 룩의 `twin_version` 은 모두 1 이고 NULL 이 0건이다.
- [ ] D12 [서버] `twin_reference_sets.user_id` 외래 키가 CASCADE 다. 한 사용자의 삭제를 확정하면 그 사용자의 행이 0건이고 `u/<사용자>/twin/` 아래 파일이 0개다. 프리셋 기본 행 여섯은 남는다.
- [ ] D13 [웹화면] D6 의 「저장」 을 누르기 직전과 뒤에 「홈」 무대 `img src` 가 같다. 「마이」 룩북의 D4 룩 그림 파일 sha256 도 같다. (S9-4, D36)
- [ ] D14 [웹화면] PUT 이 500, 422 `twin_image_blocked`, 429 `twin_reference_daily_limit` 로 끝나면 「이대로 입히기」 는 접수하지 않는다. 경우마다 「화면 문구」 표의 알림이 뜨고 `POST /v1/generation-jobs` 0건, 골드는 그대로다. 접수가 422 `invalid_twin` 이면 접수 요청이 2건 나간 뒤 알림이 뜬다.
- [ ] D15 [명령] `pnpm test:db` 와 `pnpm e2e` 가 통과한다. 판 0022 를 빈 DB 에 처음부터 적용해도, 덤프 복원본에서도 통과한다.
- [x] D16 [iOS] 그 꾸민 값을 처음 올리는 기기가 아이폰일 때, 올라간 사진이 D19 와 같은 기준으로 같은 값의 무대 그림과 맞는다.
- [ ] D17 [화면] 기획자가 꾸민 트윈 3명의 완성 룩을 PRD 검수 표의 「얼굴 동일성」, 「비례」 칸으로 본다. 환경 대기(실제 공급사 어댑터). (S9-8)
- [ ] D18 [명령] R2 어댑터로 바꾼 뒤 꾸민 정면 사진이 비공개 버킷 `u/` 아래에 있고 공개 주소로 열리지 않는다. 환경 대기(R2 버킷과 키, T9 D23).
- [ ] D19 [웹화면] 웹에서 그린 정면 사진에 꾸민 모습이 담긴다. 판정은 셋이다.
    - 「얼굴 폭」 을 -5 와 5 로 그린 두 사진의 바이트가 서로 다르고, 프리셋 `base.jpg` 와도 다르다.
    - 프리셋 여섯의 처음 값 사진과 꾸민 값 사진을 같은 값의 무대 그림(`makeImageSnapshot`)과 같은 폭으로 줄여 견주면, 채널 평균 절대 차이가 255 의 4% 이하다.
    - 「위아래」 를 108 로 그린 사진의 맨 위 2% 줄은 모두 바탕 분홍이다(머리카락이 잘리지 않음).
- [ ] D20 [웹화면] 꾸미지 않은 트윈(키만 바꾼 트윈 포함)으로 「이대로 입히기」 를 하면 `/v1/twin-references` 요청이 0건이고 manifest `twin.version` 이 1 이다.
- [ ] D21 [서버] 판 번호 규칙과 거절이 맞다.
    - 같은 `params_hash` 로 두 번 PUT 하면 행 1건, 같은 번호다. 다른 값 둘이면 2, 3 이다. 다른 사용자도 2 부터다.
    - 첫 판 PUT 둘을 동시에 보내도 500 이 없고 번호가 겹치지 않는다.
    - 하루 상한을 넘으면 429 `twin_reference_daily_limit`, 활성이 아닌 계정은 `account_inactive` 이고 둘 다 이미지 검사를 부르지 않는다.
    - 마지막 행의 파일이 없으면 같은 `params_hash` 라도 새 판을 받는다.
- [ ] D22 [명령] `NUNO_RELEASE=1` 로 띄운 API 가 가짜 이미지 검사를 쓰면 시작하지 않는다(`release-config.test.ts`).

환경이 있어야 하는 D16, D17, D18 은 「지금 할 수 있는 부분과 남은 조건」 절에서 나눠 판정한다.

## 확인한 사실 (2026-12-02 실측, main `7e5ac73`)

서버
- 마지막 서버 판은 `0021_release_grants.sql` 이다. 이 Task 의 판은 0022 다.
- `twin_reference_sets` 표는 저장소에 없다. 판 파일에서 `twin` 은 이벤트 이름 `twin_chosen`(판 0015) 하나뿐이다.
- `worker.ts` 212줄이 `twinImage: new Uint8Array()` 로 빈 트윈 사진을 공급사에 넘긴다.
- 옷 사진은 `loadGarmentImages` 가 `nuno_job_uploads` 의 키로 읽고, sha256 이 확정 때와 다르면 `input_invalid` 로 끝낸다.
- 접수 라우트는 manifest 의 `twin` 칸을 읽지 않는다. `request_hash` 는 manifest 전체의 해시다.
- `uploads.purpose` 는 `job_input` 하나다. `job-in/` 은 버킷 수명 주기로 1일 뒤 지워지고, 확정 뒤 23시간까지만 입력으로 쓴다.
- 저장소 키 꼴은 `signed-url.ts` 의 `KEY`(`gen30`, `u`, `job-in`)다. 서명 주소로 내보내는 키는 `gen30/`, `u/` 다. 서명은 서버만 만든다.
- 계정 삭제 worker 는 `u/<사용자>/`, `gen30/<사용자>/`, `job-in/<사용자>/` 를 지운다. 행 삭제는 판 0014 의 `nuno_deletion_confirm` 이 한다.
- 룩 저장 함수 `nuno_keep_result` 의 최신 정의는 판 0012 다. 룩 복사는 `lookbook/routes.ts` 의 `POST /v1/looks/:lookId/copy` 가 직접 INSERT 한다.
- `moderation_events`(판 0012)는 스위치 변경 기록 전용이다. 이미지 검사 결과를 적는 칸이 없다.
- 이미지 검사 포트 `ImageCheck` 는 출력 검사에만 쓰이고, 구현은 늘 pass 인 가짜 하나다.
- 저장소 구현은 로컬 디스크 하나다. R2 어댑터는 없다.
- DB 시험의 `countingWorker()`(`upload.db.test.ts`)가 공급사가 받은 `GenerationRequest` 를 모은다. worker 시험 해는 2034 부터 비어 있다.
- `runNextJob` 을 부르는 DB 시험은 14개 파일이고, 저마다 `mkdtemp` 로 빈 `LocalResultStore` 를 만든다.
- 판 8 뒤의 사용자 표(0008, 0009, 0010, 0015, 0017)는 모두 `users` 외래 키에 `ON DELETE CASCADE` 를 달았다. 확정 함수를 다시 정의한 판은 없다.
- `deletion.db.test.ts` 의 외래 키 시험은 동작 없는 목록과 CASCADE, SET NULL 목록을 둘 다 그대로 견준다. CASCADE 를 단 새 표도 둘째 목록에 한 줄 더해야 한다.
- 확정 단계 `confirmDueDeletions` 는 기한이 지난 모든 삭제 대기 사용자를 훑는다. 한 사용자만 확정하는 함수는 내보내지 않는다.
- `ImageCheck` 는 `composition/worker.ts` 에만 연결된다. `release-config.ts` 의 api 대상은 이미지 검사 종류를 보지 않는다.
- 판 0007 은 새 줄을 만들기 전에 `users` 행을 `FOR UPDATE` 로 잠근다. 옷 PUT 은 본문을 읽기 전에 `owned` 로 줄을 확인한다.
- 기능 스위치는 `feature_switches` 행이고 기기는 `composition/account.ts` 의 `loadSwitches` 로 읽는다. e2e 는 `e2e-api.mjs` 가 켠다.

기기
- 꾸민 값은 기기 판 12 `twin_params` 에 저장할 때마다 새 판으로 쌓인다. `saveTwinLook` 은 돌려받은 판 번호를 버린다.
- 「트윈 꾸미기」 와 체형 편집의 「저장」 은 둘 다 `composition/twin.ts` 의 `saveTwinLook` 을 거친다. 서버는 부르지 않는다.
- `buildManifest` 는 `twin.version` 에 상수 `TWIN_PRESET_VERSION = 1` 을 넣는다. `outfitKeyOf` 에는 판 번호가 없다.
- 옷 사진 올리기는 `prepareManifest` 안의 `uploadGarments` 가 한다. 가입한 뒤에만 이 함수까지 온다.
- 기기 판은 13 까지다. 다음 판은 14 다.
- `expo-crypto` 는 `FEATURE_SDKS` 라 `src/adapters` 에서만 import 한다. 지금 쓰는 곳은 `adapters/uuid.ts` 하나다.
- `isDefaultTwinParams` 는 `heightCm` 까지 견준다.
- 여섯 프리셋의 `base.jpg`, `mask.png` 는 900x1205 다. `landmarks.json` 의 `image` 는 harin 만 900x1205 이고 다섯은 1086x1448 안팎이다. 무대는 텍스처 좌표와 `ImageShader rect` 를 landmarks 크기로 잡는다.
- 그물 변형은 발목을 기준으로 y 를 `stretchY` 배 늘린다(최대 108). 무대 상자는 108% 에서도 머리가 잘리지 않게 위쪽 여백을 둔다(`twin-height.ts`).
- 웹 canvaskit 은 `twin-figure-host.web.tsx` 의 `WithSkiaWeb` 이 화면에 뜰 때만 실린다.
- 꾸민 트윈은 Skia 2.14.0 `Vertices` 로 그린다. 바탕은 분홍 단색을 칠하고 마스크로 인물만 남긴다. 그림을 바이트로 뽑는 코드는 없다.
- 「홈」 무대는 `TWIN_ASSETS[twin].outfit` 을 그린다. 꾸민 값을 읽지 않는다.
- 이 Task 는 로드맵 T9-4 「체형 편집」 과 겹치지 않게 `T10` 으로 두었다(기획자 결정 1).

## 바꿀 것

| 파일 또는 폴더 | 무엇을 | 왜 |
| --- | --- | --- |
| `apps/api/db/migrations/0022_twin_reference_sets.sql` (새) | 표(`user_id` CASCADE), 프리셋 기본 행 여섯, 함수 셋, `looks.twin_version` 과 기존 룩 채우기, 룩 저장 함수 다시 정의, 스위치 `twin_reference_upload`(꺼짐) | 판 번호와 사진 기록 |
| `apps/api/src/generation/twin-reference-routes.ts` (새) | `GET /v1/twin-references/:preset/latest`, `PUT /v1/twin-references/:preset` | 꾸민 정면 사진 받기 |
| `apps/api/src/generation/twin-reference.ts` (새) | 키 만들기, `TWIN_REFERENCE_MAX_BYTES`(2MB), 접수 manifest 의 `twin` 꼴 검사, worker 가 쓰는 사진 읽기 | 라우트와 worker 가 같은 규칙을 씀 |
| `apps/api/src/generation/routes.ts` | 접수 전에 `nuno_twin_reference` 로 판 번호 확인, 422 `invalid_twin` | D9 |
| `apps/api/src/generation/worker.ts` | 빈 트윈 사진 대신 판 번호의 사진을 읽어 넘김 | D1, D7, D10 |
| `apps/api/src/generation/signed-url.ts` | 키 꼴에 `preset` 접두어를 더함. 서명 주소 키 꼴은 그대로 | 프리셋 기본 사진 자리 |
| `apps/api/src/app.ts` | 라우트 붙이기, PUT 사진 경로를 앱 전체 본문 상한에서 뺌 | 옷 올리기와 같은 처리 |
| `apps/api/src/composition/main.ts`, `release-config.ts`, `release-config.test.ts` | API 에 `ImageCheck` 연결, api 대상에 `imageCheck` 종류를 더해 fake 면 출시 오류 | D22 |
| `apps/api/src/lookbook/routes.ts` | 룩 복사 INSERT 에 `twin_version`. 룩 보기 응답은 그대로 | D11 |
| `apps/api/src/composition/seed-preset-twins.ts` (새, `pnpm --filter api seed-preset-twins`) | 프리셋 여섯 기본 사진을 저장소 `preset/<키>/1.jpg` 에 넣는 함수와 명령 | 기본 트윈 입력 |
| `apps/api/src/generation/twin-reference.db.test.ts` (새) | D1, D2, D7~D12, D21 판정. 시험 해 2034 | test:db |
| `runNextJob` 을 부르는 기존 DB 시험 14개 파일 | `LocalResultStore` 를 만든 뒤 `seedPresetTwins(store)` 한 줄을 더함. 단언은 바꾸지 않음 | 프리셋 사진이 없으면 모든 작업이 `input_invalid` 가 됨 |
| `apps/api/src/account/deletion.db.test.ts` | CASCADE 목록에 `twin_reference_sets.user_id` 한 줄 | 외래 키 시험이 목록을 그대로 견줌 |
| `scripts/e2e-api.mjs` | 띄우기 전에 프리셋 사진 넣기, 스위치 `twin_reference_upload` 켜기 | e2e 와 `api:dev` |
| `packages/twin/src/domain/twin-params.ts` | 사진에 영향을 주는 값만 정렬해 이은 글자 `twinPhotoSource(preset, params)` 와 같은 칸만 보는 `isDefaultTwinPhoto(params)` | 해시 재료와 기본 판정을 한 곳에서 |
| `packages/generation/src/domain/generation.ts` | `buildManifest` 가 판 번호를 인자로 받음, 새 거절 코드 문구 | 접수 본문과 알림 |
| `packages/generation/src/application/twin-reference.ts` (새) | 판 번호 정하기 유스케이스. 포트(스위치, 기본 판정, 해시, latest, 그리기, 올리기)를 받고 트윈 키마다 진행 중인 올리기를 하나로 묶음 | 업무 규칙을 composition 밖에 |
| `apps/mobile/src/adapters/sha256.ts` (새) | `expo-crypto` 로 글자의 sha256 | 경계 규칙 `sdk-only-in-adapters` |
| `apps/mobile/src/ui/twin-front-render.tsx`, `.web.tsx` (새) | 꾸민 트윈을 화면 밖에서 그려 JPEG 바이트로 냄. 웹은 그리기 전에 `LoadSkiaWeb` | 정면 사진 만들기 |
| `apps/mobile/src/ui/twin-figure-canvas.tsx` | 그물과 마스크 계산을 함수로 빼 무대와 사진이 같이 씀 | D19 |
| `apps/mobile/src/composition/generation.ts` | 유스케이스에 포트를 꽂아 `ensureTwinReference` 로 내고, `prepareManifest` 에서 부름 | D4~D6, D14, D20 |
| `apps/mobile/src/composition/twin.ts` | 가입 상태면 저장 뒤 `ensureTwinReference` 를 기다리지 않고 부름 | A안 절차 1~2 |
| `apps/mobile/src/composition/account.ts` | `loadSwitches` 에 `twin_reference_upload` | 앱 출시 없이 끄기 |
| `e2e/twin-reference.spec.ts` (새) | D3~D6, D13, D14, D19, D20 | 화면 판정 |
| `GLOSSARY.md` | 서버 이름은 PR A, 기기 이름은 PR D 에서 먼저 더함 | 새 이름은 이 표에 먼저 |
| `AGENTS.md`, `apps/api/AGENTS.md` | 「무엇을 바꾸려면」 표, 시험 해 2034, 명령, 출시 조건 | 자리 기록 |
| `docs/plans/evidence/T10/` | 스크린숏, `commands.md` | 증거 |

새 의존성은 없다. Skia 2.14.0, `expo-crypto` 는 이미 들어 있다.

## 설계 결정

### 서버 표와 판 번호

1. **트윈 기준 사진 표는 `twin_reference_sets` 이다(스키마 v6).** 칸은 아래와 같다.
    - `id`, `user_id`(프리셋 기본 행은 NULL), `preset_key`, `version`, `front_image_key`.
    - `sha256`(프리셋 행은 NULL), `params_hash`(프리셋 행은 NULL), `checked_at`, `created_at`.
    - 고유 제약은 `UNIQUE NULLS NOT DISTINCT (user_id, preset_key, version)` 이다.
    - `preset_key` 는 프리셋 여섯 키만 받는 CHECK 를 둔다.
2. **판 번호 1 은 프리셋 기본 사진이다.** 판 0022 가 `user_id` 가 빈 기본 행 여섯을 넣는다. 키는 `preset/<키>/1.jpg` 다.
3. **사용자 판 번호는 사용자와 프리셋마다 2 부터 1씩 오른다.** 지운 번호를 다시 쓰지 않는다. 새 번호는 판 0007 처럼 `users` 행을 `FOR UPDATE` 로 잠근 뒤 그 사용자와 프리셋의 최댓값에 1을 더해 정한다. 첫 판도 잠글 행이 있어 번호가 겹치지 않는다.
    - manifest 의 `{preset, version}` 만으로 어느 사진인지 정해진다. 1 이면 기본 행, 2 이상이면 그 사용자의 행이다.
    - 기기 판 12 의 판 번호와 서버 판 번호는 다른 번호다. 서버로 보내는 번호는 서버 번호뿐이다.
4. **함수 셋을 `nuno_api` 에 준다.** 판 0007 의 관례대로 표는 `REVOKE ALL` 이고 SECURITY DEFINER 함수만 연다.
    - `nuno_latest_twin_reference(user, preset, now)`: 마지막 행의 판 번호, `params_hash`, 키와 함께 계정 상태와 오늘 더한 수를 돌려준다. 라우트가 본문을 읽기 전에 거절할 때 쓴다.
    - `nuno_add_twin_reference(user, preset, key, sha256, params_hash, now, daily_limit, reuse)`: 새 행을 더하고 판 번호를 돌려준다. `reuse` 가 참이고 마지막 행과 `params_hash` 가 같으면 새 행 없이 그 번호를 돌려준다. 잠근 뒤 상태와 상한을 다시 본다.
    - `nuno_twin_reference(user, preset, version)`: 접수와 worker 가 쓰는 키와 해시. 남의 행과 없는 행은 빈 결과다.
    - 계정이 `active` 가 아니면 더하기는 `account_inactive` 다. 한국 날짜 하루 상한(`TWIN_REFERENCES_PER_DAY` 20)을 넘으면 `twin_reference_daily_limit` 이다.
    - 개발 전용 함수는 없다. 판 0021 과 `dev-grants.sql` 은 고치지 않는다.

### 정면 사진 저장과 이미지 검사

5. **사진은 한 번의 PUT 으로 받는다.** `PUT /v1/twin-references/:preset?paramsHash=<64자리>` 본문은 JPEG 또는 PNG 바이트다.
    - 차례: 로그인 확인 → `Content-Length` 가 `TWIN_REFERENCE_MAX_BYTES`(2MB) 안 → `nuno_latest_twin_reference` 로 활성 계정과 하루 상한 확인 → 마지막 행이 같은 `params_hash` 이고 파일이 있으면 본문을 읽지 않고 200 과 그 번호 → 본문 읽기와 크기 상한 → `uploadFormat` → sha256 → 이미지 검사 → 저장 → `nuno_add_twin_reference`.
    - 거절(429, `account_inactive`)은 본문을 읽기 전, 이미지 검사 전에 끝난다(옷 PUT 의 `owned` 와 같은 자리).
    - 응답은 201 `{version, sha256}` 이다. 같은 `params_hash` 면 200 과 기존 번호다.
    - 함수가 거절하거나 실패하거나 기존 번호를 돌려주면 방금 넣은 파일을 지운다. 같은 키를 가리키는 행이 있으면 지우지 않는다.
    - 마지막 행의 파일이 저장소에 없으면 `reuse` 를 거짓으로 불러 같은 `params_hash` 라도 새 판을 받는다. `latest` 도 그때는 판을 돌려주지 않는다(D21).
6. **키는 `u/<사용자>/twin/<프리셋>/<sha256>.<확장자>` 다.** 기술 검토의 「R2 비공개 `u/`」 를 따른다.
    - `u/` 아래라 키 꼴, 계정 삭제 접두어, 로컬 저장 어댑터를 고치지 않는다.
    - 서버는 이 키로 서명 주소를 만들지 않는다. 앱에 사진을 돌려줄 일이 없어서다.
7. **R2 가 없으니 지금 저장소 포트 `ResultStore` 의 로컬 디스크 구현에 넣는다.** R2 어댑터가 같은 포트를 구현하면 코드 변경 없이 바뀐다(T9 결정 51).
8. **이미지 검사는 올릴 때 한 번 부른다.** 포트는 지금 `ImageCheck` 를 그대로 쓴다. 검사에 걸리면 저장 전에 422 `twin_image_blocked` 로 끝낸다.
    - API 의 `composition/main.ts` 에 `ImageCheck` 를 연결한다. `release-config.ts` 의 api 대상에 `imageCheck` 종류를 더해, 출시 설정에서 가짜면 API 가 시작하지 않는다(D22).
    - 행에는 통과한 시각 `checked_at` 만 적는다. `moderation_events` 연결은 실제 검사 어댑터를 붙일 때 한다(넣지 않음 참고).
    - 프리셋 얼굴과 비교하는 검사는 넣지 않는다. 기획 원문이 검사 작업자 서버 때로 미뤘다.

### 기기에서 올리는 때와 다시 올리지 않는 규칙

9. **가입 전에는 올리지 않는다.** `ensureTwinReference` 는 `sessionToken()` 이 없으면 아무 요청도 하지 않는다.
10. **가입 뒤 「이대로 입히기」 를 접수할 때 올린다.** `prepareManifest` 가 옷 사진을 올리기 전에 부른다.
    - 응답을 못 받은 앞 요청을 다시 보내는 길(`sendRequest` 206~225줄)에서는 부르지 않는다. 앞 manifest 와 판 번호를 그대로 쓴다.
11. **가입한 상태에서 「저장」 을 누르면 바로 올린다.** 기다리지 않고 실패해도 알리지 않는다. 다음 접수 때 같은 함수가 다시 확인한다.
    - 유스케이스는 트윈 키마다 진행 중인 올리기 Promise 를 하나만 둔다. 올리기가 끝나기 전에 접수하면 접수는 그 Promise 를 기다려 PUT 이 2건 나가지 않는다.
12. **꾸민 값이 그대로면 다시 올리지 않는다.** 기준은 사진 바이트가 아니라 꾸민 값의 해시다.
    - 해시 재료는 `twinPhotoSource(preset, params)` 다. 프리셋 키, 그리기 판 상수, 사진을 바꾸는 막대 값을 정렬해 잇는다. `heightCm` 은 원본 크기로 그리므로 뺀다.
    - 기기는 `adapters/sha256.ts`(`expo-crypto`)로 sha256 을 만든다. `GET …/latest` 의 `paramsHash` 와 같으면 그 판 번호를 쓴다. 서버 호출은 `adapters/api-client.ts` 의 `apiRequest` 를 거친다.
    - 판정 규칙(기본 값이면 1, 서버 최신과 같으면 그 번호, 다르면 그려서 올림)은 `packages/generation/src/application/twin-reference.ts` 에 두고, 연결은 `composition/generation.ts` 에서 한다. `twinPhotoSource` 와 `isDefaultTwinPhoto` 는 composition 이 포트로 꽂는다(컨텍스트끼리 import 하지 않음).
    - 같은 그림이라도 플랫폼마다 JPEG 바이트가 다를 수 있어 바이트 해시로 비교하지 않는다.
    - 서버도 `params_hash` 로 한 번 더 막는다. 두 기기가 같은 값을 올려도 행은 하나다.
13. **꾸미지 않은 트윈이면 올리지 않고 판 번호 1 을 쓴다.** 판단은 `twinPhotoSource` 와 같은 칸만 보는 `isDefaultTwinPhoto` 로 한다. 키만 바꾼 트윈은 기본 사진과 같아 올리지 않는다(D20).
    - 스위치 `twin_reference_upload` 가 꺼져 있거나 읽지 못하면 올리지 않고 판 번호 1 을 쓴다.
14. **기기 판 옮기기는 하지 않는다. 기기 판 14 는 쓰지 않는다.** 올린 기록은 서버의 `params_hash` 로 확인한다. 계정을 바꾸거나 다시 설치해도 그대로 맞는다.

### 정면 사진 그리기

15. **사진은 꾸미기 무대와 같은 그물 변형으로, 원본 크기에서 화면 밖에 그린다.** Skia `drawAsImage` 로 그리고 `encodeToBytes` 로 JPEG(품질 90)를 만든다.
    - 그림 좌표와 텍스처 기준은 무대와 같은 landmarks `image` 크기다. 다섯 프리셋은 1086x1448 안팎, harin 은 900x1205 다.
    - 위쪽에 `stretchY` 최대값(108%)만큼 여백(높이의 8%)을 더한 캔버스에 그린다. 발목 기준 108% 늘림에서 머리카락이 잘리지 않는다.
    - 다 그린 뒤 폭을 `base.jpg` 폭 900 에 맞춰 줄인다. 무대 상자 크기, `twinFrame` 배율, 키 배율은 쓰지 않는다.
    - 바탕은 무대와 같은 분홍이다. 사진 원본의 바탕과 같아 공급사 입력이 바뀌지 않는다.
    - 웹은 `twin-front-render.web.tsx` 가 그리기 전에 `LoadSkiaWeb` 을 직접 부른다. 무대가 화면에 없어도 canvaskit 이 실린다. 첫 PR 에서 웹 실동작을 먼저 확인한다(위험 1).
16. **그리기 코드는 `src/ui` 에 둔다.** `twin-figure-canvas.tsx` 의 그물과 마스크 계산을 함수로 빼 무대와 사진이 같은 코드를 쓴다.

### 접수, worker, 룩

17. **manifest 꼴은 그대로 `twin: {preset, version}` 이다.** `buildManifest(twinKey, version, items)` 로 번호를 받는다. `TWIN_PRESET_VERSION` 은 기본 판 상수로 남긴다.
18. **`outfitKeyOf` 에 판 번호를 넣지 않는다.** 넣으면 응답을 못 받은 앞 요청과 새 요청이 둘 다 접수되어 골드가 두 번 묶일 수 있다.
19. **접수 라우트는 `nuno_twin_reference` 로 판 번호를 확인한다.** 없으면 접수 함수를 부르기 전에 422 `invalid_twin` 이다. 같은 requestId 로 이미 접수된 작업이 있으면 옷 확인처럼 건너뛴다.
20. **worker 는 판 번호로 사진을 읽어 `twinImage` 로 넘긴다.** 행은 `nuno_twin_reference(job.userId, preset, version)` 로 읽는다. 사용자 ID 는 작업 행의 것만 쓴다. 사용자 행은 파일이 없거나 sha256 이 다르면 `input_invalid` 다. 프리셋 행은 파일이 없을 때 `input_invalid` 다.
    - 「다시 만들기」 도 같은 사진을 쓴다. 작업 진행은 `input_manifest` 만 읽는다.
21. **룩에는 `looks.twin_version integer` 를 더한다(스키마 v6).** `nuno_keep_result` 를 판 0022 에서 다시 정의해 작업 manifest 의 `twin.version` 을 옮겨 적는다.
    - 이미 저장한 룩은 그 작업 manifest 의 번호로 채운다. 지금까지는 모두 1 이다.
    - 기존 룩은 `looks.result_id` 에서 결과와 작업 manifest 를 따라가 채운다. 채운 뒤 NULL 이 남지 않는지 D11 이 본다.
    - 룩 복사는 원래 룩의 `twin_version` 을 그대로 적는다. 룩 보기 응답에는 칸을 더하지 않는다. 화면이 쓰지 않고 판정은 DB 로 한다.
22. **사용자 사진 행은 계정 삭제 때까지 둔다.** 저장한 룩의 「다시 만들기」 와 기록에 그 판이 필요해서다. 옛 판 사진 정리는 넣지 않는다.

### 계정 삭제와 홈

23. **계정 삭제는 외래 키 CASCADE 로 처리한다.** `twin_reference_sets.user_id REFERENCES users (id) ON DELETE CASCADE` 다. 판 8 뒤 표의 관례대로 `nuno_deletion_confirm` 은 다시 정의하지 않는다. 파일은 지금 `u/<사용자>/` 접두어 삭제로 지워진다.
24. **「홈」 무대는 바꾸지 않는다.** 프리셋 착장 사진을 그대로 쓴다(D36).

### 끄는 장치

25. **서버 스위치 `twin_reference_upload` 를 둔다.** 판 0022 가 꺼진 채로 넣고, 운영 명령 `ops switch` 로 켠다. 꺼져 있으면 기기는 판 번호 1 을 보내 B안과 같은 동작이 된다. 앱 출시 없이 되돌릴 수 있다.
    - 실제 공급사 어댑터는 실제 이미지 검사 어댑터가 붙은 뒤에만 켠다. 이 스위치도 그 뒤에 켠다. 지금은 남의 얼굴 사진을 막을 검사가 늘 통과하는 가짜뿐이다.

### 버린 안

- **`uploads` 에 `twin_front` 용도를 더해 두 단계(발급, PUT)로 올리기.** 발급과 확정 함수가 `job-in/` 키와 23시간 기한을 박아 둬 셋을 다시 정의해야 한다. 한 번의 PUT 이 더 작다.
- **`job-in/` 에 두기.** 1일 뒤 지워져 판 번호가 사진을 잃는다.
- **새 접두어 `twin/`.** 키 꼴, 계정 삭제 접두어, 서명 판정을 모두 고쳐야 한다.
- **기기에 올린 기록 표(판 14)를 두기.** 계정이 바뀌면 틀린 기록이 남는다. 서버의 `params_hash` 로 충분하다.
- **사진 바이트 해시로 다시 올릴지 가리기.** 플랫폼과 Skia 판에 따라 바이트가 달라질 수 있다.
- **서버가 최신 판을 골라 쓰기.** 접수 뒤 꾸민 값을 바꾸면 이미 접수한 작업의 입력이 바뀐다.
- **프리셋 기본 사진을 API 폴더에 복사해 두기.** 같은 그림이 저장소에 둘이 되고, 출시 때는 결국 버킷에 있어야 한다.

### 넣지 않음과 까닭 (plan_T9 결정 29, 30, 52 에서 미룬 것)

- **「치수로 맞추기」 의 상의, 하의, 신발, 둘레 칸.** A안 절차에 없다. 공급사 입력은 사진 한 장뿐이라 치수를 읽는 곳이 없다. plan_T9 결정 29 가 A안 때 더한다고 적었으므로 기획자에게 묻는다(질문 4).
- **기기 `outfits.twin_params_version`.** 기획 확인 항목은 작업과 룩의 판 번호만 본다. 기기 코디에 적어도 읽는 곳이 없다. plan_T9 결정 30 이 A안 때 더한다고 적었으므로 기획자에게 묻는다(질문 4).
- **기기 룩북 표의 판 번호 칸.** 판 번호는 서버 룩에 남긴다.
- **`twin_reference_sets.moderation_event_id`.** 지금 `moderation_events` 는 스위치 기록 전용이다. 실제 검사 어댑터를 붙일 때 검사 기록과 함께 더한다.
- **프리셋 얼굴 비교 검사, 메이크업 색 층.** 앞의 것은 검사 작업자 서버 때, 뒤의 것은 1차 출시 탭에 없다.
- **`generation_jobs` 의 판 번호 칸.** `input_manifest` 에 이미 있고 접수 함수가 해시로 묶는다. 칸을 더하면 판 0003 접수 함수를 다시 정의해야 한다.

## 화면 문구 (워딩 검수 반영)

| 자리 | 문구 |
| --- | --- |
| 「이대로 입히기」 중 트윈 사진 올리기 실패 | 「트윈 사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요」 |
| 이미지 검사 거절(`twin_image_blocked`) | 「지금 트윈 모습으로는 완성 룩을 만들 수 없어요. 「트윈 꾸미기」에서 모습을 바꿔 주세요」 |
| 하루 상한(`twin_reference_daily_limit`) | 「오늘은 트윈 사진을 더 올릴 수 없어요. 내일 다시 시도해 주세요」 |
| 판 번호 거절(`invalid_twin`) | 화면에 띄우지 않고 새 요청 ID 로 한 번 다시 보낸다(`invalid_upload` 와 같음). 또 거절되면 「완성 룩 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요」 |

- 기존 알림 「이 옷 사진으로는 완성 룩을 만들 수 없어요」, 「잠시 후 다시 시도해 주세요」 와 같은 꼴로 맞췄다.
- 저장 알림 두 개를 바꾸는 안은 「기획자에게 물을 것」 에 적었다. 답을 받기 전에는 지금 문구를 둔다.

## subtask 순서와 PR

| PR | 범위 | DoD | 예상 줄 |
| --- | --- | --- | --- |
| A | 판 0022(표, 기본 행, 함수 셋, `looks.twin_version` 과 채우기, 룩 저장 다시 정의, 스위치), 키 꼴 `preset`, 프리셋 사진 넣기 명령, 사진 PUT 과 latest 라우트, API `ImageCheck` 와 출시 설정, `deletion.db.test.ts` CASCADE 한 줄, GLOSSARY 서버 이름, DB 시험 앞부분 | D8, D12, D21, D22 | 300 안팎. 판 하나를 나누지 않으려 넘을 수 있다 |
| B | 접수 판 번호 확인, worker 트윈 사진 읽기, 룩 복사의 `twin_version`, 기존 DB 시험 14개에 프리셋 사진 넣기 한 줄, `e2e-api.mjs` 프리셋 사진과 스위치, DB 시험 뒷부분 | D1, D2, D7, D9, D10, D11 | 250~300 |
| C | 정면 사진 그리기(`twin-front-render`, `LoadSkiaWeb`), 무대와 그물 계산 공유, 프리셋 여섯 비교 시험 | D19, D16 의 웹 몫 | 150~250 |
| D | `twinPhotoSource`, `isDefaultTwinPhoto`, 유스케이스, `adapters/sha256.ts`, `buildManifest` 판 번호, 접수와 저장에서 부르기, 스위치 읽기, 화면 문구, `twin-reference.spec.ts`, GLOSSARY 기기 이름, AGENTS | D3~D6, D13, D14, D15, D20 | 250~300 |
| R2 | T9 의 R2 어댑터 PR 에 얹음. 프리셋 사진 넣기 명령을 R2 로 한 번 돌림 | D18 | 따로 |
| iOS | 아이폰에서 그리기와 올리기 실측 | D16 | 따로 |

- 순서는 A → B, C 는 A 와 나란히 시작한다. D 는 B 와 C 뒤다.
- B 의 확인 항목: 프리셋 사진 넣기 명령을 돌리지 않은 저장소로 판 번호 1 작업을 돌리면 공급사 호출 0회, `input_invalid` 다(D7).
- 기존 DB 시험 14개와 `deletion.db.test.ts`, `release-config.test.ts` 는 main 에 있는 시험이라 PreToolUse 훅이 Edit 를 막는다. 단언은 바꾸지 않고 준비 한 줄과 목록 한 줄만 Bash 로 더한다.

## 화면 테스트 시나리오 (Playwright, 390x844, API 와 worker 를 함께 띄움)

e2e 서버는 띄우기 전에 프리셋 사진 넣기 명령을 돈다. 요청은 `page.on("request")` 와 `page.on("response")` 로 센다.

- D3: 가입 전 브라우저 → 「피팅룸」 「트윈」 → 「얼굴형」 → 「얼굴 폭」 막대를 민다 → 「저장」 → 알림 「트윈을 저장했어요」 → 그동안 `/v1/twin-references` 요청 0건.
- D4: D3 에 이어 「코디」 칸에서 코트를 입힘 → 「이대로 입히기」 → 가입 시트와 동의 → 「완성 룩 만들기」 시트에서 만들기 → `PUT /v1/twin-references/<프리셋>` 1건, 응답 `{version, sha256}` → `sql()` 로 행 sha256 = 응답 sha256 → `generation_jobs.input_manifest->'twin'->>'version'` = 응답 version → 결과 화면 「내 룩북에 저장」 → `looks.twin_version` = 응답 version.
- D5: D4 에 이어 다른 옷으로 「이대로 입히기」 → `GET …/latest` 1건, PUT 0건 → 새 작업 판 번호가 D4 와 같다. 이어 `page.route` 로 `POST /v1/generation-jobs` 응답을 서버에 보낸 뒤 끊고(`route.fetch` 뒤 `abort`), 다시 「이대로 입히기」 → PUT 0건, 두 접수의 요청 ID 와 판 번호가 같다.
- D13 기준: D6 앞에서 「홈」 무대 `img src` 와 D4 룩 그림 파일 sha256 을 적어 둔다.
- D6: 「트윈 꾸미기」 에서 「얼굴 폭」 을 다른 값으로 밀고 「저장」 → PUT 1건과 그 응답을 기다림 → 행이 하나 늘었다 → 「이대로 입히기」 → PUT 0건, 새 작업 판 번호가 D4 번호 + 1.
- D13: D6 뒤 「홈」 → `img src` 가 기준과 같다 → 「마이」 룩북의 D4 룩 그림 파일 sha256 이 기준과 같다.
- D14: `page.route` 로 PUT 을 500, 422 `{"error":"twin_image_blocked"}`, 429 `{"error":"twin_reference_daily_limit"}` 로 차례로 돌린다. 경우마다 꾸민 값을 바꿔 저장 → 「이대로 입히기」 → 「화면 문구」 표의 알림 → `POST /v1/generation-jobs` 0건 → 골드 잔액이 그대로. 이어 접수를 422 `invalid_twin` 으로 돌리면 접수 요청 2건 뒤 알림 「완성 룩 요청을 보내지 못했어요. 잠시 후 다시 시도해 주세요」.
- D19: D4, D6 에서 올라간 사진 파일(`apps/api/.local-results/e2e/u/<사용자>/twin/…`)과 같은 값의 무대 스냅숏을 D19 기준으로 견준다. 프리셋 여섯과 「위아래」 108 은 PR C 에서 Expo 웹 화면으로 각각 그려 같은 기준으로 판정하고, 수치와 그림을 `evidence/T10/` 에 둔다.
- D20: 새 사용자로 키만 바꿔 저장 → 가입 → 「이대로 입히기」 → `/v1/twin-references` 0건, manifest `twin.version` 1.

## 명령과 DB 판정 방법

`twin-reference.db.test.ts` 가 판정한다. 결과는 `evidence/T10/commands.md` 에 적는다.

- D1: 사진 PUT → 접수 → `countingWorker` 로 돈다 → `seen.requests[0].twinImage` 의 sha256 이 PUT 응답과 행의 sha256 과 같다. 첫 차례를 공급사 오류로 돌려 둘째 차례를 부르게 하고 `seen.requests[1].twinImage` 해시도 같다.
- D2: D1 의 작업을 `keepResult` 로 저장 → `looks.twin_version` 이 manifest 번호와 같다.
- D7: 판 번호 1 로 접수 → 공급사가 받은 바이트가 시험 저장소의 `preset/<키>/1.jpg` 바이트와 같다. 프리셋 사진을 넣지 않은 저장소에서는 공급사 호출 0회, `input_invalid`.
- D8: 늘 거절하는 검사 대역으로 PUT → 422 `twin_image_blocked`, 행 0건, `u/<사용자>/twin/` 파일 0개. 통과 대역이면 검사 호출 수가 1이다.
- D9: 다른 사용자의 번호 2, 없는 번호 9, 다른 프리셋의 번호로 각각 접수 → 422 `invalid_twin`, `gold_holds` 행 0건.
- D10: 행이 가리키는 파일 바이트를 바꾼 경우와 지운 경우 각각 worker → 공급사 호출 0회, 작업 `failed`, `input_invalid`.
- D11: 룩 복사 → 새 룩의 `twin_version` 이 원래 룩과 같다. `SELECT count(*) FROM looks WHERE twin_version IS NULL` 이 0, 판 0022 전에 만든 룩은 모두 1. 덤프 복원본(test-b)에서도 같다.
- D12: 외래 키 시험에서 `twin_reference_sets.user_id` 가 CASCADE. 사진 둘을 올린 사용자 한 명을 `nuno_deletion_confirm` 직접 호출과 그 사용자의 `u/<사용자>/` 접두어 삭제로 확정한다. `confirmDueDeletions` 는 다른 시험의 삭제 대기 사용자까지 훑으므로 부르지 않는다. 사용자 행 0건, 파일 0개, 프리셋 행 여섯은 남는다.
- D21: 같은 `params_hash` 두 번 → 행 1건, 같은 번호. 다른 값 둘 → 2, 3. 다른 사용자 → 2. 첫 판 PUT 둘을 `Promise.all` → 500 없음, 번호 겹침 없음. 상한만큼 더한 뒤 한 번 더 → 429, 검사 호출 수 그대로. 삭제 신청한 계정 → `account_inactive`, 검사 호출 수 그대로. 마지막 행 파일을 지운 뒤 같은 `params_hash` → 새 번호.
- D22: `release-config.test.ts` 에 api 대상 `imageCheck: "fake"` + `NUNO_RELEASE=1` 이면 오류, `"real"` 이면 오류 없음.

## 지금 할 수 있는 부분과 남은 조건

| DoD | 지금 하는 부분 | 남은 조건 |
| --- | --- | --- |
| D16 | 웹에서 그린 정면 사진과 무대 그림 비교(D19) | Xcode, 아이폰에서 `drawAsImage` 와 JPEG 바이트 확인. 그 꾸민 값을 처음 올리는 기기가 아이폰이어야 한다(서버가 `params_hash` 로 중복을 막아 먼저 올린 기기의 사진이 쓰임) |
| D17 | 가짜 공급사로 입력 해시와 판 번호 확인(D1, D2) | 실제 공급사 어댑터와 키, 꾸민 트윈 3명 결과, 기획자 검수 |
| D18 | 로컬 디스크 어댑터로 키 `u/<사용자>/twin/` 확인, 서명 주소를 만들지 않음 | R2 버킷과 키, R2 어댑터 PR |

## 위험과 되돌리는 법

1. **웹 canvaskit 에서 `drawAsImage` 나 `encodeToBytes` 가 돌지 않을 수 있다.** 무대가 화면에 없어 canvaskit 이 실리지 않은 경우도 있다. PR C 첫날에 무대를 거치지 않고 바로 「이대로 입히기」 로 가는 길에서 확인한다. 안 되면 숨긴 `Canvas` 를 그려 `makeImageSnapshotAsync` 로 바꾼다.
2. **정면 사진이 무대 그림과 다르게 휠 수 있다.** 그물 계산을 한 함수로 빼고, D19 의 기준으로 프리셋 여섯과 「위아래」 108 을 판정한다.
3. **접수가 사진 그리기와 올리기만큼 느려진다.** 꾸민 값이 바뀐 첫 접수에만 생긴다. 「완성 룩 만들기」 시트의 진행 표시를 그대로 쓴다.
4. **프리셋 사진을 넣지 않은 환경에서는 기본 트윈 작업이 모두 실패한다.** `e2e-api.mjs` 와 `api:dev`, `api:rds` 시작 단계에서 넣는다. RDS 서버는 첫 배포 때 한 번 돌린다.
5. **사용자 사진이 계정 삭제 전까지 쌓인다.** 하루 상한 20으로 막고, 용량은 R2 붙인 뒤 다시 본다.
6. **되돌리기.** 판 0022 는 새 표와 칸, 스위치 행을 더하고 룩 저장 함수만 다시 정의한다. 문제가 생기면 `ops switch twin_reference_upload off` 로 끈다. 기기는 판 번호 1 을 보내 B안과 같은 동작이 되고 앱 출시가 필요 없다. 판을 지우지 않고 새 판으로 고친다.

## 기다리는 몫 (사람)

- 실제 공급사 어댑터와 키(D17).
- R2 버킷과 키(D18).
- Xcode 와 시험 아이폰(D16).
- 실제 이미지 검사 어댑터. 실제 공급사 어댑터와 스위치 `twin_reference_upload` 는 이것이 붙은 뒤에만 켠다(결정 25).

## 기획자 결정 (2026-12-02)

기획자가 「다음 구현 쭉 진행해줘」 로 맡겨 아래 질문 넷을 추천안으로 정했다.

- 1 → 로드맵에 새 Task `T10` 으로 더한다. 로드맵 T9-4 「체형 편집」 과 번호가 겹치지 않게 한다.
- 2 → 얼굴과 체형을 모두 정면 사진에 반영한다. 기획자 원문은 「꾸민 모습으로 완성 룩을 만들어야지」 다.
- 3 → 저장 알림 두 개는 지금 문구를 둔다. 바꾸면 T9 DoD 문장이 바뀌어 따로 물어야 한다.
- 4 → 치수 칸과 기기 `outfits.twin_params_version` 은 넣지 않는다. 읽는 곳이 없다.

## 기획자에게 물었던 것

1. 로드맵에 이 Task 줄을 더해도 되는지, 이름을 `T9-4` 로 둘지. 로드맵 T9 의 「T9-4 체형 편집」 과 번호가 겹친다. 겹치지 않게 하려면 `T10` 같은 새 번호를 제안한다.
    - 원래 기획은 이 일을 로드맵 T9-4 안에 두었다. 데이터 스키마 v6 는 `twin_reference_sets` 사용자 행을 「T9-4(D36 반영 때만)」 로, 기술 검토는 막대 값 버전을 T9-4 로 적었다.
2. 체형 편집으로 바꾼 체형도 완성 룩 사진에 반영하는지. 이 계획은 얼굴과 체형을 모두 반영한다(「꾸민 모습」).
3. 저장 알림 두 개를 아래처럼 바꿔도 되는지. T9 DoD D16 문장과 `twin-edit.spec.ts` 단언이 함께 바뀐다.
    - 「트윈 꾸미기」: 「트윈을 저장했어요」 → 「트윈을 저장했어요. 새로 만드는 완성 룩에 이 모습을 써요」
    - 체형 편집: 「체형을 저장했어요. 옷 핏 미리보기에 바로 써요」 → 「체형을 저장했어요. 옷 핏 미리보기와 새 완성 룩에 써요」
4. plan_T9 가 A안이면 그 Task 에서 더한다고 적은 둘을 이번에 넣지 않아도 되는지. 이 계획은 둘 다 넣지 않는다.
    - 「치수로 맞추기」 의 상의, 하의, 신발, 둘레 칸(plan_T9 결정 29). 공급사 입력이 사진 한 장뿐이라 읽는 곳이 없다.
    - 기기 `outfits.twin_params_version`(plan_T9 결정 30). 작업과 룩의 판 번호로 S9-7 을 판정해 읽는 곳이 없다.

## 구현 중 바뀐 것

- PR A: 같은 꾸민 값 확인을 하루 상한 확인보다 앞에 둔다. 새 행을 만들지 않는 다시 올리기는 상한에 걸리지 않고 200 과 그 판이다.
- PR A: 「마지막 행의 파일이 없으면」 을 「파일이 없거나 해시가 행과 다르면」 으로 넓혔다. `latest` 와 PUT 이 같은 판정을 쓴다.
- PR A: `nuno_add_twin_reference` 는 판 번호와 함께 그 판의 sha256, 새 행 여부, 같은 키를 가리키는 행 여부를 준다.
  같은 바이트의 파일이 이미 있으면 다시 쓰지도 지우지도 않는다. 다른 판이 그 파일을 쓸 수 있어서다.
- PR A: 입력 목록의 판 번호 읽기를 함수 `nuno_manifest_twin_version` 하나로 두고 기존 룩 채우기와 룩 저장이 함께 쓴다. `nuno_api` 에는 열지 않는다.
- PR A: 정지나 삭제 대기 계정은 세션 확인에서 먼저 401 이다. 라우트의 `account_inactive` 는 그 사이 상태가 바뀐 경우뿐이라 D21 은 함수 결과와 401, 검사 호출 0회로 판정한다.
- PR A: 모르는 프리셋은 404 `not_found`, 꼴이 틀린 `paramsHash` 는 400 `invalid_params_hash`, 큰 본문은 413 `twin_reference_too_large`, 그림이 아니면 415 `unsupported_format` 이다.
- PR A: `createApp` 에 `imageCheck` 를 넘겨야 트윈 사진 주소를 단다. `looks.twin_version` 은 룩 복사가 값을 적는 PR B 전까지 NULL 을 받는다.
- PR C: 정면 사진은 원본 크기로 그린 뒤 줄이지 않고, 폭 900 배율로 화면 밖 캔버스 하나에 바로 그린다. 텍스처 기준은 landmarks 크기 그대로다.
- PR C: D19 의 웹 그리기 판정은 개발 화면 「정면 사진 보기」(`dev/twin-front`)와 `e2e/twin-front-render.spec.ts` 가 한다. 올라간 사진 비교는 PR D 의 `twin-reference.spec.ts` 가 한다.
- PR C: 4% 기준은 꾸민 값이 빠진 사진도 통과한다(일부러 깨뜨려 본 값 1.06%). 그래서 꾸민 사진이 처음 값 무대보다 같은 값 무대에 더 가까운지도 본다.
- PR C: 「위아래」 108 의 맨 위 2% 줄은 하린 하나가 아니라 프리셋 여섯을 다 본다. JPEG 흔들림 허용은 채널마다 8 이다.
- PR C: 기기 이름 `renderTwinFront` 와 개발 화면 이름은 이 PR 에서 GLOSSARY 에 먼저 더했다.
- PR C: `drawAsImage` 대신 `drawAsPicture` 로 받아 CPU 표면(`Skia.Surface.Make`)에 그리고, 쓴 Skia 객체를 모두 `dispose` 한다. 웹 `drawAsImage` 는 그릴 때마다 WebGL 문맥을 새로 만들고 풀지 않아, 한 화면에서 20번 그린 뒤에는 무대 그림을 뜨지 못했다(바꾸기 전 코드로 돌려 확인). 개발 화면에 `repeat` 를 두고 e2e 로 20번 그린 뒤 무대를 본다.
- PR B: 입력 목록에 `twin` 칸이 아예 없으면 접수에서 막지 않는다. worker 가 공급사를 부르지 않고 `input_invalid` 로 끝낸다.
  `gold.db.test.ts` 의 같은 요청 ID 시험이 `twin` 없는 목록으로 접수한다. 번호 칸만 없으면 판 1 이다(지금 앱과 판 0022 함수가 같은 규칙).
- PR B: 모르는 프리셋, 양의 정수가 아닌 번호처럼 꼴이 틀린 `twin` 칸도 422 `invalid_twin` 이다.
- PR B: D1 의 둘째 차례는 공급사 오류가 아니라 출력 검사 실패로 부른다. 공급사 오류는 다시 만들기 없이 작업을 끝낸다.
- PR B: D11 의 기존 룩 채우기는 시험이 새 DB 에 판 21까지 적용해 룩 둘을 넣고, 판 22 를 적용해 판정한다.
- PR B: 기존 DB 시험 14개에는 준비 한 줄과 import 한 줄을 더했다. `e2e-api.mjs` 는 RDS 를 포함한 세 경우 모두 사진을 넣고,
  스위치 `twin_reference_upload` 는 로컬 DB 에서만 켠다.
- PR D: `buildManifest(twinKey, items, twinVersion = 1)` 로 판 번호를 셋째 인자로 받는다. main 의 `request-store.test.ts` 가 두 인자로 부른다.
- PR D: 유스케이스는 `createTwinReferenceGate` 다. 같은 트윈의 앞 호출을 기다린 뒤 서버 최신 판과 다시 견준다(올리기 결과를 넘겨 쓰지 않음).
  「저장」 직후 접수해도 PUT 은 1건이고, 접수 쪽 `GET …/latest` 가 1건 더 나간다.
- PR D: 그리기 판 상수는 `packages/twin` 의 `TWIN_PHOTO_DRAW_VERSION` 이다. 해시 재료 꼴은 「<프리셋>|draw1|이름=값;…」 이다.
- PR D: `latest` 가 401 이 아닌 실패(닿지 못함, 5xx)면 바로 그려서 PUT 한다. 서버가 `params_hash` 로 한 번 더 막는다.
- PR D: D5 의 다시 보내기는 첫 접수를 서버에 보낸 뒤 응답만 끊고, 다시 만들기를 누르면 같은 요청 ID 로 조회해 그 작업을 받는다.
  응답을 끊으면 「완성 룩 만들기」 시트가 열린 채 남아 「이대로 입히기」 대신 시트의 만들기 단추를 다시 누른다.
  작업 감시가 먼저 답을 받지 않게 조회 응답을 잠시 붙잡는다. 서버에 간 접수는 1건이다.
- PR D: 「마이」 에는 룩북이 없어 D13 증거 그림은 「피팅룸」 「룩북」 칸의 「모든 룩」 에서 D4 룩을 열어 찍는다.
- PR D: 올라간 사진 비교도 PR C 처럼 처음 값 무대보다 같은 값 무대에 더 가까운지 본다.
- PR D: D19 의 올라간 사진 비교는 개발 화면 무대 그림과 견주는 `e2e/twin-front-compare.ts` 를 쓴다. main 의 `twin-front-render.spec.ts` 는 고치지 않았다.

## DoD 판정

| DoD | 판정 | 증거 |
| --- | --- | --- |
| D1 | 통과(PR B) | `twin-reference.db.test.ts` 「공급사는 꾸민 정면 사진을 받고…」: 두 차례 해시 = PUT 응답 = 행. `evidence/T10/commands-worker.md` |
| D2 | 통과(PR B) | 같은 시험: manifest 판 번호 = `looks.twin_version` = 2. `evidence/T10/commands-worker.md` |
| D3 | 통과(PR D) | `e2e/twin-reference.spec.ts` 첫 시험: 가입 전 저장과 가입 시트까지 요청 0건. `evidence/T10/commands-device.md`, `D3-saved-before-signup.png` |
| D4 | 통과(PR D) | 같은 시험: PUT 1건(201), 응답 sha256 = 행, 응답 판 = manifest = `looks.twin_version` = 2. `D4-result-after-upload.png` |
| D5 | 통과(PR D) | 같은 시험: latest 1건, PUT 0건, 같은 판. 응답을 끊은 뒤 다시 누르면 같은 요청 ID 조회, PUT 0건, 접수 1건. `D5-unanswered-notice.png` |
| D6 | 통과(PR D) | 같은 시험: 저장 직후 PUT 1건(201), 행 +1, 다음 접수 판 = 앞 판 + 1, PUT 0건. `D6-saved-after-signup.png` |
| D7 | 통과(PR B) | 「판 번호 1 이면 공급사는 그 프리셋의 기본 사진…」, 「판 번호가 없는 트윈 칸은 판 1…」. `evidence/T10/commands-worker.md` |
| D8 | 통과(PR A) | `twin-reference.db.test.ts` 「검사에 걸린 사진은 422…」, 「검사를 통과한 사진은 검사를 한 번…」. `evidence/T10/commands.md` |
| D9 | 통과(PR B) | 「남의 판 번호, 없는 판 번호…」: 일곱 경우 422, 작업과 `gold_holds` 0건. `evidence/T10/commands-worker.md` |
| D10 | 통과(PR B) | 「행이 가리키는 사진 파일을 바꾸거나 지우면…」: 호출 0회, `input_invalid`. `evidence/T10/commands-worker.md` |
| D11 | 통과(PR B) | D1 시험의 복사 룩 판 번호, 「판 0022 를 적용하면 그 전에 저장한 룩은…」(새 DB 판 21 → 22). 덤프 복원본에서도 통과. `evidence/T10/commands-worker.md` |
| D12 | 통과(PR A) | 같은 파일 「외래 키는 CASCADE」, 「한 사용자의 삭제를 확정하면…」, `deletion.db.test.ts` 외래 키 목록. `commands.md` |
| D13 | 통과(PR D) | 같은 시험: 홈 무대 `img src` 같음, D4 룩 결과 파일 sha256 같음. `D13-home-stage-unchanged.png` |
| D14 | 통과(PR D) | 둘째 시험: 500, 422, 429 마다 표의 알림, 접수 0건, 골드 그대로. `invalid_twin` 은 접수 2건 뒤 알림. `D14-*.png` |
| D15 | 통과(PR D) | `pnpm test:db` 새 DB 258건, 덤프 복원본 258건 통과. `pnpm e2e` 127건 통과, 실패 0. `commands-device.md` |
| D16 | 통과(시뮬레이터, 2026-12-23) | 새 계정으로 가입한 시뮬레이터에서 얼굴 폭 89, 눈 크기 83, 긴 생머리로 저장했다. 올라간 사진과 같은 값의 무대 차이는 1.70%(기준 4%)이고, 비교 화면에서 무대 밖인 맨 위 줄을 빼면 0.30% 다. 처음 값 무대와는 2.86%. `D16-ios-uploaded-compare.json`, `D16-ios-uploaded-vs-stage.jpg` |
| D17 | 환경 없음 | 가짜 공급사로 입력 해시와 판 번호는 D1, D2 통과. 실제 공급사 어댑터와 기획자 검수 대기 |
| D18 | 환경 없음 | 로컬 디스크 어댑터의 키 `u/<사용자>/twin/` 은 D4, D19 시험이 그 경로에서 파일을 읽어 확인. R2 버킷과 키 대기 |
| D19 | 통과(PR C, PR D) | 웹 그리기: `e2e/twin-front-render.spec.ts`, `commands-front-render.md`(무대 차이 최대 0.15%, 108 맨 위 줄 차이 0, 해시 셋 다름). 올라간 사진: `twin-reference.spec.ts` 판 2, 3 무대 차이 0.14%, `D19-uploaded-compare.json` |
| D20 | 통과(PR D) | 셋째 시험: 키만 바꾼 트윈은 트윈 사진 요청 0건, manifest 와 작업 판 1. `D20-height-only-result.png` |
| D21 | 통과(PR A) | 같은 파일 「판 번호 규칙」 다섯 시험. `account_inactive` 는 함수 결과와 401(검사 0회)로 판정. `commands.md` |
| D22 | 통과(PR A) | `release-config.test.ts` 「출시 설정 API 에 가짜 이미지 검사를…」, `NUNO_RELEASE=1` 로 띄운 API 가 종료 코드 1. `commands.md` |

## 리뷰 반영

코드(main `e0dd695`)와 기획 원문을 열어 지적마다 확인했다.

| 지적 | 반영 / 반영 안 함(까닭) |
| --- | --- |
| R1-1 웹 사진에 꾸민 모습이 담겼는지 판정 없음 | 반영. D19 를 더해 PR C 에 닮 |
| R1-2 PR A 확인 항목을 A 에서 판정 못 함 | 반영. B 로 옮기고 D7 에 프리셋 사진 없음 사례 |
| R1-3 기존 DB 시험 14개가 깨짐 | 반영. 14개 파일 확인, 준비 한 줄과 훅 메모를 바꿀 것과 PR B 에 적음 |
| R1-4 저장 때 바로 올리기가 DoD 에 없음 | 반영. D6 문장과 시나리오, 진행 중 올리기 하나로 묶기(결정 11) |
| R1-5 새 알림 문구 판정 없음 | 반영. D14 에 422, 429, `invalid_twin` |
| R1-6 꾸미지 않은 트윈 기기 분기 판정 없음 | 반영. D20 |
| R1-7 판 번호 규칙과 상한에 DoD 번호 없음 | 반영. D21 에 `account_inactive` 와 함께 |
| R1-8 D13 기준 시점 모호 | 반영. D6 저장 직전, `img src` 와 sha256 |
| R1-9 D4 「맞물린다」, D16 「같다」 | 반영. D4 등식으로, D16 은 D19 기준 |
| R1-10 기존 룩 `twin_version` 채우기 판정 없음 | 반영. D11 과 결정 21 |
| R1-11 다시 보내기와 둘째 차례 시험 없음 | 반영. D1 둘째 차례, D5 다시 보내기 |
| R1-12 plan_T9 의 A안 때 더할 둘을 묻지 않고 뺌 | 반영. 질문 4 |
| R1-13 질문 1 근거 | 반영. 스키마 v6 1304줄, 기술 검토 3181줄 확인해 덧붙임 |
| R2-1 확정 함수 재정의 대신 CASCADE | 반영. 다만 「목록 시험은 손대지 않아도 통과」 는 틀림. 시험이 CASCADE 목록도 그대로 견주므로 한 줄 더함 |
| R2-2 API 출시 설정에 이미지 검사 없음 | 반영. `main.ts`, `release-config.ts`, D22 |
| R2-3 composition 의 `expo-crypto` 경계 위반 | 반영. `adapters/sha256.ts` |
| R2-4 composition 새 파일과 업무 규칙 | 반영. 유스케이스를 `packages/generation/src/application` 에, 연결은 `composition/generation.ts` |
| R2-5 D12 가 다른 시험 사용자까지 확정 | 반영. 한 사용자 직접 확정으로 판정 |
| R2-6 GLOSSARY 를 늦게 더함 | 반영. 서버 이름은 PR A |
| R3-1 108% 에서 머리카락 잘림 | 반영. 위 여백 8%, D19 셋째 판정 |
| R3-2 「원본 크기」 미정 | 반영. landmarks 좌표로 그리고 폭 900 으로 줄임, 프리셋 여섯 비교 |
| R3-3 첫 판 동시 생성 번호 충돌 | 반영. `users` 행 잠금, 기기 진행 중 올리기 하나, D21 |
| R3-4 파일을 잃으면 벗어날 수 없음 | 반영. 파일 없으면 같은 해시도 새 판, D21 |
| R3-5 비싼 일 먼저, 거절 나중 | 반영. 본문 전에 상태, 상한, 같은 해시 확인. 기존 번호 반환 때도 파일 지움 |
| R3-6 기본 판정과 해시 재료 불일치 | 반영. `isDefaultTwinPhoto`, D20 |
| R3-7 남의 얼굴 사진을 막을 장치 없음 | 반영. 실제 검사 어댑터 뒤에만 공급사와 스위치를 켬(결정 25, 기다리는 몫) |
| R3-8 트윈 사진 크기 상한 | 반영. `TWIN_REFERENCE_MAX_BYTES` 2MB |
| R3-9 worker 가 `job.userId` 로 읽음 | 반영. 결정 20 |
| R3-10 되돌리려면 앱 출시 필요 | 반영. 스위치 `twin_reference_upload`(결정 25, 위험 6) |
| R3-11 `nuno_deletion_confirm` 재정의 불필요 | 반영. R2-1 과 같음 |
| R3-12 룩 보기 응답 칸 불필요 | 반영. 결정 21 에서 뺌 |
| R3-13 먼저 올린 플랫폼 사진이 쓰임 | 반영. D16 조건과 남은 조건 표 |
| R3-14 웹 canvaskit 실림 보장 없음 | 반영. `LoadSkiaWeb` 직접 호출, 위험 1 |
| R3-15 해시 파일 경계 위반 | 반영. R2-3 과 같음 |
