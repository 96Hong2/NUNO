// Seedream 5.5(BytePlus ModelArk) 이미지 생성. 트윈과 옷 여러 벌을 참고 그림으로 한 번에 넣는다.
// 문서: https://docs.byteplus.com/docs/en/modelark/image-generation-api.md
import type { GenerationProvider, ProviderAnswer } from "../generation/provider.ts";
import {
  decodeImage,
  imageDataUrl,
  ProviderHttpError,
  requestJson,
  type RealProviderOptions,
} from "./provider-http.ts";

const BASE_URL = "https://ark.ap-southeast.bytepluses.com";
/** 세로 3:4. 문서의 픽셀 수 범위(921,600~8,294,400) 안에서 가장 작은 꼴이다 */
const SIZE = "960x1280";

interface SeedreamResponse {
  data?: { b64_json?: string; url?: string }[];
  usage?: { generated_images?: number };
}

export function createSeedreamProvider(options: RealProviderOptions): GenerationProvider {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.baseUrl ?? BASE_URL;
  return {
    name: "seedream",
    async generate(request, signal): Promise<ProviderAnswer> {
      let body: SeedreamResponse;
      try {
        body = (await requestJson(
          fetchImpl,
          `${base}/api/v3/images/generations`,
          {
            headers: { Authorization: `Bearer ${options.apiKey}` },
            body: {
              model: options.model,
              prompt: request.prompt,
              image: [request.twinImage, ...request.garmentImages].map(imageDataUrl),
              size: SIZE,
              response_format: "b64_json",
              output_format: "jpeg",
              watermark: false,
            },
          },
          signal,
        )) as SeedreamResponse;
      } catch (error) {
        // 입력이나 출력이 민감 내용 검사에 걸리면 4xx 와 SensitiveContent 코드다. 그림을 주지 않아 청구도 없다.
        if (error instanceof ProviderHttpError && /Sensitive/i.test(error.code)) {
          return { kind: "refused", reason: error.code, costUsd: 0 };
        }
        throw error;
      }
      const encoded = body.data?.[0]?.b64_json;
      if (!encoded) throw new Error("Seedream 응답에 그림이 없다");
      const generated = body.usage?.generated_images ?? 1;
      return { kind: "succeeded", ...decodeImage(encoded, "image/jpeg"), costUsd: options.priceUsd * generated };
    },
  };
}
