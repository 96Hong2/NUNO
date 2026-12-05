// Gemini 이미지(Nano Banana 계열). 개발 시험 전용이다. 18세 미만 이용을 약관이 막아 출시 설정에서는 쓰지 않는다.
// 문서: https://ai.google.dev/gemini-api/docs/image-generation (models/{model}:generateContent)
import type { GenerationProvider, ProviderAnswer } from "../generation/provider.ts";
import { uploadFormat } from "../generation/upload-check.ts";
import { decodeImage, requestJson, type RealProviderOptions } from "./provider-http.ts";

const BASE_URL = "https://generativelanguage.googleapis.com";

interface InlineData {
  mimeType?: string;
  data?: string;
}

interface GeminiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: {
    finishReason?: string;
    content?: { parts?: { inlineData?: InlineData; text?: string }[] };
  }[];
}

function inlinePart(bytes: Uint8Array) {
  const format = uploadFormat(bytes);
  if (!format) throw new Error("PNG, JPEG 가 아닌 그림은 공급사에 보내지 않는다");
  return { inline_data: { mime_type: format.contentType, data: Buffer.from(bytes).toString("base64") } };
}

export function createGeminiImageProvider(options: RealProviderOptions): GenerationProvider {
  const fetchImpl = options.fetch ?? fetch;
  const base = options.baseUrl ?? BASE_URL;
  return {
    name: "gemini",
    async generate(request, signal): Promise<ProviderAnswer> {
      const body = (await requestJson(
        fetchImpl,
        `${base}/v1beta/models/${encodeURIComponent(options.model)}:generateContent`,
        {
          headers: { "x-goog-api-key": options.apiKey },
          body: {
            contents: [
              {
                parts: [
                  { text: request.prompt },
                  ...[request.twinImage, ...request.garmentImages].map(inlinePart),
                ],
              },
            ],
            generationConfig: {
              responseModalities: ["IMAGE"],
              imageConfig: { aspectRatio: "3:4" },
            },
          },
        },
        signal,
      )) as GeminiResponse;
      const blocked = body.promptFeedback?.blockReason;
      if (blocked) return { kind: "refused", reason: blocked, costUsd: 0 };
      const candidate = body.candidates?.[0];
      const image = candidate?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
      if (image?.data) {
        return {
          kind: "succeeded",
          ...decodeImage(image.data, image.mimeType),
          costUsd: options.priceUsd,
        };
      }
      // 그림 없이 끝난 까닭이 안전 검사면 거절이다. 그림 출력이 없으면 청구도 그림 몫이 없다.
      const reason = candidate?.finishReason ?? "no_image";
      if (reason !== "STOP") return { kind: "refused", reason, costUsd: 0 };
      throw new Error("Gemini 응답에 그림이 없다");
    },
  };
}
