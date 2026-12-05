import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { GoogleJwk } from "../account/google.ts";

// 시험 전용 로컬 HTTP 대역. 카카오 토큰 정보 주소와 Google 공개 키 주소를 흉내 낸다.
// 실제 어댑터가 진짜 HTTP 로 이 서버를 부른다. 운영 코드는 이 파일을 import 하지 않는다.

async function listen(server: Server): Promise<{ url: string; close: () => Promise<void> }> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

export interface KakaoStandIn {
  url: string;
  /** 이 회원번호와 앱 ID 로 통하는 토큰을 만든다. */
  token(id: number, appId: string): string;
  /** 카카오가 만료로 401 을 주는 토큰. */
  expiredToken: string;
  /** 카카오가 500 을 주는 토큰. */
  failingToken: string;
  /** 응답하지 않는 토큰. 시간 한도 시험용이다. */
  hangingToken: string;
  close(): Promise<void>;
}

/** `GET /v1/user/access_token_info` 대역. 토큰 꼴 `ok.<회원번호>.<앱 ID>` 를 풀어 응답한다. */
export async function startKakaoStandIn(): Promise<KakaoStandIn> {
  const server = createServer((request, response) => {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1] ?? "";
    if (request.url !== "/v1/user/access_token_info" || token === "expired") {
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ msg: "this access token does not exist", code: -401 }));
      return;
    }
    if (token === "hang") return;
    const [kind, id, appId] = token.split(".");
    if (kind !== "ok" || !id || !appId) {
      response.writeHead(500);
      response.end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ id: Number(id), expires_in: 7199, app_id: Number(appId) }));
  });
  const { url, close } = await listen(server);
  return {
    url,
    token: (id, appId) => `ok.${id}.${appId}`,
    expiredToken: "expired",
    failingToken: "broken",
    hangingToken: "hang",
    close,
  };
}

const b64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

export interface GoogleStandIn {
  url: string;
  /** 키 목록을 받아 간 횟수. */
  fetches: () => number;
  /** 키 목록에 kid 를 더한다(키 교체 흉내). */
  publish(kid: string): void;
  /** 이 kid 의 시험 키로 서명한 ID 토큰. 키 목록에 없는 kid 면 새 키를 만들되 목록에는 넣지 않는다. */
  idToken(
    claims: Record<string, unknown>,
    options?: { kid?: string; signWith?: KeyObject },
  ): string;
  close(): Promise<void>;
}

/** Google 공개 키(JWKS) 대역. 응답에 `Cache-Control: max-age` 를 단다. */
export async function startGoogleStandIn(maxAgeSeconds = 3600): Promise<GoogleStandIn> {
  const keys = new Map<string, { privateKey: KeyObject; jwk: GoogleJwk }>();
  const published = new Set<string>();
  const keyFor = (kid: string) => {
    let pair = keys.get(kid);
    if (!pair) {
      const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
      pair = { privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, kty: "RSA" } };
      keys.set(kid, pair);
    }
    return pair;
  };
  keyFor("key-1");
  published.add("key-1");
  let fetches = 0;
  const server = createServer((_request, response) => {
    fetches += 1;
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${maxAgeSeconds}, must-revalidate, no-transform`,
    });
    response.end(JSON.stringify({ keys: [...published].map((kid) => keyFor(kid).jwk) }));
  });
  const { url, close } = await listen(server);
  return {
    url,
    fetches: () => fetches,
    publish(kid) {
      keyFor(kid);
      published.add(kid);
    },
    idToken(claims, options = {}) {
      const kid = options.kid ?? "key-1";
      const head = b64url(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
      const body = b64url(JSON.stringify(claims));
      const signature = sign(
        "sha256",
        Buffer.from(`${head}.${body}`),
        options.signWith ?? keyFor(kid).privateKey,
      );
      return `${head}.${body}.${b64url(signature)}`;
    },
    close,
  };
}
