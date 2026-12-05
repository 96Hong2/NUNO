// FASHN Try-On Max. 옷을 한 벌씩만 받아, 앞 결과를 다음 차례의 사람 그림으로 넣어 차례로 입힌다.
// 문서: https://docs.fashn.ai/api-reference/tryon-max (POST /v1/run, GET /v1/status/{id})
import type { GenerationProvider, ProviderAnswer } from "../generation/provider.ts";
import {
  decodeImage,
  downloadImage,
  imageDataUrl,
  pause,
  requestJson,
  type RealProviderOptions,
} from "./provider-http.ts";

const BASE_URL = "https://api.fashn.ai";
/** 상태를 다시 묻는 간격. 시한은 바깥 callProvider 가 건다 */
export const FASHN_POLL_MS = 1500;

interface RunResponse {
  id?: string;
  error?: unknown;
}

interface StatusResponse {
  status?: string;
  output?: string[];
  error?: { name?: string; message?: string } | null;
}

export interface FashnOptions extends RealProviderOptions {
  pollMs?: number;
}

/** priceUsd 는 옷 한 벌(성공 한 번)의 값이다. FASHN 은 성공한 결과만 청구한다. */
export function createFashnProvider(options: FashnOptions): GenerationProvider {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.baseUrl ?? BASE_URL;
  const pollMs = options.pollMs ?? FASHN_POLL_MS;
  const headers = { Authorization: `Bearer ${options.apiKey}` };

  async function wearOne(
    person: Uint8Array,
    garment: Uint8Array,
    signal: AbortSignal,
  ): Promise<{ kind: "image"; image: Uint8Array; mimeType: string } | { kind: "refused"; reason: string }> {
    const run = (await requestJson(
      fetchImpl,
      `${base}/v1/run`,
      {
        headers,
        body: {
          model_name: options.model,
          inputs: {
            model_image: imageDataUrl(person),
            product_image: imageDataUrl(garment),
            resolution: "1k",
            generation_mode: "fast",
            num_images: 1,
            output_format: "jpeg",
            return_base64: true,
          },
        },
      },
      signal,
    )) as RunResponse;
    if (!run.id) throw new Error("FASHN 이 작업 ID 를 주지 않았다");
    for (;;) {
      const status = (await requestJson(
        fetchImpl,
        `${base}/v1/status/${encodeURIComponent(run.id)}`,
        { headers },
        signal,
      )) as StatusResponse;
      if (status.status === "completed") {
        const first = status.output?.[0];
        if (!first) throw new Error("FASHN 결과가 비었다");
        const decoded = first.startsWith("data:")
          ? decodeImage(first)
          : await downloadImage(fetchImpl, first, signal);
        return { kind: "image", ...decoded };
      }
      if (status.status === "failed" || status.status === "canceled") {
        const name = status.error?.name ?? "failed";
        if (/moderation/i.test(name)) return { kind: "refused", reason: name };
        throw new Error(`FASHN 작업 실패: ${name}`);
      }
      await pause(pollMs, signal);
    }
  }

  return {
    name: "fashn",
    async generate(request, signal): Promise<ProviderAnswer> {
      if (request.garmentImages.length === 0) throw new Error("FASHN 에 보낼 옷이 없다");
      let person = request.twinImage;
      let mimeType = "image/jpeg";
      let worn = 0;
      for (const garment of request.garmentImages) {
        const step = await wearOne(person, garment, signal);
        if (step.kind === "refused") {
          return { kind: "refused", reason: step.reason, costUsd: options.priceUsd * worn };
        }
        person = step.image;
        mimeType = step.mimeType;
        worn += 1;
      }
      return { kind: "succeeded", image: person, mimeType, costUsd: options.priceUsd * worn };
    },
  };
}
