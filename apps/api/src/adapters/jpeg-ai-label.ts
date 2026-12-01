import { readFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import type { AiLabeler, AiLabelResult } from "../share/ports.ts";

/** 미리 그린 「AI 생성」 표시. 서버에 한글 글꼴이 없어도 되게 그림으로 둔다. */
const LABEL_PATH = new URL("../../assets/ai-label.png", import.meta.url);
/** 다시 묶는 JPEG 품질 */
const JPEG_QUALITY = 90;
/** 원본 가장자리와 표시 사이 여백. 원본 폭에 대한 비율이다. */
const MARGIN_RATIO = 0.03;
/** 원본이 표시보다 작을 때 표시를 줄이는 폭(원본 폭의 1/4) */
const SMALL_LABEL_RATIO = 0.25;
/** 사본으로 만들 원본의 화소 상한. 생성 결과는 이보다 훨씬 작다. */
const MAX_RESOLUTION_MP = 40;
const MAX_MEMORY_MB = 512;

interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

const isJpeg = (bytes: Uint8Array) =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** 가장 가까운 화소로 줄인다. 표시가 원본보다 클 때만 쓴다. */
function resize(src: Rgba, width: number, height: number): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / height));
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / width));
      const from = (sy * src.width + sx) * 4;
      data.set(src.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** 원본에 맞는 표시 크기와 자리. 들어가면 제 크기에 여백을 두고, 아니면 원본 폭의 1/4 로 줄인다. */
function placeLabel(label: Rgba, image: { width: number; height: number }) {
  const margin = Math.floor(image.width * MARGIN_RATIO);
  if (label.width + margin * 2 <= image.width && label.height + margin * 2 <= image.height) {
    return { label, x: margin, y: margin };
  }
  const width = Math.max(1, Math.floor(image.width * SMALL_LABEL_RATIO));
  const height = Math.max(1, Math.round((label.height * width) / label.width));
  return { label: resize(label, width, height), x: 0, y: 0 };
}

/** 표시를 알파로 섞어 얹는다. 원본 밖으로 넘치는 부분은 자른다. */
function overlay(image: Rgba, label: Rgba, left: number, top: number) {
  const right = Math.min(image.width, left + label.width);
  const bottom = Math.min(image.height, top + label.height);
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const from = ((y - top) * label.width + (x - left)) * 4;
      const alpha = (label.data[from + 3] ?? 0) / 255;
      if (alpha === 0) continue;
      const to = (y * image.width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const base = image.data[to + c] ?? 0;
        image.data[to + c] = Math.round((label.data[from + c] ?? 0) * alpha + base * (1 - alpha));
      }
    }
  }
}

/**
 * 순수 JS(jpeg-js, pngjs)로 원본 JPEG 를 풀고 왼쪽 위에 「AI 생성」 을 얹어 다시 JPEG 로 묶는다.
 * 머리 바이트가 JPEG 가 아니거나 풀리지 않으면 unsupported_image 다.
 */
export function createJpegAiLabeler(labelPng: Uint8Array = readFileSync(LABEL_PATH)): AiLabeler {
  const label: Rgba = PNG.sync.read(labelPng);
  return {
    label(original): Promise<AiLabelResult> {
      if (!isJpeg(original)) return Promise.resolve({ ok: false, error: "unsupported_image" });
      let image: Rgba;
      try {
        image = jpeg.decode(original, {
          useTArray: true,
          formatAsRGBA: true,
          maxResolutionInMP: MAX_RESOLUTION_MP,
          maxMemoryUsageInMB: MAX_MEMORY_MB,
        });
      } catch {
        return Promise.resolve({ ok: false, error: "unsupported_image" });
      }
      const placed = placeLabel(label, image);
      overlay(image, placed.label, placed.x, placed.y);
      const encoded = jpeg.encode(image, JPEG_QUALITY);
      return Promise.resolve({
        ok: true,
        bytes: new Uint8Array(encoded.data),
        contentType: "image/jpeg",
      });
    },
  };
}
