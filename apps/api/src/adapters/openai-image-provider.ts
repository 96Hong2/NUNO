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

/** 무대 그림을 함께 보낼 때의 결과 폭. 두 변 모두 16의 배수여야 한다 */
const LAYOUT_WIDTH = 896;

/** JPEG 머리에서 읽은 가로세로. 읽지 못하면 null */
function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const at = (i: number) => bytes[i] ?? 0;
  if (at(0) !== 0xff || at(1) !== 0xd8) return null;
  let i = 2;
  while (i + 8 < bytes.length && at(i) === 0xff) {
    const marker = at(i + 1);
    // 크기 조각(SOF). C4, C8, CC 는 다른 표다
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = at(i + 5) * 256 + at(i + 6);
      const width = at(i + 7) * 256 + at(i + 8);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    i += 2 + at(i + 2) * 256 + at(i + 3);
  }
  return null;
}

/** 트윈 사진과 같은 비율의 결과 크기. 비율이 다르면 무대 그림의 자리와 크기를 그대로 견줄 수 없다 */
function layoutSize(twinImage: Uint8Array): string {
  const { width, height } = jpegSize(twinImage) ?? { width: 900, height: 1205 };
  return `${LAYOUT_WIDTH}x${Math.round((LAYOUT_WIDTH * height) / width / 16) * 16}`;
}

interface ImagesResponse {
  data?: { b64_json?: string }[];
}

export function createOpenAiImageProvider(options: RealProviderOptions): GenerationProvider {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.baseUrl ?? BASE_URL;
  return {
    name: "openai",
    async generate(request, signal): Promise<ProviderAnswer> {
      const { layoutImage } = request;
      const images = [request.twinImage, ...request.garmentImages];
      if (layoutImage) images.push(layoutImage);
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
              images: images.map((bytes) => ({
                image_url: imageDataUrl(bytes),
              })),
              size: layoutImage ? layoutSize(request.twinImage) : "1024x1536",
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
