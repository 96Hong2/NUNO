// 실제 생성 공급사 어댑터가 함께 쓰는 HTTP 손질. 키는 머리글에만 싣고 오류 글에 넣지 않는다.
import { uploadFormat } from "../generation/upload-check.ts";

export type FetchLike = typeof fetch;

export interface RealProviderOptions {
  apiKey: string;
  /** 시험에서 로컬 HTTP 대역 주소를 넣는다. 없으면 공급사 공식 주소다 */
  baseUrl?: string;
  model: string;
  /** 성공 한 번의 청구 추정액(달러). 공급사가 응답에 청구액을 주지 않을 때 쓴다 */
  priceUsd: number;
  fetch?: FetchLike;
}

/** 공급사가 답한 HTTP 오류. 상태와 공급사 오류 코드만 담는다. */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(`공급사 HTTP ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

/** 공급사에 그림을 싣는 data URL. PNG, JPEG 만 받는다(올리기 검사를 지난 바이트다). */
export function imageDataUrl(bytes: Uint8Array): string {
  const format = uploadFormat(bytes);
  if (!format) throw new Error("PNG, JPEG 가 아닌 그림은 공급사에 보내지 않는다");
  return `data:${format.contentType};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** base64 나 data URL 글을 바이트와 형식으로 바꾼다. 형식을 모르면 바이트로 가린다. */
export function decodeImage(value: string, mimeType?: string): { image: Uint8Array; mimeType: string } {
  const match = /^data:([^;,]+);base64,(.*)$/s.exec(value);
  const image = new Uint8Array(Buffer.from(match?.[2] ?? value, "base64"));
  const sniffed = uploadFormat(image)?.contentType;
  return { image, mimeType: sniffed ?? match?.[1] ?? mimeType ?? "image/png" };
}

function errorCode(body: unknown): string {
  if (body && typeof body === "object") {
    const record = body as Record<string, unknown>;
    const error = record.error;
    if (error && typeof error === "object") {
      const inner = error as Record<string, unknown>;
      for (const key of ["code", "type", "status", "name"]) {
        const value = inner[key];
        if (typeof value === "string") return value;
      }
    }
    if (typeof error === "string") return error;
    if (typeof record.code === "string") return record.code;
  }
  return "unknown";
}

/** JSON 을 보내고 JSON 을 받는다. 2xx 가 아니면 ProviderHttpError 를 던진다. */
export async function requestJson(
  fetchImpl: FetchLike,
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: unknown },
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetchImpl(url, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers:
      init.body === undefined ? init.headers : { "Content-Type": "application/json", ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal,
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) throw new ProviderHttpError(response.status, errorCode(body));
  return body;
}

/** 공급사가 준 결과 주소에서 그림을 바로 받는다. 공급사 주소는 기한이 있어 결과 저장소로 옮기기 전에 받아 둔다. */
export async function downloadImage(
  fetchImpl: FetchLike,
  url: string,
  signal: AbortSignal,
): Promise<{ image: Uint8Array; mimeType: string }> {
  if (url.startsWith("data:")) return decodeImage(url);
  const response = await fetchImpl(url, { signal });
  if (!response.ok) throw new ProviderHttpError(response.status, "result_download");
  const image = new Uint8Array(await response.arrayBuffer());
  const mimeType =
    uploadFormat(image)?.contentType ?? response.headers.get("content-type") ?? "image/png";
  return { image, mimeType };
}

/** 끊길 때까지 ms 만큼 기다린다. 폴링 공급사가 쓴다. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("요청을 끊었다"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new Error("요청을 끊었다"));
      },
      { once: true },
    );
  });
}
