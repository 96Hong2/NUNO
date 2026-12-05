import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX6 W5 에서 가져온다. 「눈」 탭으로 얼굴을 확대하면 눈코입이 사진 해상도만큼 또렷해야 한다.
// 고치기 전에는 1배로 그린 캔버스를 뷰 transform 으로 늘렸다. 이 시험은 1배 화면의 같은 자리를 같은 배율로
// 늘린 그림(고치기 전 방식과 같은 결과)을 그 자리에서 만들어, 지금 확대 화면이 그보다 또렷한지 숫자로 잰다.
// 장치 배율 1 은 확대 화면이 원래 거칠어 비교가 흐려지므로 2 로 연다.
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const EVIDENCE = "docs/plans/evidence/UX6/B";

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const visible = (page: Page, locator: Locator) => locator.and(page.locator(":not([inert] *)"));
const zoomOut = (page: Page) =>
  visible(page, page.getByRole("button", { name: "축소", exact: true }));
const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("화면에 그려지지 않았어요");
  return rect;
}

/** 확대 층의 transform 을 배율과 옮김으로 읽는다. 옮긴 뒤 키우므로 matrix(s, 0, 0, s, x, y) 꼴이다 */
async function stageView(page: Page) {
  const transform = await page
    .getByTestId("twin-edit-zoom")
    .evaluate(
      (node) =>
        (
          globalThis as unknown as { getComputedStyle(e: unknown): { transform: string } }
        ).getComputedStyle(node).transform,
    );
  if (transform === "none") return { zoom: 1, x: 0, y: 0 };
  const values = transform
    .replace(/^matrix\(|\)$/g, "")
    .split(",")
    .map((value: string) => Number(value.trim()));
  return { zoom: values[0] ?? 1, x: values[4] ?? 0, y: values[5] ?? 0 };
}

/** 캔버스가 새 배율로 다시 그릴 때까지 화면 갱신을 몇 번 기다린다 */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame(cb: () => void): void };
        let left = 4;
        const tick = () => (left-- > 0 ? g.requestAnimationFrame(tick) : resolve());
        g.requestAnimationFrame(tick);
      }),
  );
}

interface Sharpness {
  /** 지금 확대 화면의 라플라시안 분산 */
  sharp: number;
  /** 1배 화면을 같은 배율로 늘린 그림(고치기 전 방식)의 라플라시안 분산 */
  stretched: number;
  /** 두 그림을 16x16 칸 평균 밝기로 줄여 비교한 평균 차. 같은 자리, 같은 크기면 작다 */
  aligned: number;
  /** 늘린 그림을 칸 폭의 절반만큼 옮겨 비교한 평균 차. aligned 가 이보다 충분히 작아야 자리가 맞는 것이다 */
  shifted: number;
}

/**
 * 두 PNG 를 브라우저 2D 캔버스로 읽어 잰다. 1배 그림은 확대 그림과 같은 픽셀 크기로 겹선형 보간해 늘린다.
 * 합성기가 transform scale 로 캔버스 비트맵을 늘리는 것과 같은 보간이다.
 */
async function measure(page: Page, zoomed: Buffer, whole: Buffer): Promise<Sharpness> {
  return page.evaluate(
    async ({ zoomedB64, wholeB64 }) => {
      const g = globalThis as unknown as {
        atob(s: string): string;
        createImageBitmap(b: unknown): Promise<{ width: number; height: number }>;
        Blob: new (parts: unknown[], opts: { type: string }) => unknown;
        OffscreenCanvas: new (
          w: number,
          h: number,
        ) => {
          getContext(kind: "2d"): {
            imageSmoothingEnabled: boolean;
            imageSmoothingQuality: string;
            drawImage(img: unknown, x: number, y: number, w: number, h: number): void;
            getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
          };
        };
      };
      const bitmap = async (b64: string) => {
        const raw = g.atob(b64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
        return g.createImageBitmap(new g.Blob([bytes], { type: "image/png" }));
      };
      const sharpImage = await bitmap(zoomedB64);
      const wholeImage = await bitmap(wholeB64);
      const width = sharpImage.width;
      const height = sharpImage.height;
      const gray = (image: unknown, dx = 0, dy = 0) => {
        const canvas = new g.OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "low";
        context.drawImage(image, dx, dy, width, height);
        const { data } = context.getImageData(0, 0, width, height);
        const out = new Float64Array(width * height);
        for (let i = 0; i < out.length; i += 1) {
          out[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
        }
        return out;
      };
      const laplacianVariance = (pixels: Float64Array) => {
        const values: number[] = [];
        for (let y = 1; y < height - 1; y += 1) {
          for (let x = 1; x < width - 1; x += 1) {
            const i = y * width + x;
            values.push(
              pixels[i - 1]! + pixels[i + 1]! + pixels[i - width]! + pixels[i + width]! - 4 * pixels[i]!,
            );
          }
        }
        const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
        return values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
      };
      const blocks = (pixels: Float64Array) => {
        const n = 16;
        const out: number[] = [];
        for (let by = 0; by < n; by += 1) {
          for (let bx = 0; bx < n; bx += 1) {
            let sum = 0;
            let count = 0;
            for (let y = Math.floor((by * height) / n); y < Math.floor(((by + 1) * height) / n); y += 1) {
              for (let x = Math.floor((bx * width) / n); x < Math.floor(((bx + 1) * width) / n); x += 1) {
                sum += pixels[y * width + x]!;
                count += 1;
              }
            }
            out.push(sum / count);
          }
        }
        return out;
      };
      const blockDiff = (a: Float64Array, b: Float64Array) => {
        const left = blocks(a);
        const right = blocks(b);
        return left.reduce((sum, v, i) => sum + Math.abs(v - right[i]!), 0) / left.length;
      };
      const sharp = gray(sharpImage);
      const stretched = gray(wholeImage);
      const shiftedImage = gray(wholeImage, width / 32, height / 32);
      return {
        sharp: laplacianVariance(sharp),
        stretched: laplacianVariance(stretched),
        aligned: blockDiff(sharp, stretched),
        shifted: blockDiff(sharp, shiftedImage),
      };
    },
    { zoomedB64: zoomed.toString("base64"), wholeB64: whole.toString("base64") },
  );
}

test("W5: 「눈」 탭으로 확대한 얼굴은 1배 그림을 늘린 것보다 또렷하고, 늘린 그림과 같은 자리, 같은 크기에 그려진다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/twin/edit?twin=harin");
  await expect(page.getByRole("heading", { level: 1, name: "하린 꾸미기" })).toBeVisible();
  const figure = page.getByTestId("twin-edit-figure-ready");
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();

  await editTab(page, "눈").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  await settle(page);
  const view = await stageView(page);
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));

  // 무대 가운데 위쪽, 얼굴이 놓이는 자리의 정사각. 단추와 배지가 없는 자리다.
  const side = stage.width * 0.4;
  const zoomedClip = {
    x: stage.x + stage.width / 2 - side / 2,
    y: stage.y + stage.height * 0.42 - side / 2,
    width: side,
    height: side,
  };
  await page.screenshot({ path: `${EVIDENCE}/W5-web-eyes-zoomed-dpr2.png` });
  const zoomed = await page.screenshot({
    clip: zoomedClip,
    path: `${EVIDENCE}/W5-web-eyes-zoomed-face-dpr2.png`,
  });

  // 확대 화면의 한 점 q 는 1배 화면의 p = 가운데 + (q - 가운데 - 옮김) / 배율 에 있던 것이다.
  const middle = { x: stage.width / 2, y: stage.height / 2 };
  const back = (q: number, mid: number, pan: number) => mid + (q - mid - pan) / view.zoom;
  const wholeClip = {
    x: stage.x + back(zoomedClip.x - stage.x, middle.x, view.x),
    y: stage.y + back(zoomedClip.y - stage.y, middle.y, view.y),
    width: side / view.zoom,
    height: side / view.zoom,
  };

  // 같은 탭에서 「축소」 로 1배까지 줄여 무대 크기를 그대로 둔다.
  while ((await stageView(page)).zoom > 1) await zoomOut(page).click();
  await expect.poll(async () => await stageView(page)).toEqual({ zoom: 1, x: 0, y: 0 });
  expect(await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."))).toEqual(stage);
  await settle(page);
  const whole = await page.screenshot({
    clip: wholeClip,
    path: `${EVIDENCE}/W5-web-eyes-whole-face-dpr2.png`,
  });

  const result = await measure(page, zoomed, whole);
  console.log(`확대 얼굴 선명도 ${JSON.stringify(result)}`);
  // 고치기 전 방식은 1배 그림을 늘린 것이라 지금 확대 화면과 선명도가 같다. 사진에서 다시 그리면 그보다 커야 한다.
  expect(result.sharp).toBeGreaterThan(result.stretched * 1.5);
  // 자리와 크기가 같으면 칸 평균 밝기가 거의 같고, 조금만 어긋나도 차이가 커진다.
  expect(result.aligned).toBeLessThan(result.shifted / 2);
  expect(errors).toEqual([]);
});
