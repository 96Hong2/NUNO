# 공유 웹 방식 시험 (T9-1)

시험일 2026-12-01, 브랜치 `app/t9-plan`(판 17 적용), 로컬 Postgres 18(`postgres:18.3-alpine`).
고른 방식은 **방식 1 작은 서버 페이지**다.

## 결과 요약

| 통과 기준 | 방식 1: API 서버 `GET /l/:token` | 방식 2: Expo Router 서버 렌더링 |
| --- | --- | --- |
| 공유를 중지하면 웹 주소와 OG 그림 주소가 다음 요청부터 함께 닫힌다 | 통과. 중지, 만료, 정지 셋 모두 다음 요청이 404 | 통과. 같은 세 경우 모두 다음 요청이 404 |
| 두 응답 모두 `Cache-Control: no-store` | 통과. HTML, 그림, 404 응답 모두 `no-store, private` | 통과. 같은 머리글. `expo serve` 가 모든 응답에 `Access-Control-Allow-Origin: *` 를 더한다 |
| 월 호스팅 값 | 더 드는 값 0원. API 서버에 주소 둘을 더할 뿐이다 | 웹 서버 호스팅이 따로 든다. EAS Hosting 은 공유 도메인을 붙이려면 Starter 월 19달러부터다 |
| 시험에 든 시간 | 약 30분 | 약 40분(내보내기 빌드 포함) |

- 두 방식 모두 2시간 안에 기준 셋을 통과했다. 결정 6 에 따라 배포와 오류 처리에 드는 시간이 짧은 쪽인 방식 1 을 고른다.
- CDN 이 `no-store` 응답을 담지 않는지는 출시용 호스팅이 정해진 뒤 그 앞단에서 다시 본다. 이번 시험은 로컬 서버까지만 봤다.

## 방식 1 을 고른 까닭

- 받는 화면의 열기 판정은 어느 방식이든 API 서버의 DB 함수 `nuno_view_share_link` 가 한다. 방식 2 도 결국 API 서버에 JSON 과 그림을 물어 와 한 번 더 건넨다.
- 방식 2 는 앱 웹 빌드 전체를 `web.output: "server"` 로 바꾼다. 웹을 정적 파일이 아니라 서버로 띄워야 하고, 배포할 곳이 하나 늘어난다.
- 방식 2 는 웹 서버와 API 서버 사이 요청이 실패할 때의 처리(시간 초과, 5xx)를 따로 만들어야 한다. 방식 1 은 DB 를 바로 부른다.
- 방식 1 은 이미 띄우는 API 서버라 호스팅 값이 늘지 않는다. 공유 도메인은 그 서버 앞에 붙인다(결정 8).
- 방식 2 서버 빌드에서도 앱 화면의 교차 출처 격리 머리글(`cross-origin-embedder-policy: credentialless`, `cross-origin-opener-policy: same-origin`)은 그대로 나갔다. 고르지 않은 까닭은 머리글이 아니라 배포할 곳과 오류 처리다.

## 시험 방법

방식 1
- `apps/api/.local-results/trial/method1.ts`(저장소에 넣지 않는 버리는 파일)가 `createApp` 앞에 세 주소를 붙여 8971 에 띄웠다.
  - `GET /l/:token`: `nuno_view_share_link(토큰, NULL, 봇이 아니면 true, now())` 를 불러 HTML 을 낸다. 행이 없으면 404 「이 링크는 볼 수 없어요」.
  - `GET /l/:token/image.jpg`: 같은 함수를 `p_count = false` 로 불러 사본 키의 바이트를 낸다. 행이 없으면 404.
  - `GET /v1/share-view/:token`: 방식 2 가 쓰는 JSON.
- 시작할 때 계정 셋을 만들어 저장한 룩에 링크를 하나씩 만들었다(7일, 1일, 30일).
- 닫힘은 관리 계정 psql 로 만들었다. 공유 중지는 `nuno_revoke_share_link`, 만료와 정지는 plan 「명령과 DB 판정 방법」 의 SQL 이다.

방식 2
- 버리는 작업 폴더(브랜치 `trial/t9-share-ssr`, 시험 뒤 지움)에서 `apps/mobile/app.json` 의 `web.output` 을 `"server"` 로 바꿨다.
- `app/l/[token]+api.ts`(HTML)와 `app/l/[token]/image+api.ts`(그림)가 요청마다 방식 1 서버의 JSON 과 그림을 `cache: "no-store"` 로 받아 `Cache-Control: no-store, private` 로 낸다.
- `pnpm --filter mobile exec expo export -p web` 으로 내보낸 뒤(API 라우트 2개, 서버 묶음 4.8MB) `expo serve --port 8491` 로 띄웠다.

## 명령 출력: 방식 1 (http://localhost:8971)

```
## 공유 중지
$ curl -sS -o /dev/null -D - http://localhost:8971/l/-Jw9hQYe5b7HsBejutZtV0IO5AQfd7Ok
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8971/l/-Jw9hQYe5b7HsBejutZtV0IO5AQfd7Ok/image.jpg
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: image/jpeg
$ SELECT nuno_revoke_share_link(...)
revoked
$ curl -sS -o /dev/null -D - http://localhost:8971/l/-Jw9hQYe5b7HsBejutZtV0IO5AQfd7Ok
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8971/l/-Jw9hQYe5b7HsBejutZtV0IO5AQfd7Ok/image.jpg
HTTP/1.1 404 Not Found
Cache-Control: no-store, private
## 만료일 지남
$ curl -sS -o /dev/null -D - http://localhost:8971/l/Lu07fR_A351NIxN0o0KxTF4jwbpR3fKy
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8971/l/Lu07fR_A351NIxN0o0KxTF4jwbpR3fKy/image.jpg
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: image/jpeg
$ UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE token = 'Lu07fR_A351NIxN0o0KxTF4jwbpR3fKy';
UPDATE 1
$ curl -sS -o /dev/null -D - http://localhost:8971/l/Lu07fR_A351NIxN0o0KxTF4jwbpR3fKy
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8971/l/Lu07fR_A351NIxN0o0KxTF4jwbpR3fKy/image.jpg
HTTP/1.1 404 Not Found
Cache-Control: no-store, private
## 정지
$ curl -sS -o /dev/null -D - http://localhost:8971/l/05CL2HGxV6D2y6c0eBkezE9NwRlar1_h/image.jpg
HTTP/1.1 200 OK
cache-control: no-store, private
content-type: image/jpeg
$ UPDATE users SET status = 'suspended' WHERE id = '7f4a7bbe-09f2-4ab1-84d8-019a60546f5d';
UPDATE 1
$ curl -sS -o /dev/null -D - http://localhost:8971/l/05CL2HGxV6D2y6c0eBkezE9NwRlar1_h
HTTP/1.1 404 Not Found
cache-control: no-store, private
content-type: text/html; charset=UTF-8
$ curl -sS -o /dev/null -D - http://localhost:8971/l/05CL2HGxV6D2y6c0eBkezE9NwRlar1_h/image.jpg
HTTP/1.1 404 Not Found
Cache-Control: no-store, private
```

## 명령 출력: 방식 2 (http://localhost:8491)

```
## 공유 중지
$ curl -sS -o /dev/null -D - http://localhost:8491/l/2u6viVXnqR6L-PcLoTqrAO0EMJatqI0Y
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: text/html; charset=utf-8
$ curl -sS -o /dev/null -D - http://localhost:8491/l/2u6viVXnqR6L-PcLoTqrAO0EMJatqI0Y/image
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: image/jpeg
$ SELECT nuno_revoke_share_link(...)
revoked
$ curl -sS -o /dev/null -D - http://localhost:8491/l/2u6viVXnqR6L-PcLoTqrAO0EMJatqI0Y
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: text/html; charset=utf-8
$ curl -sS -o /dev/null -D - http://localhost:8491/l/2u6viVXnqR6L-PcLoTqrAO0EMJatqI0Y/image
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
## 만료일 지남
$ curl -sS -o /dev/null -D - http://localhost:8491/l/tZo9FuhISgaxzTKKUyW-oalj-LQ-QRFl
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: text/html; charset=utf-8
$ curl -sS -o /dev/null -D - http://localhost:8491/l/tZo9FuhISgaxzTKKUyW-oalj-LQ-QRFl/image
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: image/jpeg
$ UPDATE share_links SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE token = 'tZo9FuhISgaxzTKKUyW-oalj-LQ-QRFl';
UPDATE 1
$ curl -sS -o /dev/null -D - http://localhost:8491/l/tZo9FuhISgaxzTKKUyW-oalj-LQ-QRFl
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: text/html; charset=utf-8
$ curl -sS -o /dev/null -D - http://localhost:8491/l/tZo9FuhISgaxzTKKUyW-oalj-LQ-QRFl/image
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
## 정지
$ curl -sS -o /dev/null -D - http://localhost:8491/l/QocexqS5vY66sVdC_TsjHYYxc2NOwO2s/image
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: image/jpeg
$ UPDATE users SET status = 'suspended' WHERE id = '418a2819-a25c-43a4-94d7-a8c6498a5cb8';
UPDATE 1
$ curl -sS -o /dev/null -D - http://localhost:8491/l/QocexqS5vY66sVdC_TsjHYYxc2NOwO2s
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
content-type: text/html; charset=utf-8
$ curl -sS -o /dev/null -D - http://localhost:8491/l/QocexqS5vY66sVdC_TsjHYYxc2NOwO2s/image
HTTP/1.1 404 Not Found
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
cache-control: no-store, private
## 앱 첫 화면(서버 렌더링으로 바뀐 머리글)
$ curl -sS -o /dev/null -D - http://localhost:8491/
HTTP/1.1 200 OK
Access-Control-Allow-Headers: Origin, X-Requested-With, Content-Type, Accept, expo-platform
content-type: text/html
```

## 월 호스팅 값 출처

- EAS Hosting 가격표(https://expo.dev/pricing, 2026-12-01 확인): Free 는 맞춤 도메인이 없고, Starter 는 월 19달러에 요청 10만 건 뒤 100만 건당 2달러다.
- 방식 1 은 출시용 API 서버 호스팅에 들어간다. 그 서버는 아직 정해지지 않았다(plan 「기다리는 몫」).
