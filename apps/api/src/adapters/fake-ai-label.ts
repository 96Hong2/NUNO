import type { AiLabeler } from "../share/ports.ts";

/** 가짜 사본 앞에 붙는 글자. 시험은 사본이 「이 글자 + 받은 원본」 인지로 입력을 판정한다. */
export const FAKE_AI_LABEL_PREFIX = new TextEncoder().encode("FAKE-AI-LABEL:");

export interface FakeAiLabeler extends AiLabeler {
  /** label 이 받은 원본 바이트를 부른 차례대로 모은다. */
  readonly inputs: Uint8Array[];
}

/**
 * 시험 짝. 실제 어댑터처럼 머리 바이트가 JPEG 가 아니면 unsupported_image 이고,
 * JPEG 면 그림을 풀지 않고 표시 글자를 앞에 붙인 바이트를 준다.
 */
export function createFakeAiLabeler(): FakeAiLabeler {
  const inputs: Uint8Array[] = [];
  return {
    inputs,
    label(original) {
      inputs.push(Uint8Array.from(original));
      if (!(original[0] === 0xff && original[1] === 0xd8 && original[2] === 0xff)) {
        return Promise.resolve({ ok: false, error: "unsupported_image" });
      }
      const bytes = new Uint8Array(FAKE_AI_LABEL_PREFIX.length + original.length);
      bytes.set(FAKE_AI_LABEL_PREFIX);
      bytes.set(original, FAKE_AI_LABEL_PREFIX.length);
      return Promise.resolve({ ok: true, bytes, contentType: "image/jpeg" });
    },
  };
}
