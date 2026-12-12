import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX9 DoD U10, U11 에서 가져온다. 아이폰과 같은 화면 밀도(3배)로 찍는다.
// 「끈 그림」 은 얼굴 확대용 그림 요청을 막아 사진만으로 그린 그림이다.
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });

const EVIDENCE = "docs/plans/evidence/UX9";
const DPR = 3;
const FACE_IMAGE = /face\.jpg/;
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";

interface Landmarks {
  image: { width: number; height: number };
  face: number[][];
  pose: number[][];
}
interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
const HARIN = JSON.parse(
  readFileSync("apps/mobile/assets/twins/harin/landmarks.json", "utf8"),
) as Landmarks;
const HARIN_FACE_RECT = (
  JSON.parse(readFileSync("apps/mobile/assets/twins/face-detail.json", "utf8")) as {
    items: Record<string, Rect>;
  }
).items.harin!;

// Face Mesh 점 번호: 두 눈꼬리와 눈꺼풀, 코끝, 두 입꼬리와 입술 가운데
const FEATURES = [33, 133, 159, 145, 263, 362, 386, 374, 1, 61, 291, 0, 13, 14, 17];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("화면에 그려지지 않았어요");
  return rect;
}

/** 무대에서 그림이 보이는 자리. 위쪽 배지와 아래 단추 줄은 뺀다 */
async function stageClip(page: Page) {
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));
  return { x: stage.x, y: stage.y + 56, width: stage.width, height: stage.height - 56 - 64 };
}

/** 그림이 더 바뀌지 않을 때까지 찍는다. 얼굴 확대용 그림은 사진보다 늦게 올 수 있다 */
async function settledShot(page: Page, clip: Rect) {
  let last = await page.screenshot({ clip });
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(200);
    const next = await page.screenshot({ clip });
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("그림이 멈추지 않아요");
}

/**
 * 하린 사진 픽셀 좌표를 화면 사진(clip 안, 3배 화소) 좌표로 바꾸는 함수.
 * 「twin-edit-subject」 는 얼굴 점과 몸 점을 감싼 사각이라, 사진 비율 좌표를 그 사각에 펼친다.
 */
async function photoToShot(page: Page, clip: Rect) {
  const subject = await box(page.getByTestId("twin-edit-subject"));
  const points = [...HARIN.face, ...HARIN.pose].map((p) => ({
    x: Math.min(1, Math.max(0, p[0]!)),
    y: Math.min(1, Math.max(0, p[1]!)),
  }));
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  const scaleX = subject.width / ((maxX - minX) * HARIN.image.width);
  const scaleY = subject.height / ((maxY - minY) * HARIN.image.height);
  return {
    subject,
    scaleX: scaleX * DPR,
    scaleY: scaleY * DPR,
    at: (x: number, y: number) => ({
      x:
        (subject.x + ((x / HARIN.image.width - minX) / (maxX - minX)) * subject.width - clip.x) *
        DPR,
      y:
        (subject.y + ((y / HARIN.image.height - minY) / (maxY - minY)) * subject.height - clip.y) *
        DPR,
    }),
  };
}

interface Regions {
  /** 눈코입 둘레 사각(화면 사진 화소) */
  features: Rect;
  /** 얼굴 확대용 그림을 자른 사각에 맞춘 타원(화면 사진 화소) */
  ellipse: { cx: number; cy: number; rx: number; ry: number };
}

/**
 * 켠 그림과 끈 그림을 브라우저 캔버스로 견준다. 눈코입 사각의 라플라시안 분산 둘과,
 * 타원 가장자리 띠(반지름 0.9~1), 그 띠의 맨 끝 고리(0.97~1), 띠 안쪽(반지름 0~0.6)의 평균 화소 차이를 돌려준다.
 */
async function compare(page: Page, on: Buffer, off: Buffer, regions: Regions) {
  return page.evaluate(
    async ({ a, b, regions }) => {
      // 시험 파일은 DOM 타입 없이 돈다. 브라우저에서 쓰는 이름만 좁게 적는다.
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        drawImage(image: Bitmap, x: number, y: number): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (
          width: number,
          height: number,
        ) => { getContext(kind: "2d"): Context2d | null };
      };
      const pixels = async (base64: string) => {
        const bitmap = await dom.createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], {
            type: "image/png",
          }),
        );
        const context = new dom.OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.drawImage(bitmap, 0, 0);
        return {
          width: bitmap.width,
          height: bitmap.height,
          data: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
        };
      };
      const [one, two] = await Promise.all([pixels(a), pixels(b)]);
      const { width, height } = one;
      const gray = (image: typeof one, x: number, y: number) => {
        const k = (y * width + x) * 4;
        return 0.299 * image.data[k]! + 0.587 * image.data[k + 1]! + 0.114 * image.data[k + 2]!;
      };
      const laplacianVariance = (image: typeof one) => {
        const { x, y, width: w, height: h } = regions.features;
        const values: number[] = [];
        for (let j = Math.max(1, Math.round(y)); j < Math.min(height - 1, y + h); j += 1) {
          for (let i = Math.max(1, Math.round(x)); i < Math.min(width - 1, x + w); i += 1) {
            values.push(
              gray(image, i - 1, j) +
                gray(image, i + 1, j) +
                gray(image, i, j - 1) +
                gray(image, i, j + 1) -
                4 * gray(image, i, j),
            );
          }
        }
        const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
        return values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
      };
      const { cx, cy, rx, ry } = regions.ellipse;
      let band = 0;
      let bandCount = 0;
      let edge = 0;
      let edgeCount = 0;
      let inner = 0;
      let innerCount = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const r = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
          if (r > 1 || (r > 0.6 && r < 0.9)) continue;
          const k = (y * width + x) * 4;
          let delta = 0;
          for (let c = 0; c < 3; c += 1) delta += Math.abs(one.data[k + c]! - two.data[k + c]!);
          if (r >= 0.9) {
            band += delta / 3;
            bandCount += 1;
            if (r >= 0.97) {
              edge += delta / 3;
              edgeCount += 1;
            }
          } else {
            inner += delta / 3;
            innerCount += 1;
          }
        }
      }
      return {
        sharpOn: laplacianVariance(one),
        sharpOff: laplacianVariance(two),
        bandDiff: band / bandCount,
        edgeDiff: edge / edgeCount,
        innerDiff: inner / innerCount,
        bandCount,
      };
    },
    { a: on.toString("base64"), b: off.toString("base64"), regions },
  );
}

/**
 * 지금 화면의 얼굴 폭 기본값 그림과 +100 그림을 찍는다.
 * differFrom 을 주면 기본값 그림이 그 그림과 달라질 때까지 기다린다. 얼굴 확대용 그림은 파일을 받은 뒤에도
 * 풀어 그리기까지 시간이 걸려, 사진만 그린 화면이 잠깐 멈춰 보일 수 있다.
 */
async function shots(page: Page, figure: Locator, differFrom?: Buffer) {
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  const clip = await stageClip(page);
  if (differFrom) {
    await expect
      .poll(async () => (await page.screenshot({ clip })).equals(differFrom), { timeout: 30_000 })
      .toBe(false);
  }
  // 얼굴 확대는 자리를 옮기며 맞춘다. 그림이 멈춘 뒤에 자리를 잰다.
  const plain = await settledShot(page, clip);
  const map = await photoToShot(page, clip);
  const width = page.getByRole("slider", { name: "얼굴 폭", exact: true });
  await width.focus();
  await page.keyboard.press("End");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100, 눈 크기 0,/);
  await expect.poll(async () => (await page.screenshot({ clip })).equals(plain)).toBe(false);
  const wide = await settledShot(page, clip);
  return { clip, map, plain, wide };
}

test("U10, U11: 얼굴 확대 화면은 얼굴 확대용 그림으로 눈코입이 또렷하고, 그림 가장자리 경계가 없으며, 막대를 밀면 그림도 같은 그물로 움직인다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  // 화면을 다시 읽을 때 「저장하지 않고 나갈까요?」 확인이 떠도 그대로 나간다.
  page.on("dialog", (dialog) => void dialog.accept());
  mkdirSync(EVIDENCE, { recursive: true });

  // 「트윈」 칸의 「얼굴형」 바로가기로 얼굴 확대 화면을 열면 얼굴 확대용 그림을 받는다.
  const faceRequests: string[] = [];
  page.on("requestfinished", (request) => {
    if (FACE_IMAGE.test(request.url())) faceRequests.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page
    .getByRole("tablist", { name: "피팅룸 칸" })
    .getByRole("tab", { name: "트윈", exact: true })
    .click();
  await readyFigure(page, "twin-cell-figure");
  // 확대하지 않은 「트윈」 칸은 얼굴 확대용 그림을 받지 않는다.
  expect(faceRequests).toEqual([]);
  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  await expect(page).toHaveURL(/\/twin\/edit\?twin=harin&tab=face$/);
  await readyFigure(page, "twin-edit-figure");
  await expect.poll(() => faceRequests.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);

  // 끈 그림: 얼굴 확대용 그림 요청을 막고 같은 화면을 다시 읽는다.
  await page.route(FACE_IMAGE, (route) => route.abort());
  await page.reload();
  const offFigure = await readyFigure(page, "twin-edit-figure");
  const off = await shots(page, offFigure);
  // 끈 화면은 그림 요청을 일부러 막아 그 오류만 찍힌다. 켠 화면의 오류는 따로 본다.
  expect(errors.filter((text) => !text.includes("net::ERR_FAILED"))).toEqual([]);
  errors.splice(0);

  // 켠 그림: 막은 요청을 풀고 다시 읽는다. 같은 자리, 같은 배율이어야 견줄 수 있다.
  await page.unroute(FACE_IMAGE);
  await page.reload();
  const onFigure = await readyFigure(page, "twin-edit-figure");
  const on = await shots(page, onFigure, off.plain);
  expect(errors).toEqual([]);
  expect(off.clip).toEqual(on.clip);
  expect(off.map.subject).toEqual(on.map.subject);

  const featurePoints = FEATURES.map((i) =>
    on.map.at(HARIN.face[i]![0]! * HARIN.image.width, HARIN.face[i]![1]! * HARIN.image.height),
  );
  const fx = featurePoints.map((p) => p.x);
  const fy = featurePoints.map((p) => p.y);
  const padX = (Math.max(...fx) - Math.min(...fx)) * 0.15;
  const padY = (Math.max(...fy) - Math.min(...fy)) * 0.15;
  const center = on.map.at(
    HARIN_FACE_RECT.x + HARIN_FACE_RECT.width / 2,
    HARIN_FACE_RECT.y + HARIN_FACE_RECT.height / 2,
  );
  const regions: Regions = {
    features: {
      x: Math.min(...fx) - padX,
      y: Math.min(...fy) - padY,
      width: Math.max(...fx) - Math.min(...fx) + 2 * padX,
      height: Math.max(...fy) - Math.min(...fy) + 2 * padY,
    },
    ellipse: {
      cx: center.x,
      cy: center.y,
      rx: (HARIN_FACE_RECT.width / 2) * on.map.scaleX,
      ry: (HARIN_FACE_RECT.height / 2) * on.map.scaleY,
    },
  };
  const plain = await compare(page, on.plain, off.plain, regions);
  const wide = await compare(page, on.wide, off.wide, regions);
  writeFileSync(`${EVIDENCE}/U10-face-detail-on.png`, on.plain);
  writeFileSync(`${EVIDENCE}/U10-face-detail-off.png`, off.plain);
  writeFileSync(`${EVIDENCE}/U11-face-width100-on.png`, on.wide);
  writeFileSync(`${EVIDENCE}/U11-face-width100-off.png`, off.wide);
  writeFileSync(
    `${EVIDENCE}/U10-U11-measure.json`,
    `${JSON.stringify({ regions, plain, wide }, null, 2)}\n`,
  );

  // U10: 눈코입 사각의 라플라시안 분산이 끈 그림의 1.5배 이상이다.
  expect(plain.sharpOn / plain.sharpOff).toBeGreaterThanOrEqual(1.5);
  // U11: 그림 가장자리 띠의 차이가 띠 안쪽보다 작아 경계가 드러나지 않는다.
  expect(plain.bandCount).toBeGreaterThan(0);
  expect(plain.bandDiff).toBeLessThan(plain.innerDiff);
  // 띠 바깥쪽은 머리카락과 배경이라 원래 차이가 작다. 경계를 직접 보려고 그림 맨 끝 고리에서
  // 켠 그림과 끈 그림이 거의 같은지(띠 안쪽 차이의 1/10 아래) 본다. 흐린 띠 없이 끊으면 여기서 걸린다.
  expect(plain.edgeDiff).toBeLessThan(plain.innerDiff * 0.1);
  // U11: 얼굴 폭을 민 뒤에도 얼굴 확대용 그림이 그려져 U10 만큼 또렷하다.
  expect(wide.sharpOn / wide.sharpOff).toBeGreaterThanOrEqual(1.5);
  // U11: 얼굴 폭을 민 뒤에도 켠 그림과 끈 그림의 차이가 기본값일 때와 비슷하다. 그림이 그물을 따라가지 않으면
  // 휘지 않은 얼굴이 휜 사진 위에 겹쳐 차이가 커진다. 1.5배는 또렷해진 몫을 넘는 차이를 잡는 여유다.
  expect(wide.innerDiff).toBeLessThan(plain.innerDiff * 1.5);
});
