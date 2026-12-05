import { inflateSync } from "node:zlib";

export interface Pixels {
  width: number;
  height: number;
  /** 화소마다 RGBA 네 바이트 */
  rgba: Uint8Array;
}

/** Playwright 스크린숏(8비트 RGB 나 RGBA, 비월 없음 PNG)과 8비트 회색조 PNG 를 화소 배열로 푼다. 회색조는 R, G, B 에 같은 값을 넣는다. */
export function decodePng(png: Buffer): Pixels {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const chunks: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const colorType = body[9];
      if (
        body[8] !== 8 ||
        body[12] !== 0 ||
        (colorType !== 0 && colorType !== 2 && colorType !== 6)
      ) {
        throw new Error("8비트 회색조, RGB, RGBA 가 아닌 PNG 는 풀지 못해요");
      }
      channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
    } else if (type === "IDAT") {
      chunks.push(body);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const value = raw[y * (stride + 1) + 1 + i] ?? 0;
      const left = i >= channels ? (rows[y * stride + i - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[(y - 1) * stride + i] ?? 0) : 0;
      const upLeft = y > 0 && i >= channels ? (rows[(y - 1) * stride + i - channels] ?? 0) : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predictor = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      rows[y * stride + i] = (value + predictor) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        const source = channels === 1 && c < 3 ? 0 : c;
        rgba[(y * width + x) * 4 + c] =
          source < channels ? (rows[y * stride + x * channels + source] ?? 0) : 255;
      }
    }
  }
  return { width, height, rgba };
}

/** (x, y) 둘레 3x3 화소의 평균 밝기(0~255) */
export function lumaAround(pixels: Pixels, x: number, y: number): number {
  let sum = 0;
  let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (px < 0 || py < 0 || px >= pixels.width || py >= pixels.height) continue;
      const i = (py * pixels.width + px) * 4;
      sum +=
        0.299 * (pixels.rgba[i] ?? 0) +
        0.587 * (pixels.rgba[i + 1] ?? 0) +
        0.114 * (pixels.rgba[i + 2] ?? 0);
      count += 1;
    }
  }
  return count === 0 ? 0 : sum / count;
}
