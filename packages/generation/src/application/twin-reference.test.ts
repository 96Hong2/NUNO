import { describe, expect, it } from "vitest";
import {
  createTwinReferenceGate,
  type TwinReferenceCall,
  type TwinReferenceLatest,
  type TwinReferencePorts,
} from "./twin-reference";

interface Params {
  face: number;
}

/** 서버 마지막 판을 기억하는 대역. 올리면 새 판이 되고, 같은 해시면 그 판을 준다(서버 규칙과 같음) */
function fakeServer(options: { enabled?: boolean; uploadError?: { status: number; error: string } } = {}) {
  const calls = { latest: 0, render: 0, upload: 0 };
  let last: { version: number; paramsHash: string } | null = null;
  let release: (() => void) | null = null;
  const ports: TwinReferencePorts<Params> = {
    uploadEnabled: () => Promise.resolve(options.enabled ?? true),
    isDefaultPhoto: (params) => params.face === 0,
    photoSource: (twinKey, params) => `${twinKey}|${params.face}`,
    sha256: (text) => Promise.resolve(`h:${text}`),
    latest: (): Promise<TwinReferenceCall<TwinReferenceLatest>> => {
      calls.latest += 1;
      const data = { version: last?.version ?? null, paramsHash: last?.paramsHash ?? null };
      return Promise.resolve({ ok: true, data });
    },
    render: () => {
      calls.render += 1;
      return Promise.resolve(new Uint8Array([1, 2, 3]));
    },
    upload: async (_token, _twinKey, paramsHash) => {
      calls.upload += 1;
      // 첫 올리기는 풀어 줄 때까지 응답하지 않는다(진행 중 올리기 시험)
      await new Promise<void>((resolve) => {
        release = resolve;
        if (calls.upload > 1) resolve();
      });
      if (options.uploadError) return { ok: false, ...options.uploadError };
      if (last?.paramsHash !== paramsHash) last = { version: (last?.version ?? 1) + 1, paramsHash };
      return { ok: true, data: { version: last.version } };
    },
  };
  return { ports, calls, release: () => release?.() };
}

describe("트윈 판 번호 정하기", () => {
  it("꾸미지 않았거나 스위치가 꺼졌으면 서버를 부르지 않고 판 1 이다", async () => {
    const plain = fakeServer();
    expect(await createTwinReferenceGate(plain.ports).ensure("t", "harin", { face: 0 })).toEqual({
      ok: true,
      version: 1,
    });
    const off = fakeServer({ enabled: false });
    expect(await createTwinReferenceGate(off.ports).ensure("t", "harin", { face: 3 })).toEqual({
      ok: true,
      version: 1,
    });
    expect([plain.calls, off.calls]).toEqual([
      { latest: 0, render: 0, upload: 0 },
      { latest: 0, render: 0, upload: 0 },
    ]);
  });

  it("올리는 중에 같은 값으로 다시 부르면 기다렸다가 같은 판을 받고 사진은 한 번만 올린다", async () => {
    const server = fakeServer();
    const gate = createTwinReferenceGate(server.ports);
    const first = gate.ensure("t", "harin", { face: 3 });
    const second = gate.ensure("t", "harin", { face: 3 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    server.release();
    expect(await Promise.all([first, second])).toEqual([
      { ok: true, version: 2 },
      { ok: true, version: 2 },
    ]);
    expect(server.calls).toEqual({ latest: 2, render: 1, upload: 1 });

    // 값을 바꾸면 새 판, 다시 같은 값이면 올리지 않는다
    expect(await gate.ensure("t", "harin", { face: -2 })).toEqual({ ok: true, version: 3 });
    expect(await gate.ensure("t", "harin", { face: -2 })).toEqual({ ok: true, version: 3 });
    expect(server.calls.upload).toBe(2);
  });

  it("올리기 실패는 알림을 고르는 코드로 바꾼다", async () => {
    const cases = [
      [{ status: 422, error: "twin_image_blocked" }, "twin_image_blocked"],
      [{ status: 429, error: "twin_reference_daily_limit" }, "twin_reference_daily_limit"],
      [{ status: 500, error: "http_500" }, "twin_upload_failed"],
      [{ status: 0, error: "network" }, "twin_upload_failed"],
      [{ status: 401, error: "unauthorized" }, "unauthorized"],
    ] as const;
    for (const [uploadError, expected] of cases) {
      const server = fakeServer({ uploadError });
      const result = createTwinReferenceGate(server.ports).ensure("t", "harin", { face: 1 });
      await new Promise((resolve) => setTimeout(resolve, 0));
      server.release();
      expect(await result).toEqual({ ok: false, error: expected });
    }
  });
});
