import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
import type { ResultStore } from "../generation/ports.ts";
import {
  hasSignableTime,
  isResultKey,
  isSafeKey,
  signedUrlExpiry,
} from "../generation/signed-url.ts";

export interface R2ResultStoreConfig {
  /** S3 API 주소. R2 는 `https://<계정 ID>.r2.cloudflarestorage.com`, 로컬 시험은 Garage 주소다. */
  endpoint: string;
  /** 비공개 버킷 이름. 개발용과 출시용 버킷을 따로 둔다. */
  bucket: string;
  /** 이 버킷 하나에만 읽고 쓰는 권한을 준 키. */
  accessKeyId: string;
  secretAccessKey: string;
  /** 서명 지역. R2 와 로컬 Garage 는 `auto` 다. */
  region?: string;
}

/** 포트에 더해, 시험과 운영 확인이 접두어 아래 키를 셀 수 있게 목록을 낸다. */
export interface R2ResultStore extends ResultStore {
  listKeys(prefix: string): Promise<string[]>;
}

/** ListObjectsV2 한 번이 돌려주는 키 수이자 DeleteObjects 한 번에 지울 수 있는 상한. */
const PAGE = 1000;

/** 실패 로그에 키(사용자 ID 가 든 경로)를 남기지 않도록 오류 글에는 동작과 상태만 쓴다. */
class StorageError extends Error {
  readonly code: string;
  constructor(action: string, status: number, s3Code?: string) {
    super(`R2 ${action} 실패: ${status}${s3Code ? ` ${s3Code}` : ""}`);
    this.code = `r2_${s3Code ?? status}`;
  }
}

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};
const unescapeXml = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (entity) => XML_ENTITIES[entity] ?? entity);
const errorCodeOf = (xml: string) => /<Code>([^<]*)<\/Code>/.exec(xml)?.[1];

/** `20261203T010203Z` 꼴. 쿼리 서명의 서명 시각이다. */
const amzDate = (at: Date) => at.toISOString().replace(/[:-]|\.\d{3}/g, "");

function assertKey(key: string) {
  if (!isSafeKey(key)) throw new Error(`저장소 키 꼴이 아니다: ${key}`);
}

/**
 * Cloudflare R2(S3 호환) 비공개 버킷 결과 저장. 키 꼴과 서명 주소 만료 규칙은 로컬 폴더 저장과 같다.
 * 앱에는 버킷의 쿼리 서명 주소를 그대로 준다. 버킷은 공개 주소를 켜지 않는다.
 */
export function createR2ResultStore(config: R2ResultStoreConfig): R2ResultStore {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: config.region ?? "auto",
    retries: 3,
  });
  const bucketUrl = `${config.endpoint.replace(/\/$/, "")}/${encodeURIComponent(config.bucket)}`;
  const objectUrl = (key: string) =>
    `${bucketUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;

  const fail = async (action: string, response: Response): Promise<never> => {
    const body = await response.text().catch(() => "");
    throw new StorageError(action, response.status, errorCodeOf(body));
  };

  /** 접두어 아래 키를 끝까지 읽는다. 한 번에 {@link PAGE} 개씩이다. */
  async function* listPages(prefix: string): AsyncGenerator<string[]> {
    let token: string | undefined;
    do {
      const query = new URLSearchParams({ "list-type": "2", prefix, "max-keys": String(PAGE) });
      if (token) query.set("continuation-token", token);
      const response = await client.fetch(`${bucketUrl}?${query.toString()}`);
      if (!response.ok) await fail("목록", response);
      const xml = await response.text();
      const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)].map((match) =>
        unescapeXml(match[1] ?? ""),
      );
      // 응답이 접두어 밖 키를 돌려줘도 지우지 않는다.
      yield keys.filter((key) => key.startsWith(prefix));
      const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      const next = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1];
      token = truncated && next ? unescapeXml(next) : undefined;
    } while (token);
  }

  async function listKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    for await (const page of listPages(prefix)) keys.push(...page);
    return keys;
  }

  async function deleteKeys(keys: readonly string[]) {
    if (keys.length === 0) return;
    const objects = keys.map((key) => `<Object><Key>${key}</Key></Object>`).join("");
    const body = `<Delete><Quiet>true</Quiet>${objects}</Delete>`;
    const response = await client.fetch(`${bucketUrl}?delete`, {
      method: "POST",
      body,
      headers: {
        "content-type": "application/xml",
        "content-md5": createHash("md5").update(body).digest("base64"),
      },
    });
    if (!response.ok) await fail("여러 개 지우기", response);
    // 상태가 200 이어도 지우지 못한 키는 <Error> 로 온다.
    const result = await response.text();
    if (result.includes("<Error>"))
      throw new StorageError("여러 개 지우기", 200, errorCodeOf(result));
  }

  return {
    listKeys,
    async put(key, bytes, contentType) {
      assertKey(key);
      const response = await client.fetch(objectUrl(key), {
        method: "PUT",
        body: bytes,
        headers: { "content-type": contentType },
      });
      if (!response.ok) await fail("올리기", response);
    },
    async copy(fromKey, toKey) {
      assertKey(fromKey);
      assertKey(toKey);
      const response = await client.fetch(objectUrl(toKey), {
        method: "PUT",
        headers: { "x-amz-copy-source": `/${config.bucket}/${fromKey}` },
      });
      if (!response.ok) await fail("복사", response);
      // CopyObject 는 200 을 준 뒤 본문에 오류를 실을 수 있다.
      const result = await response.text();
      if (result.includes("<Error>")) throw new StorageError("복사", 200, errorCodeOf(result));
    },
    async remove(key) {
      assertKey(key);
      const response = await client.fetch(objectUrl(key), { method: "DELETE" });
      if (!response.ok && response.status !== 404) await fail("지우기", response);
    },
    async removePrefix(prefix) {
      // 끝의 / 를 뗀 이름이 키 꼴이어야 한다. 「u/」 처럼 최상위 앞머리만 주면 모든 사용자 파일이 지워지므로 거절한다.
      if (!prefix.endsWith("/") || !isSafeKey(prefix.slice(0, -1))) {
        throw new Error(`지울 수 없는 접두어다: ${prefix}`);
      }
      // 목록을 다 읽은 뒤 지운다. 지우면서 다음 쪽을 읽으면 이어받기 표시가 어긋날 수 있다.
      const keys = await listKeys(prefix);
      for (let start = 0; start < keys.length; start += PAGE) {
        await deleteKeys(keys.slice(start, start + PAGE));
      }
    },
    async signedUrl(key, now, notAfter) {
      if (!isResultKey(key)) throw new Error(`결과 파일 키 꼴이 아니다: ${key}`);
      const exp = signedUrlExpiry(now, notAfter);
      // 남은 시간이 1초가 안 되면 X-Amz-Expires 를 1 이상으로 줄 수 없다. 부르는 쪽이 hasSignableTime 으로 먼저 거른다.
      if (!hasSignableTime(now, notAfter)) throw new Error("서명 주소 기한이 1초도 남지 않았다");
      const seconds = exp - Math.floor(now.getTime() / 1000);
      const signed = await client.sign(`${objectUrl(key)}?X-Amz-Expires=${seconds}`, {
        aws: { signQuery: true, datetime: amzDate(now) },
      });
      return { url: signed.url, expiresAt: new Date(exp * 1000).toISOString() };
    },
    async read(key) {
      assertKey(key);
      const response = await client.fetch(objectUrl(key));
      if (response.status === 404) return null;
      if (!response.ok) await fail("읽기", response);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
