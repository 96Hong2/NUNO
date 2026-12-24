// NUNO API 서버 부르기. 서버 주소는 빌드 때 EXPO_PUBLIC_API_URL 로 넣는다. 없으면 서버가 없는 빌드다.
// 바이트 본문(옷 그림 올리기)은 expo/fetch 로 보낸다. 아이폰 기본 fetch 는 Uint8Array 본문을 보내지 못한다.

import { fetch as fetchBytes } from "expo/fetch";
import { reusePhotoUrl } from "./photo-urls";

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

export function hasApiServer(): boolean {
  return BASE_URL !== "";
}

/** 성공이면 본문, 실패면 서버 오류 코드(`error`)를 그대로 준다. 닿지 못하면 `network`, 주소가 없으면 `no_server`. */
export type ApiResult<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: string };

function parseJson(text: string): unknown {
  try {
    return text
      ? JSON.parse(text, (_key, value: unknown) =>
          typeof value === "string" ? reusePhotoUrl(value) : value,
        )
      : null;
  } catch {
    return null;
  }
}

/**
 * 읽기(GET) 요청을 기다리는 한도. 신호가 약해 서버가 답하지 않으면 OS 시간 초과까지 1분 넘게 걸려
 * 화면이 빈 채로 멈춘다. 쓰기 요청에는 걸지 않는다: 서버가 처리한 일을 실패로 알리게 된다.
 */
const READ_TIMEOUT_MS = 10_000;

interface ApiRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  token?: string | null;
  /** JSON 으로 보낼 본문 */
  body?: unknown;
  /** 그대로 보낼 바이트 본문. body 와 함께 쓰지 않는다 */
  bytes?: Uint8Array<ArrayBuffer>;
  /**
   * 이 시간(ms) 안에 응답이 없으면 끊고 `network` 로 준다. 없으면 읽기는 READ_TIMEOUT_MS, 쓰기는 OS 시간 초과까지 기다린다.
   * 서버가 패킷을 버리는 망(LTE 에서 사설 주소)에서는 OS 시간 초과가 수십 초라 화면이 그동안 멈춘다.
   */
  timeoutMs?: number;
}

export async function apiRequest<T>(path: string, request: ApiRequest = {}): Promise<ApiResult<T>> {
  if (!hasApiServer()) return { ok: false, status: 0, error: "no_server" };
  const headers: Record<string, string> = {};
  if (request.token) headers.Authorization = `Bearer ${request.token}`;
  if (request.body !== undefined) headers["Content-Type"] = "application/json";
  if (request.bytes) headers["Content-Type"] = "application/octet-stream";
  const method = request.method ?? "GET";
  const timeoutMs = request.timeoutMs ?? (method === "GET" ? READ_TIMEOUT_MS : undefined);
  const abort = timeoutMs === undefined ? null : new AbortController();
  const timer = abort ? setTimeout(() => abort.abort(), timeoutMs) : null;
  const signal = abort?.signal;
  let response: Pick<Response, "ok" | "status" | "text">;
  let text: string;
  try {
    response = request.bytes
      ? await fetchBytes(`${BASE_URL}${path}`, { method, headers, body: request.bytes, signal })
      : await fetch(`${BASE_URL}${path}`, {
          method,
          headers,
          body: request.body === undefined ? undefined : JSON.stringify(request.body),
          signal,
        });
    text = await response.text().catch((error: unknown) => {
      // 본문을 받다가 시간이 다 되면 빈 본문의 성공이 아니라 닿지 못한 것이다
      if (signal?.aborted) throw error;
      return "";
    });
  } catch {
    return { ok: false, status: 0, error: "network" };
  } finally {
    if (timer) clearTimeout(timer);
  }
  const data = parseJson(text);
  if (response.ok) return { ok: true, status: response.status, data: data as T };
  const code = (data as { error?: unknown } | null)?.error;
  return {
    ok: false,
    status: response.status,
    error: typeof code === "string" ? code : `http_${response.status}`,
  };
}
