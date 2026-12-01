import { expect, type Page } from "@playwright/test";

// 서버에 올라간 정면 사진을 같은 꾸민 값의 무대 그림과 견준다. 무대 그림은 개발 화면 「정면 사진 보기」 가 그린다.
// 판정 기준(채널 평균 절대 차이 255 의 4% 이하)은 e2e/twin-front-render.spec.ts 와 같다.

interface DevResult {
  stage: string;
  stageBox: { width: number; height: number };
  crop: { x: number; y: number; width: number; height: number };
}

export interface StageComparison {
  /** 채널 평균 절대 차이(0~1) */
  meanDiff: number;
  /** 왼쪽 올라간 사진(줄임), 오른쪽 무대 그림의 같은 자리를 붙인 JPEG(base64) */
  composite: string;
}

/** 개발 화면에서 그 꾸민 값의 무대 그림을 그린다 */
async function drawStage(page: Page, twin: string, params: object): Promise<DevResult> {
  const query = new URLSearchParams({ twin, params: JSON.stringify(params) });
  await page.goto(`/dev/twin-front?${query.toString()}`);
  await expect(page.getByTestId("dev-twin-front-done")).toBeVisible({ timeout: 60_000 });
  const result = await page.evaluate(
    () => (globalThis as { __nunoTwinFront?: DevResult }).__nunoTwinFront,
  );
  if (!result) throw new Error("무대 그림 결과가 없어요");
  return result;
}

/** 올라간 사진 바이트를 무대 그림의 같은 자리 폭으로 줄여 채널 평균 절대 차이를 잰다 */
export async function compareWithStage(
  page: Page,
  twin: string,
  params: object,
  photo: Buffer,
): Promise<StageComparison> {
  const stageFrom = await drawStage(page, twin, params);
  return page.evaluate(
    async ({ photoBase64, stageFrom }) => {
      // 시험 파일은 DOM 타입 없이 돈다. 브라우저에서 쓰는 이름만 좁게 적는다.
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        fillStyle: string;
        imageSmoothingQuality: string;
        fillRect(x: number, y: number, w: number, h: number): void;
        drawImage(image: Bitmap, ...rect: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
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
      const photoImage = await decode(photoBase64, "image/jpeg");
      const stage = await decode(stageFrom.stage, "image/png");
      const ratio = stage.width / stageFrom.stageBox.width;
      const source = [
        stageFrom.crop.x * ratio,
        stageFrom.crop.y * ratio,
        stageFrom.crop.width * ratio,
        stageFrom.crop.height * ratio,
      ];
      const width = Math.round(source[2] ?? 0);
      const height = Math.round(source[3] ?? 0);
      const canvasOf = (w: number, h: number) => {
        const canvas = new dom.OffscreenCanvas(w, h);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.imageSmoothingQuality = "high";
        return { canvas, context };
      };
      const pixels = (image: Bitmap, rect: number[]) => {
        const { context } = canvasOf(width, height);
        context.drawImage(image, ...rect, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      };
      const stagePixels = pixels(stage, source);
      const photoPixels = pixels(photoImage, [0, 0, photoImage.width, photoImage.height]);
      let sum = 0;
      for (let index = 0; index < stagePixels.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
          sum += Math.abs(
            (stagePixels[index + channel] ?? 0) - (photoPixels[index + channel] ?? 0),
          );
        }
      }
      const gap = 8;
      const { canvas, context } = canvasOf(width * 2 + gap, height);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(photoImage, 0, 0, width, height);
      context.drawImage(stage, ...source, width + gap, 0, width, height);
      const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
      let text = "";
      for (const byte of new Uint8Array(await blob.arrayBuffer())) text += String.fromCharCode(byte);
      return { meanDiff: sum / (width * height * 3) / 255, composite: btoa(text) };
    },
    { photoBase64: photo.toString("base64"), stageFrom },
  );
}
