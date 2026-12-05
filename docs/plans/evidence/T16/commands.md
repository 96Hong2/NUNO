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

`nuno_dev` 는 `--dev` 가 개발 API 포트 8787 을 띄우므로, 격리 컨테이너(포트 54481)에 같은 순서로 만들었다.
setup.sql, 판 옮기기, dev-grants, `scripts/e2e-api.mjs` 에서 그대로 읽은 시험용 준비 UPDATE 순이다.

```
판 옮기기: 0 → 28
시험 장치 권한을 nuno_api 에 주었다(db/dev-grants.sql)
$ psql -d nuno_dev -t -A -c "SELECT key, enabled FROM feature_switches WHERE key = 'release_scope_2'"
release_scope_2|t
```

같은 DB 에서 판 28 의 적용 이름을 `dev_provider_choices` 로 바꾸고 판 옮기기를 다시 돌리면 멈춘다.

```
Error: 판 28 은 DB 에 「dev_provider_choices」 로 적용돼 있는데 파일은 「release_scope_switch」 다. ...
```

## D11 verify:fast

```
타입 검사: tsconfig 15개 통과.
✔ no dependency violations found (921 modules, 2609 dependencies cruised)
패키지 모양 확인: 계층 폴더, 시험 위치, @nuno 의존 선언이 모두 맞다.
      Tests  401 passed (401)
룰 색인 확인: 3개 모두 색인에 있고 paths: 가 있다.
```
