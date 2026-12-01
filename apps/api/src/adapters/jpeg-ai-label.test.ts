import { readFileSync } from "node:fs";
import jpeg from "jpeg-js";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { createJpegAiLabeler } from "./jpeg-ai-label.ts";

// 공유 사본 어댑터 시험. 사본은 원본 JPEG 의 왼쪽 위에만 「AI 생성」 이 얹히고 크기는 원본과 같아야 한다.
const label = PNG.sync.read(readFileSync(new URL("../../assets/ai-label.png", import.meta.url)));
const twinJpeg = readFileSync(
  new URL("../../../mobile/assets/twins/harin/base.jpg", import.meta.url),
);
const webp = readFileSync(
  new URL("../../../mobile/assets/onboarding-looks/harin_w18_w14.webp", import.meta.url),
);
/** 가짜 공급사의 1x1 흰 JPEG(`fake-provider.ts` 의 WHITE_PIXEL_JPEG 와 같은 바이트) */
const WHITE_PIXEL_JPEG = Uint8Array.from(
  atob(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  ),
  (char) => char.charCodeAt(0),
);

const decode = (bytes: Uint8Array) => jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });

/** 영역 안 화소의 RGB 차이 평균 */
function meanDiff(
  a: { width: number; data: Uint8Array },
  b: { width: number; data: Uint8Array },
  box: { x: number; y: number; w: number; h: number },
) {
  let sum = 0;
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const i = (y * a.width + x) * 4;
      for (let c = 0; c < 3; c += 1) sum += Math.abs((a.data[i + c] ?? 0) - (b.data[i + c] ?? 0));
    }
  }
  return sum / (box.w * box.h * 3);
}

async function labeled(original: Uint8Array) {
  const result = await createJpegAiLabeler().label(original);
  if (!result.ok) throw new Error(`사본을 만들지 못했다: ${result.error}`);
  return result;
}

describe("공유 사본 「AI 생성」 얹기", () => {
  it("트윈 사진 크기의 JPEG 는 같은 크기의 JPEG 사본이 되고, 왼쪽 위 표시 자리만 달라진다", async () => {
    const original = decode(twinJpeg);
    const result = await labeled(twinJpeg);
    expect(result.contentType).toBe("image/jpeg");
    expect([...result.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const copy = decode(result.bytes);
    expect({ width: copy.width, height: copy.height }).toEqual({
      width: original.width,
      height: original.height,
    });
    // 표시 자리(여백 3% 안쪽)는 눈에 띄게 다르고, 오른쪽 아래는 다시 묶은 손실만큼만 다르다.
    const margin = Math.floor(original.width * 0.03);
    const labelBox = { x: margin, y: margin, w: label.width, h: label.height };
    const farBox = {
      x: original.width - label.width - margin,
      y: original.height - label.height - margin,
      w: label.width,
      h: label.height,
    };
    expect(meanDiff(copy, original, labelBox)).toBeGreaterThan(20);
    expect(meanDiff(copy, original, farBox)).toBeLessThan(5);
  });

  it("1x1 흰 JPEG 도 거절하지 않고 1x1 사본을 만든다", async () => {
    const copy = decode((await labeled(WHITE_PIXEL_JPEG)).bytes);
    expect({ width: copy.width, height: copy.height }).toEqual({ width: 1, height: 1 });
  });

  it("표시보다 작은 원본은 표시를 원본 폭의 1/4 로 줄여 얹고 원본 크기를 지킨다", async () => {
    const width = 60;
    const height = 40;
    const gray = new Uint8Array(width * height * 4).fill(128);
    const small = jpeg.encode({ width, height, data: gray }, 95).data;
    const copy = decode((await labeled(small)).bytes);
    expect({ width: copy.width, height: copy.height }).toEqual({ width, height });
    const original = decode(small);
    // 줄인 표시는 폭 15화소다. 그 안쪽은 달라지고, 오른쪽 아래 모서리는 그대로다.
    const scaledHeight = Math.max(1, Math.round((label.height * 15) / label.width));
    expect(meanDiff(copy, original, { x: 0, y: 0, w: 15, h: scaledHeight })).toBeGreaterThan(10);
    expect(meanDiff(copy, original, { x: 40, y: 25, w: 20, h: 15 })).toBeLessThan(5);
  });

  it("WebP, PNG, 깨진 JPEG 는 unsupported_image 로 거절한다", async () => {
    const labeler = createJpegAiLabeler();
    const png = readFileSync(new URL("../../assets/ai-label.png", import.meta.url));
    const broken = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x01, 0x02]);
    for (const bytes of [webp, png, broken, new Uint8Array()]) {
      expect(await labeler.label(bytes)).toEqual({ ok: false, error: "unsupported_image" });
    }
  });
});
