// OpenAI GPT Image 편집. 트윈과 옷 그림을 images 배열로 한 번에 넣는다.
// 문서: https://developers.openai.com/api/reference/resources/images (POST /v1/images/edits)
import type { GenerationProvider, ProviderAnswer } from "../generation/provider.ts";
import {
  decodeImage,
  imageDataUrl,
  ProviderHttpError,
  requestJson,
  type RealProviderOptions,
} from "./provider-http.ts";

const BASE_URL = "https://api.openai.com";

interface ImagesResponse {
  data?: { b64_json?: string }[];
}

export function createOpenAiImageProvider(options: RealProviderOptions): GenerationProvider {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.baseUrl ?? BASE_URL;
  return {
    name: "openai",
    async generate(request, signal): Promise<ProviderAnswer> {
      let body: ImagesResponse;
      try {
        body = (await requestJson(
          fetchImpl,
          `${base}/v1/images/edits`,
          {
            headers: { Authorization: `Bearer ${options.apiKey}` },
            body: {
              model: options.model,
              prompt: request.prompt,
              images: [request.twinImage, ...request.garmentImages].map((bytes) => ({
                image_url: imageDataUrl(bytes),
              })),
              size: "1024x1536",
              quality: "medium",
              output_format: "jpeg",
              n: 1,
            },
          },
          signal,
        )) as ImagesResponse;
      } catch (error) {
        // 안전 검사 거절은 400 moderation_blocked 다. 그림을 주지 않은 요청은 청구하지 않는다.
        if (error instanceof ProviderHttpError && error.code === "moderation_blocked") {
          return { kind: "refused", reason: error.code, costUsd: 0 };
        }
        throw error;
      }
      const encoded = body.data?.[0]?.b64_json;
      if (!encoded) throw new Error("OpenAI 응답에 그림이 없다");
      return { kind: "succeeded", ...decodeImage(encoded, "image/jpeg"), costUsd: options.priceUsd };
    },
  };
}
