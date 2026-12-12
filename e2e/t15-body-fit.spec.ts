import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  adjustStage,
  changedShare,
  fittingCell,
  legLengthOf,
  measureExposure,
  OUTER,
  readyFigure,
  saveBody,
  settleStage,
  wearBodyFitOutfit,
  type BodyEdit,
  type Exposure,
} from "./body-fit-stage";
import { decodePng, type Pixels } from "./png-pixels";

// 체형을 바꿔 저장한 하린에게 견본 옷 다섯 벌을 입히면, 처음 체형처럼 옷이 몸을 덮는다.
// 기대값은 plan_T15 DoD: 비치는 몸 화소 비율이 처음 체형보다 1%p 넘게 크지 않다,
// 처음 체형 무대는 레깅스 상자 위 끝보다 위가 고치기 전 main 에서 찍은 그림과 같다, 「이대로 입히기」 결과 그림은 무대 화면과 같다,
// 꾸민 트윈에서 「옷 조정」 크기는 체형에 맞춘 옷 자리에 곱해지고 「내 코디」 로 다시 입혀도 같다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/T15";
/** 고치기 전 main 에서 찍은 처음 체형 무대 그림 */
const BEFORE = "e2e/fixtures/t15";
const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
/** 다섯 벌 가운데 두 다리를 트윈 다리에 맞추는 옷은 레깅스와 레그워머이고, 레깅스 상자 위 끝이 더 높다 */
const LEG_FIT = "차콜 기모 레깅스";
/** 처음 체형보다 더 비쳐도 되는 몫 */
const ALLOWED_EXTRA = 0.01;
/** 비치는 몸을 재는 무대 그림의 화소 배율 */
const SCALE = 3;

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

async function dressedStage(page: Page, edit: BodyEdit, name: string): Promise<Exposure> {
  await saveBody(page, edit);
  await fittingCell(page, "코디").click();
  await readyFigure(page, "coordi-stage-figure");
  await wearBodyFitOutfit(page);
  return measureExposure(page, `${EVIDENCE}/E1-${name}.png`, legLengthOf(edit));
}

const STATES: readonly (readonly [string, BodyEdit])[] = [
  ["slim", { chip: "가는 체형" }],
  ["regular", { chip: "보통" }],
  ["curvy", { chip: "곡선 체형" }],
  ["athletic", { chip: "탄탄한 체형" }],
  ["relaxed", { chip: "여유 있는 체형" }],
  ["shoulder-min", { shoulder: -10 }],
  ["shoulder-max", { shoulder: 10 }],
  ["waist-max", { items: [["허리", 10]] }],
  ["hip-max", { items: [["골반", 10]] }],
  ["thigh-max", { items: [["허벅지", 10]] }],
  ["calf-max", { items: [["종아리", 10]] }],
  ["arm-max", { items: [["팔 굵기", 10]] }],
  ["leg-max", { items: [["다리 길이", 10]] }],
  ["leg-min", { items: [["다리 길이", -10]] }],
  [
    "items-max",
    {
      chip: "곡선 체형",
      items: [
        ["허리", 10],
        ["골반", 10],
        ["허벅지", 10],
        ["종아리", 10],
        ["팔 굵기", 10],
      ],
    },
  ],
  ["height-145", { height: "145" }],
  ["height-185", { height: "185" }],
  ["stretch-x-max", { stretch: "좌우 늘리기" }],
  ["stretch-x-min", { stretch: "좌우 줄이기" }],
  ["stretch-y-max", { stretch: "위아래 늘리기" }],
  ["stretch-y-min", { stretch: "위아래 줄이기" }],
];

test.describe("체형을 바꾼 트윈에 입힌 옷", () => {
  // 「세부 조절」 항목을 여럿 누르는 상태는 버튼을 쉰 번 넘게 눌러 기본 30초를 넘긴다.
  test.describe.configure({ timeout: 90_000 });
  // 402x874 휴대폰처럼 3배 화소로 찍는다. 1배로 찍으면 옷 가장자리 번짐 화소가 비율을 흔든다.
  test.use({ deviceScaleFactor: SCALE });
  let baseline: Exposure | null = null;

  test.beforeAll(async ({ browser }) => {
    // 처음 체형도 꾸민 트윈 그림(바탕이 무대색)으로 견주려고, 몸 모양을 바꾸지 않는 키 163cm 로 저장한다.
    const context = await browser.newContext({
      storageState: test.info().project.use.storageState,
      viewport: { width: 402, height: 874 },
      deviceScaleFactor: SCALE,
      baseURL: test.info().project.use.baseURL,
    });
    const page = await context.newPage();
    baseline = await dressedStage(page, { height: "163" }, "original-163");
    console.log(`처음 체형: 아우터 ${baseline.outer.toFixed(4)}, 다리 ${baseline.legs.toFixed(4)}`);
    await context.close();
  });

  for (const [name, edit] of STATES) {
    test(`${name}: 옷 밖으로 비치는 몸이 처음 체형보다 늘지 않는다`, async ({ page }) => {
      const exposure = await dressedStage(page, edit, name);
      if (!baseline) throw new Error("처음 체형을 재지 못했어요");
      console.log(`${name}: 아우터 ${exposure.outer.toFixed(4)}, 다리 ${exposure.legs.toFixed(4)}`);
      expect(exposure.outer).toBeLessThanOrEqual(baseline.outer + ALLOWED_EXTRA);
      expect(exposure.legs).toBeLessThanOrEqual(baseline.legs + ALLOWED_EXTRA);
    });
  }
});

/** 브라우저에서 그림을 읽는 데 쓰는 몫. e2e 타입에는 DOM 이 없어 쓰는 것만 적는다 */
interface Bitmap {
  width: number;
  height: number;
}
interface Dom {
  createImageBitmap(blob: Blob): Promise<Bitmap>;
  OffscreenCanvas: new (
    w: number,
    h: number,
  ) => {
    getContext(kind: "2d"): {
      drawImage(image: Bitmap, ...rect: number[]): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    } | null;
  };
}

/** 그림의 위쪽 rows 줄만 남긴다 */
function topRows(pixels: Pixels, rows: number): Pixels {
  const height = Math.max(0, Math.min(pixels.height, rows));
  return { ...pixels, height, rgba: pixels.rgba.subarray(0, pixels.width * height * 4) };
}

/**
 * 무대 그림이 고치기 전 그림과 같은지. 채널 차이 8 넘는 화소가 0.1% 이하여야 한다.
 * 두 다리를 트윈 다리에 맞추는 옷(plan_UX7 결정 6)은 일부러 바뀌었으므로, 그 옷 상자 위 끝보다 위만 견준다.
 * 그 아래는 ux7-stage-polish.spec.ts 의 다리 띠 재기가 맡는다.
 */
async function expectSameAsBefore(
  page: Page,
  name: string,
  stage: Locator = page.getByTestId("coordi-stage-box"),
) {
  const file = `${BEFORE}/${name}.png`;
  const now = await stage.screenshot({
    path: `${EVIDENCE}/E2-${name}.png`,
  });
  expect(existsSync(file), `${file} 기대 그림이 없어요`).toBe(true);
  const [stageBox, legsBox] = [
    await stage.boundingBox(),
    await stage
      .getByTestId("stage-piece")
      .and(page.getByLabel(`무대의 ${LEG_FIT}`, { exact: true }))
      .boundingBox(),
  ];
  if (!stageBox || !legsBox) throw new Error(`무대나 ${LEG_FIT} 상자가 없어요`);
  const [nowPixels, beforePixels] = [decodePng(now), decodePng(readFileSync(file))];
  const rows = Math.floor(((legsBox.y - stageBox.y) / stageBox.height) * nowPixels.height);
  const share = changedShare(topRows(nowPixels, rows), topRows(beforePixels, rows));
  console.log(`${name}: 바뀐 화소 ${(share * 100).toFixed(3)}%`);
  expect(share).toBeLessThanOrEqual(0.001);
}

test("처음 체형 코디 무대와 「옷 조정」 무대는 고치기 전과 같다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await wearBodyFitOutfit(page);
  await expect(page.getByRole("img", { name: "트윈 기본 사진" }).first()).toBeVisible();
  await expectSameAsBefore(page, "original-coordi");

  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await settleStage(page, adjustStage(page));
  await expectSameAsBefore(page, "original-adjust", adjustStage(page));
});

test("체형은 처음 값이고 헤어만 바꾼 트윈의 코디 무대는 고치기 전과 같다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  await page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"))
    .click();
  await readyFigure(page, "twin-edit-figure");
  await page
    .getByRole("tablist", { name: "꾸미기 항목" })
    .getByRole("tab", { name: "헤어", exact: true })
    .click();
  await page
    .getByRole("radiogroup", { name: "헤어" })
    .getByRole("radio", { name: "일자 앞머리" })
    .click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await fittingCell(page, "코디").click();
  const figure = await readyFigure(page, "coordi-stage-figure");
  await expect(figure).toHaveAttribute("aria-label", /헤어 일자 앞머리, 처음 체형, 어깨 폭 0,/);
  await wearBodyFitOutfit(page);
  await expectSameAsBefore(page, "hair-only-coordi");
});

test("어깨 폭을 줄인 트윈으로 「이대로 입히기」 하면 결과 그림이 무대 화면과 같다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const exposure = await dressedStage(page, { shoulder: -10 }, "result-stage");
  console.log(`결과 무대: 아우터 ${exposure.outer.toFixed(4)}, 다리 ${exposure.legs.toFixed(4)}`);
  const stageBox = page.getByTestId("coordi-stage-box");
  const stagePng = await stageBox.screenshot();
  const box = await stageBox.boundingBox();
  if (!box) throw new Error("무대 상자가 없어요");
  // 꾸민 트윈은 무대 상자 아래 끝에 사진 높이 92% 로 맞춘다(twin-figure-frame.ts).
  const landmarks = JSON.parse(
    readFileSync("apps/mobile/assets/twins/harin/landmarks.json", "utf8"),
  ) as { image: { width: number; height: number } };
  const aspect = landmarks.image.width / landmarks.image.height;
  const fit = Math.min(
    box.width / landmarks.image.width,
    (box.height * 0.92) / landmarks.image.height,
  );
  const photoWidth = landmarks.image.width * fit;
  const photoHeight = landmarks.image.height * fit;
  const stageCrop = {
    base64: stagePng.toString("base64"),
    type: "image/png",
    rect: [(box.width - photoWidth) / 2, box.height - photoHeight, photoWidth, photoHeight],
  };

  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.screenshot({ path: `${EVIDENCE}/E3-result-screen.png` });

  const jobId = page.url().split("/").pop() ?? "";
  const token = await page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { result } = (await view.json()) as { result: { url: string } };
  const photo = Buffer.from(await (await page.request.get(result.url)).body());
  const size = await page.evaluate(async (base64) => {
    const dom = globalThis as unknown as Dom;
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const image = await dom.createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
    return { width: image.width, height: image.height };
  }, photo.toString("base64"));
  // 결과는 정면 사진 캔버스(폭 900, 위 여백 뒤 사진 자리)다.
  const rectHeight = size.width / aspect;
  const resultCrop = {
    base64: photo.toString("base64"),
    type: "image/jpeg",
    rect: [0, size.height - rectHeight, size.width, rectHeight],
  };
  const diff = await page.evaluate(
    async ({ a, b }) => {
      const dom = globalThis as unknown as Dom;
      const W = 60;
      const H = 80;
      const pixels = async (crop: typeof a) => {
        const bytes = Uint8Array.from(atob(crop.base64), (char) => char.charCodeAt(0));
        const image = await dom.createImageBitmap(new Blob([bytes], { type: crop.type }));
        const context = new dom.OffscreenCanvas(W, H).getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        const [x, y, w, h] = crop.rect as [number, number, number, number];
        context.drawImage(image, x, y, w, h, 0, 0, W, H);
        return context.getImageData(0, 0, W, H).data;
      };
      const [pa, pb] = [await pixels(a), await pixels(b)];
      let sum = 0;
      let count = 0;
      for (let y = 0; y < H; y += 1) {
        for (let x = Math.round(W * 0.2); x < Math.round(W * 0.8); x += 1) {
          const index = (y * W + x) * 4;
          for (let channel = 0; channel < 3; channel += 1) {
            sum += Math.abs((pa[index + channel] ?? 0) - (pb[index + channel] ?? 0));
            count += 1;
          }
        }
      }
      return sum / count / 255;
    },
    { a: resultCrop, b: stageCrop },
  );
  console.log(`결과 그림과 무대 차이 ${diff.toFixed(4)}`);
  expect(diff).toBeLessThan(0.04);
});

test("어깨 폭을 줄인 트윈에서 「옷 조정」 크기는 체형에 맞춘 옷 자리에 곱해지고, 「내 코디」 로 다시 입혀도 같다", async ({
  page,
}) => {
  await saveBody(page, { shoulder: -10 });
  await fittingCell(page, "코디").click();
  await readyFigure(page, "coordi-stage-figure");
  await wearBodyFitOutfit(page);
  const stage = page.getByTestId("coordi-stage-box");
  const outer = page
    .getByTestId("stage-piece")
    .and(page.getByLabel(`무대의 ${OUTER}`, { exact: true }));
  // 무대 폭에 대한 비율로 견줘, 시트 높이가 바뀌어 무대 크기가 달라져도 같은 값을 본다.
  const share = async () => {
    const [piece, box] = [await outer.boundingBox(), await stage.boundingBox()];
    if (!piece || !box) throw new Error("무대나 아우터가 그려지지 않았어요");
    return piece.width / box.width;
  };
  const plain = await share();

  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "입은 옷" })
    .getByRole("radio", { name: OUTER })
    .click();
  const size = page.getByRole("slider", { name: "크기" });
  await size.focus();
  for (let i = 0; i < 15; i += 1) await page.keyboard.press("ArrowRight");
  await expect(size).toHaveAttribute("aria-valuenow", "115");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await settleStage(page);
  const adjusted = await share();
  expect(adjusted / plain).toBeCloseTo(1.15, 2);
  await stage.screenshot({ path: `${EVIDENCE}/adjust-custom-shoulder-min.png` });

  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요");
  await sheet.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await sheet
    .getByRole("button", { name: /코디 입히기$/ })
    .first()
    .click();
  await expect(outer).toBeVisible();
  await settleStage(page);
  expect(await share()).toBeCloseTo(adjusted, 3);
});
