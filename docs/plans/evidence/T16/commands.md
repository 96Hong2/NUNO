# T16 명령 증거

## D1 출시 DB 꼴(`pnpm test:db` 의 releaseCheck)

```
출시 범위 스위치 release_scope_2: 꺼짐
```

`pnpm test:db`: 시험 파일 34개, 시험 316건 통과(판 적용 DB, 덤프 복원본 두 번 모두).

## D2 로컬 e2e DB

```
$ docker compose exec -T postgres psql -U postgres -d nuno_e2e -t -A \
    -c "SELECT key, enabled FROM feature_switches WHERE key = 'release_scope_2'"
release_scope_2|t
```

`nuno_dev` 는 같은 스크립트(`scripts/e2e-api.mjs --dev`)의 같은 시험용 준비 UPDATE 를 탄다.
`--dev` 는 개발 API 포트 8787 을 띄워 이 작업에서는 돌리지 않았다.

## D11 verify:fast

```
타입 검사: tsconfig 15개 통과.
✔ no dependency violations found (921 modules, 2609 dependencies cruised)
패키지 모양 확인: 계층 폴더, 시험 위치, @nuno 의존 선언이 모두 맞다.
      Tests  401 passed (401)
룰 색인 확인: 3개 모두 색인에 있고 paths: 가 있다.
```
