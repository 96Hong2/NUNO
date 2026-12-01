import { TWIN_PRESET_VERSION } from "../domain";

// 「이대로 입히기」 의 트윈 판 번호 정하기. 꾸미지 않았으면 프리셋 기본 사진 판 1,
// 서버 마지막 판의 꾸민 값 해시가 지금 값과 같으면 그 판, 다르면 정면 사진을 그려 올려 받은 판을 쓴다.

/** 서버 호출 결과. 실패면 상태와 서버 오류 코드다 */
export type TwinReferenceCall<T> =
  { ok: true; data: T } | { ok: false; status: number; error: string };

export interface TwinReferenceLatest {
  version: number | null;
  paramsHash: string | null;
}

/** 바깥에 맡기는 일. P 는 꾸민 값 타입이다(트윈 컨텍스트가 정한다) */
export interface TwinReferencePorts<P> {
  /** 서버 스위치 `twin_reference_upload`. 꺼졌거나 읽지 못하면 거짓 */
  uploadEnabled(): Promise<boolean>;
  /** 정면 사진이 프리셋 기본 사진과 같은지 */
  isDefaultPhoto(params: P): boolean;
  /** 꾸민 값 해시의 재료 글자 */
  photoSource(twinKey: string, params: P): string;
  sha256(text: string): Promise<string>;
  latest(token: string, twinKey: string): Promise<TwinReferenceCall<TwinReferenceLatest>>;
  render(twinKey: string, params: P): Promise<Uint8Array>;
  upload(
    token: string,
    twinKey: string,
    paramsHash: string,
    photo: Uint8Array,
  ): Promise<TwinReferenceCall<{ version: number }>>;
}

/** 화면 알림을 고르는 실패 코드. 나머지 실패(닿지 못함, 서버 오류, 그리기 실패)는 `twin_upload_failed` 다 */
export type TwinReferenceError =
  "unauthorized" | "twin_image_blocked" | "twin_reference_daily_limit" | "twin_upload_failed";

export type TwinReferenceResult =
  { ok: true; version: number } | { ok: false; error: TwinReferenceError };

const KNOWN_ERRORS: ReadonlySet<string> = new Set(["twin_image_blocked", "twin_reference_daily_limit"]);

function failure(call: { status: number; error: string }): TwinReferenceResult {
  if (call.status === 401) return { ok: false, error: "unauthorized" };
  if (KNOWN_ERRORS.has(call.error))
    return { ok: false, error: call.error as TwinReferenceError };
  return { ok: false, error: "twin_upload_failed" };
}

async function decide<P>(
  ports: TwinReferencePorts<P>,
  token: string,
  twinKey: string,
  params: P,
): Promise<TwinReferenceResult> {
  const basic = { ok: true, version: TWIN_PRESET_VERSION } as const;
  if (ports.isDefaultPhoto(params)) return basic;
  if (!(await ports.uploadEnabled())) return basic;
  const paramsHash = await ports.sha256(ports.photoSource(twinKey, params));
  const latest = await ports.latest(token, twinKey);
  if (!latest.ok && latest.status === 401) return failure(latest);
  if (latest.ok && latest.data.version !== null && latest.data.paramsHash === paramsHash) {
    return { ok: true, version: latest.data.version };
  }
  let photo: Uint8Array;
  try {
    photo = await ports.render(twinKey, params);
  } catch {
    return { ok: false, error: "twin_upload_failed" };
  }
  const put = await ports.upload(token, twinKey, paramsHash, photo);
  return put.ok ? { ok: true, version: put.data.version } : failure(put);
}

export interface TwinReferenceGate<P> {
  /**
   * 그 트윈의 서버 판 번호를 정한다. 같은 트윈의 앞 호출이 끝나기 전에 부르면 그 호출을 기다린 뒤
   * 서버 마지막 판과 다시 견준다. 「저장」 직후 접수해도 사진을 두 번 올리지 않는다.
   */
  ensure(token: string, twinKey: string, params: P): Promise<TwinReferenceResult>;
}

export function createTwinReferenceGate<P>(ports: TwinReferencePorts<P>): TwinReferenceGate<P> {
  const running = new Map<string, Promise<TwinReferenceResult>>();
  return {
    async ensure(token, twinKey, params) {
      const previous = running.get(twinKey);
      const task = (async () => {
        if (previous) await previous.catch(() => undefined);
        try {
          return await decide(ports, token, twinKey, params);
        } catch {
          return { ok: false, error: "twin_upload_failed" } as const;
        }
      })();
      running.set(twinKey, task);
      try {
        return await task;
      } finally {
        if (running.get(twinKey) === task) running.delete(twinKey);
      }
    },
  };
}
