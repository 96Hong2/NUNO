import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { GenerationRequest } from "../generation/provider.ts";
import { createFashnProvider } from "./fashn-provider.ts";
import { createGeminiImageProvider } from "./gemini-image-provider.ts";
import { createOpenAiImageProvider } from "./openai-image-provider.ts";
import { createSeedreamProvider } from "./seedream-provider.ts";

// 실제 어댑터가 로컬 HTTP 대역을 진짜로 부른다. 요청 꼴은 각 공급사 공식 문서(plan_T6 「실제 공급사 연결」)에서 가져온다.

/** 가장 작은 JPEG(SOI 에서 EOI)와 PNG(머리와 IEND). 올리기 검사의 형식 가리기만 지나면 된다 */
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
/** 공급사가 돌려주는 결과 그림. 요청 그림과 다른 바이트다 */
const RESULT = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 2, 0xff, 0xd9]);
const SECOND = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 3, 0xff, 0xd9]);
const KEY = "test-key-not-real";
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

interface Seen {
  method: string;
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown> | null;
}
type Reply = { status: number; json: unknown };

let server: Server;
let base: string;
let seen: Seen[] = [];
let respond: (request: Seen) => Reply = () => ({ status: 500, json: {} });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
    req.on("end", () => {
      const request: Seen = {
        method: req.method ?? "",
        path: req.url ?? "",
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
      };
      seen.push(request);
      const reply = respond(request);
      res.writeHead(reply.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(reply.json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  seen = [];
});

const request: GenerationRequest = { twinImage: JPEG, garmentImages: [PNG, JPEG], prompt: "입혀 줘" };
const signal = () => new AbortController().signal;
const options = (priceUsd: number) => ({ apiKey: KEY, baseUrl: base, model: "m-1", priceUsd });

describe("Seedream 5.5", () => {
  it("트윈과 옷 두 벌을 참고 그림 셋으로 한 번에 보내고 결과 그림과 청구액을 준다", async () => {
    respond = () => ({ status: 200, json: { data: [{ b64_json: b64(RESULT) }], usage: { generated_images: 1 } } });
    const answer = await createSeedreamProvider(options(0.045)).generate(request, signal());
    expect(answer).toEqual({ kind: "succeeded", image: RESULT, mimeType: "image/jpeg", costUsd: 0.045 });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.path).toBe("/api/v3/images/generations");
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(seen[0]?.body).toMatchObject({
      model: "m-1",
      prompt: "입혀 줘",
      response_format: "b64_json",
      image: [`data:image/jpeg;base64,${b64(JPEG)}`, `data:image/png;base64,${b64(PNG)}`, `data:image/jpeg;base64,${b64(JPEG)}`],
    });
  });

  it("민감 내용 검사에 걸리면 거절이고 청구액은 0 이다", async () => {
    respond = () => ({ status: 400, json: { error: { code: "OutputImageSensitiveContentDetected", message: "x" } } });
    expect(await createSeedreamProvider(options(0.045)).generate(request, signal())).toEqual({
      kind: "refused",
      reason: "OutputImageSensitiveContentDetected",
      costUsd: 0,
    });
  });

  it("다른 HTTP 오류는 공급사 오류로 던지고 오류 글에 키를 넣지 않는다", async () => {
    respond = () => ({ status: 401, json: { error: { code: "AuthenticationError" } } });
    const error: unknown = await createSeedreamProvider(options(0.045))
      .generate(request, signal())
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("401");
    expect((error as Error).message).not.toContain(KEY);
  });
});

describe("GPT Image 편집", () => {
  it("images 배열로 그림 셋을 보내고 b64 결과를 준다", async () => {
    respond = () => ({ status: 200, json: { data: [{ b64_json: b64(RESULT) }] } });
    const answer = await createOpenAiImageProvider(options(0.09)).generate(request, signal());
    expect(answer).toEqual({ kind: "succeeded", image: RESULT, mimeType: "image/jpeg", costUsd: 0.09 });
    expect(seen[0]?.path).toBe("/v1/images/edits");
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect((seen[0]?.body?.images as unknown[]).length).toBe(3);
    expect(seen[0]?.body).toMatchObject({ model: "m-1", n: 1, output_format: "jpeg" });
  });

  it("무대 그림이 있으면 옷 그림 뒤 마지막 그림으로 보내고 트윈 사진과 같은 비율로 받는다", async () => {
    respond = () => ({ status: 200, json: { data: [{ b64_json: b64(RESULT) }] } });
    const provider = createOpenAiImageProvider(options(0.07));
    // 기본 트윈 사진은 900x1205, 꾸민 정면 사진은 900x1338 이다. 머리에 크기 조각(SOF0)만 넣은 JPEG 다
    const twinOf = (height: number) =>
      Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, 900 >> 8, 900 & 255, 1, 1, 0x11, 0, 0xff, 0xd9]);
    await provider.generate({ ...request, twinImage: twinOf(1205), layoutImage: SECOND }, signal());
    await provider.generate(request, signal());
    await provider.generate({ ...request, twinImage: twinOf(1338), layoutImage: SECOND }, signal());
    expect(seen[2]?.body).toMatchObject({ size: "896x1328" });
    expect(seen[0]?.body).toMatchObject({
      size: "896x1200",
      images: [
        { image_url: `data:image/jpeg;base64,${b64(twinOf(1205))}` },
        { image_url: `data:image/png;base64,${b64(PNG)}` },
        { image_url: `data:image/jpeg;base64,${b64(JPEG)}` },
        { image_url: `data:image/jpeg;base64,${b64(SECOND)}` },
      ],
    });
    expect(seen[1]?.body).toMatchObject({ size: "1024x1536" });
    expect((seen[1]?.body?.images as unknown[]).length).toBe(3);
  });

  it("moderation_blocked 는 거절이다", async () => {
    respond = () => ({ status: 400, json: { error: { code: "moderation_blocked", message: "x" } } });
    expect(await createOpenAiImageProvider(options(0.09)).generate(request, signal())).toEqual({
      kind: "refused",
      reason: "moderation_blocked",
      costUsd: 0,
    });
  });
});

describe("Gemini 이미지", () => {
  it("글과 그림 셋을 한 요청에 싣고 그림 부분을 결과로 준다", async () => {
    respond = () => ({
      status: 200,
      json: { candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: "image/png", data: b64(RESULT) } }] } }] },
    });
    const answer = await createGeminiImageProvider(options(0.039)).generate(request, signal());
    // 형식은 바이트로 가린다. 공급사가 적은 mimeType 보다 실제 바이트(JPEG)가 앞선다.
    expect(answer).toEqual({ kind: "succeeded", image: RESULT, mimeType: "image/jpeg", costUsd: 0.039 });
    expect(seen[0]?.path).toBe("/v1beta/models/m-1:generateContent");
    expect(seen[0]?.headers["x-goog-api-key"]).toBe(KEY);
    const parts = (seen[0]?.body?.contents as { parts: unknown[] }[])[0]?.parts;
    expect(parts).toHaveLength(4);
  });

  it("안전 검사로 그림 없이 끝나면 거절이다", async () => {
    respond = () => ({ status: 200, json: { candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }] } });
    expect(await createGeminiImageProvider(options(0.039)).generate(request, signal())).toEqual({
      kind: "refused",
      reason: "IMAGE_SAFETY",
      costUsd: 0,
    });
  });
});

describe("FASHN Try-On Max", () => {
  it("옷 두 벌을 차례로 입히고 둘째 차례에는 첫 결과를 사람 그림으로 넣는다. 청구는 두 벌 몫이다", async () => {
    let runs = 0;
    respond = (seenRequest) => {
      if (seenRequest.path === "/v1/run") {
        runs += 1;
        return { status: 200, json: { id: `p${runs}`, error: null } };
      }
      const output = seenRequest.path.endsWith("/p1") ? RESULT : SECOND;
      return { status: 200, json: { status: "completed", output: [`data:image/jpeg;base64,${b64(output)}`], error: null } };
    };
    const answer = await createFashnProvider({ ...options(0.075), pollMs: 1 }).generate(request, signal());
    expect(answer).toEqual({ kind: "succeeded", image: SECOND, mimeType: "image/jpeg", costUsd: 0.15 });
    const runBodies = seen.filter((item) => item.path === "/v1/run").map((item) => item.body?.inputs as Record<string, unknown>);
    expect(runBodies).toHaveLength(2);
    expect(runBodies[0]?.model_image).toBe(`data:image/jpeg;base64,${b64(JPEG)}`);
    expect(runBodies[0]?.product_image).toBe(`data:image/png;base64,${b64(PNG)}`);
    expect(runBodies[1]?.model_image).toBe(`data:image/jpeg;base64,${b64(RESULT)}`);
  });

  it("차례 도중 내용 검사로 실패하면 거절이고, 앞서 성공한 벌 수만 청구한다", async () => {
    let runs = 0;
    respond = (seenRequest) => {
      if (seenRequest.path === "/v1/run") {
        runs += 1;
        return { status: 200, json: { id: `p${runs}`, error: null } };
      }
      return seenRequest.path.endsWith("/p1")
        ? { status: 200, json: { status: "completed", output: [`data:image/jpeg;base64,${b64(RESULT)}`] } }
        : { status: 200, json: { status: "failed", error: { name: "ContentModerationError" } } };
    };
    expect(await createFashnProvider({ ...options(0.075), pollMs: 1 }).generate(request, signal())).toEqual({
      kind: "refused",
      reason: "ContentModerationError",
      costUsd: 0.075,
    });
  });

  it("끝나기 전에는 상태를 다시 묻는다", async () => {
    let polls = 0;
    respond = (seenRequest) => {
      if (seenRequest.path === "/v1/run") return { status: 200, json: { id: "p1" } };
      polls += 1;
      return polls < 3
        ? { status: 200, json: { status: "processing" } }
        : { status: 200, json: { status: "completed", output: [`data:image/jpeg;base64,${b64(RESULT)}`] } };
    };
    const one: GenerationRequest = { ...request, garmentImages: [PNG] };
    const answer = await createFashnProvider({ ...options(0.075), pollMs: 1 }).generate(one, signal());
    expect(answer.kind).toBe("succeeded");
    expect(polls).toBe(3);
  });
});
