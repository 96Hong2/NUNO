import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 기대값은 기획자 지시(꾸민 트윈이 기본 값 무대와 같은 자리, 같은 크기로 그려진다)에서 가져온다.
// 기본 값 무대는 base.jpg 를 그림 자리에 그대로 펼친다. 메이크업만 고르면 몸 모양이 바뀌지 않으므로,
// 꾸민 그림에서 분홍이 아닌 인물 자리의 위, 아래, 왼쪽, 오른쪽 끝이 마스크로 자른 base.jpg 와 같아야 한다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX5/H";
const PRESETS = ["yuna", "harin", "serin", "moa", "lulu", "noel"] as const;
// 인물 끝 자리의 허용 차이(사진 높이 대비). 사진이 0.83배로 줄면 머리 끝이 7% 안팎 내려간다.
const MAX_EDGE_SHIFT = 0.015;
// 무대 분홍과의 RGB 거리가 이보다 멀면 인물 화소로 본다. JPEG 흔들림(8 안팎)보다 넉넉히 크다.
const FIGURE_DISTANCE = 24;
// 정면 사진 위쪽 여백(사진 높이 대비). apps/mobile/src/ui/twin-front-layout.ts 의 TWIN_FRONT_TOP_PAD 와 같다.
// 「위아래」 끝값 108% 에 「다리 길이」 끝값 배율(골반에서 발목 6%, 그 길이는 발목 높이의 0.47 이하)을 곱한 만큼이다.
const TOP_PAD = 1.08 * (1 + 0.06 * 0.47) - 1;
// 무대 분홍 바탕(apps/mobile/src/ui/stage-config.ts 의 STAGE_PINK, #CDB7B9)
const PINK = [0xcd, 0xb7, 0xb9] as const;

interface DevResult {
  photo: string;
  stage: string;
  stageBox: { width: number; height: number };
  crop: { x: number; y: number; width: number; height: number };
}

interface Placed {
  /** 위, 아래, 왼쪽, 오른쪽 끝 차이 중 가장 큰 값(사진 높이 대비) */
  photoShift: number;
  stageShift: number;
  composite: string;
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function drawFront(page: Page, twin: string, params: object): Promise<DevResult> {
  const query = new URLSearchParams({ twin, params: JSON.stringify(params) });
  await page.goto(`/dev/twin-front?${query.toString()}`);
  await expect(page.getByTestId("dev-twin-front-done")).toBeVisible({ timeout: 60_000 });
  const result = await page.evaluate(
    () => (globalThis as { __nunoTwinFront?: DevResult }).__nunoTwinFront,
  );
  if (!result) throw new Error("정면 사진 결과가 없어요");
  return result;
}

/**
 * 정면 사진과 무대 그림에서 위쪽 여백을 뺀 사진 자리를 base.jpg 크기로 맞춰, 인물 끝 자리의 가장 큰 차이를 잰다.
 * 왼쪽부터 마스크로 자른 base.jpg, 정면 사진, 무대 그림을 붙인 그림을 함께 낸다.
 */
function measurePlace(page: Page, result: DevResult, base: string, mask: string): Promise<Placed> {
  return page.evaluate(
    async ({ result, base, mask, topPad, pink, figureDistance }) => {
      // 시험 파일은 DOM 타입 없이 돈다. 브라우저에서 쓰는 이름만 좁게 적는다.
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        imageSmoothingQuality: string;
        drawImage(image: Bitmap | Offscreen, ...rect: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
        putImageData(data: { data: Uint8ClampedArray }, x: number, y: number): void;
      }
      interface Offscreen {
        width: number;
        height: number;
        getContext(kind: "2d"): Context2d | null;
        convertToBlob(options: { type: string; quality: number }): Promise<Blob>;
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (width: number, height: number) => Offscreen;
      };
      const decode = (base64: string, type: string) =>
        dom.createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type }),
        );
      const baseImage = await decode(base, "image/jpeg");
      const maskImage = await decode(mask, "image/png");
      const photo = await decode(result.photo, "image/jpeg");
      const stage = await decode(result.stage, "image/png");
      const width = baseImage.width;
      const height = baseImage.height;
      const canvasOf = () => {
        const canvas = new dom.OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.imageSmoothingQuality = "high";
        return { canvas, context };
      };
      // 그림에서 위쪽 여백을 뺀 사진 자리(소스 사각)를 base.jpg 크기로 그린다.
      const place = (image: Bitmap, rect: number[]) => {
        const { canvas, context } = canvasOf();
        const [sx = 0, sy = 0, sw = 0, sh = 0] = rect;
        const top = (sh / (1 + topPad)) * topPad;
        context.drawImage(image, sx, sy + top, sw, sh - top, 0, 0, width, height);
        return canvas;
      };
      const ratio = stage.width / result.stageBox.width;
      const placed = {
        // 기본 사진을 자기 마스크로 잘라 무대 분홍 위에 올린 그림. 제자리에 그린 트윈은 이와 같아야 한다.
        base: (() => {
          const { canvas, context } = canvasOf();
          context.drawImage(maskImage, 0, 0, width, height);
          const alpha = context.getImageData(0, 0, width, height).data;
          context.drawImage(baseImage, 0, 0, width, height);
          const cut = context.getImageData(0, 0, width, height);
          for (let index = 0; index < cut.data.length; index += 4) {
            const a = (alpha[index] ?? 0) / 255;
            for (let channel = 0; channel < 3; channel += 1) {
              const photoValue = cut.data[index + channel] ?? 0;
              cut.data[index + channel] = photoValue * a + (pink[channel] ?? 0) * (1 - a);
            }
          }
          context.putImageData(cut, 0, 0);
          return canvas;
        })(),
        photo: place(photo, [0, 0, photo.width, photo.height]),
        stage: place(stage, [
          result.crop.x * ratio,
          result.crop.y * ratio,
          result.crop.width * ratio,
          result.crop.height * ratio,
        ]),
      };
      const data = (canvas: Offscreen) =>
        canvas.getContext("2d")?.getImageData(0, 0, width, height).data ?? new Uint8ClampedArray();
      const baseData = data(placed.base);
      const isFigure = (pixels: Uint8ClampedArray, index: number) =>
        Math.hypot(
          (pixels[index] ?? 0) - (pink[0] ?? 0),
          (pixels[index + 1] ?? 0) - (pink[1] ?? 0),
          (pixels[index + 2] ?? 0) - (pink[2] ?? 0),
        ) > figureDistance;
      const edges = (pixels: Uint8ClampedArray) => {
        let top = height;
        let bottom = 0;
        let left = width;
        let right = 0;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (!isFigure(pixels, (y * width + x) * 4)) continue;
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
        }
        return [top, bottom, left, right];
      };
      const baseEdges = edges(baseData);
      const shift = (canvas: Offscreen) => {
        const other = edges(data(canvas));
        return Math.max(...baseEdges.map((edge, i) => Math.abs(edge - (other[i] ?? 0)))) / height;
      };
      const sheet = new dom.OffscreenCanvas(width * 3, height);
      const sheetContext = sheet.getContext("2d");
      sheetContext?.drawImage(placed.base, 0, 0);
      sheetContext?.drawImage(placed.photo, width, 0);
      sheetContext?.drawImage(placed.stage, width * 2, 0);
      const blob = await sheet.convertToBlob({ type: "image/jpeg", quality: 0.8 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return {
        photoShift: shift(placed.photo),
        stageShift: shift(placed.stage),
        composite: btoa(binary),
      };
    },
    { result, base, mask, topPad: TOP_PAD, pink: PINK, figureDistance: FIGURE_DISTANCE },
  );
}

test("메이크업만 고른 트윈의 정면 사진과 무대 그림이 기본 사진(base.jpg)과 같은 자리, 같은 크기다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  for (const twin of PRESETS) {
    const base = readFileSync(`apps/mobile/assets/twins/${twin}/base.jpg`).toString("base64");
    const mask = readFileSync(`apps/mobile/assets/twins/${twin}/mask.png`).toString("base64");
    const result = await drawFront(page, twin, { makeup: "natural" });
    const placed = await measurePlace(page, result, base, mask);
    writeFileSync(`${EVIDENCE}/place-${twin}.jpg`, Buffer.from(placed.composite, "base64"));
    expect(placed.photoShift, `${twin} 정면 사진의 인물 끝 자리 차이`).toBeLessThanOrEqual(
      MAX_EDGE_SHIFT,
    );
    expect(placed.stageShift, `${twin} 무대 그림의 인물 끝 자리 차이`).toBeLessThanOrEqual(
      MAX_EDGE_SHIFT,
    );
  }
  expect(errors).toEqual([]);
});
