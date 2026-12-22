import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// 개발 서버(가짜 공급사)의 「이대로 입히기」 결과는 무대에서 입힌 모습 그대로다.
// 웹 개발 빌드가 접수 때 무대 그림을 함께 올리고, 가짜 공급사는 그 그림을 결과로 돌려준다.
// 노엘에 검은 재킷을 입혀 만든 결과 사진을 무대 화면과 픽셀로 견주고, 옷을 입지 않은 노엘 사진과 하린 사진과도 견준다.
// 만드는 중 그림과 결과 그림이 같은 트윈이어야 한다(만드는 중 노엘 → 결과 하린으로 바뀌던 문제).
test.use({ viewport: { width: 390, height: 844 } });

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const EVIDENCE = "docs/plans/evidence/UX5/G";
const JACKET = "블랙 시어링 무스탕 자켓";
const NOEL = JSON.parse(readFileSync("apps/mobile/assets/twins/noel/landmarks.json", "utf8")) as {
  image: { width: number; height: number };
};
const NOEL_BASE = readFileSync("apps/mobile/assets/twins/noel/base.jpg");
const HARIN_BASE = readFileSync("apps/mobile/assets/twins/harin/base.jpg");

const twinFace = (page: Page) => page.getByRole("button", { name: /, 트윈 메뉴 열기$/ });
const makeSheet = (page: Page) => page.getByRole("dialog", { name: "완성 룩 만들기" });

interface Crop {
  base64: string;
  type: string;
  /** 사진 자리(0~1 이 아닌 그림 픽셀) */
  rect: [number, number, number, number];
}

/**
 * 두 그림의 사진 자리를 같은 크기로 줄여 가운데 세로 띠(가로 20~80%)의 채널 평균 절대 차이(0~1)를 잰다.
 * 무대 상자 귀퉁이에 겹친 단추(트윈 얼굴, 「내 코디」)는 띠 밖이다.
 */
function meanDiff(page: Page, a: Crop, b: Crop): Promise<number> {
  return page.evaluate(
    async ({ a, b }) => {
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        drawImage(image: Bitmap, ...rect: number[]): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (w: number, h: number) => { getContext(kind: "2d"): Context2d | null };
      };
      const W = 60;
      const H = 80;
      const pixels = async (crop: typeof a) => {
        const bytes = Uint8Array.from(atob(crop.base64), (char) => char.charCodeAt(0));
        const image = await dom.createImageBitmap(new Blob([bytes], { type: crop.type }));
        const context = new dom.OffscreenCanvas(W, H).getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.drawImage(image, ...crop.rect, 0, 0, W, H);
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
    { a, b },
  );
}

/** JPEG 크기(SOF 표지에서 읽는다) */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes[offset + 1] ?? 0;
    const length = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error("JPEG 크기를 읽지 못했어요");
}

test("노엘에 재킷을 입혀 「이대로 입히기」 하면 만드는 중 그림과 결과 사진이 무대에서 입힌 노엘 그대로다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();

  // 노엘로 바꾸고 옷을 비운 뒤 재킷 한 벌만 입힌다.
  await twinFace(page).click();
  await page
    .getByRole("dialog", { name: "내 트윈" })
    .getByRole("button", { name: "노엘로 바꾸기" })
    .click();
  await expect(twinFace(page)).toHaveAccessibleName("노엘, 트윈 메뉴 열기");
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: JACKET, exact: true })
    .click();
  await expect(page.getByRole("button", { name: `무대의 ${JACKET}` })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");

  const stageBox = page.getByTestId("coordi-stage-box");
  const stagePng = await stageBox.screenshot({ path: `${EVIDENCE}/v8-e2e-1-stage.png` });
  const box = await stageBox.boundingBox();
  if (!box) throw new Error("무대 상자가 없어요");
  const aspect = NOEL.image.width / NOEL.image.height;
  const photoWidth = Math.min(box.width, box.height * aspect);
  const photoHeight = photoWidth / aspect;
  const stageCrop: Crop = {
    base64: stagePng.toString("base64"),
    type: "image/png",
    rect: [(box.width - photoWidth) / 2, (box.height - photoHeight) / 2, photoWidth, photoHeight],
  };

  // 가입, 동의, 무료로 만들기.
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  // 만드는 중 화면을 볼 수 있게 가짜 공급사가 3초 뒤에 답하게 한다.
  const devToken = await page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  const mode = await page.request.post(`${API_URL}/v1/dev/provider`, {
    headers: { Authorization: `Bearer ${devToken}` },
    data: { mode: "succeed", delayMs: 3000 },
  });
  expect(mode.ok()).toBe(true);
  await makeSheet(page).getByRole("button", { name: "무료로 만들기" }).click();

  // 만드는 중 그림은 접수 때 올린 무대 그림이다(결과와 같은 그림이라 다른 트윈으로 바뀌지 않는다).
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible();
  await expect(page.getByRole("img", { name: "접수한 무대 그림" }).first()).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/v8-e2e-2-making.png` });
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await page.screenshot({ path: `${EVIDENCE}/v8-e2e-3-result.png` });

  const jobId = page.url().split("/").pop() ?? "";
  const token = await page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  const view = await page.request.get(`${API_URL}/v1/generation-jobs/${jobId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { result } = (await view.json()) as { result: { url: string } };
  const photo = Buffer.from(await (await page.request.get(result.url)).body());
  const size = jpegSize(photo);
  // 처음 값 트윈의 무대 그림은 서버가 공급사에 보내는 기본 사진과 같은 틀이다.
  expect(size).toEqual(jpegSize(NOEL_BASE));
  const rectHeight = size.width / aspect;
  const resultCrop: Crop = {
    base64: photo.toString("base64"),
    type: "image/jpeg",
    rect: [0, size.height - rectHeight, size.width, rectHeight],
  };
  const baseCrop = (bytes: Buffer): Crop => {
    const s = jpegSize(bytes);
    return {
      base64: bytes.toString("base64"),
      type: "image/jpeg",
      rect: [0, 0, s.width, s.height],
    };
  };

  const toStage = await meanDiff(page, resultCrop, stageCrop);
  const toBareNoel = await meanDiff(page, resultCrop, baseCrop(NOEL_BASE));
  const toHarin = await meanDiff(page, resultCrop, baseCrop(HARIN_BASE));
  console.log(
    `무대와 차이 ${toStage.toFixed(4)}, 옷 없는 노엘과 ${toBareNoel.toFixed(4)}, 하린과 ${toHarin.toFixed(4)}`,
  );
  // 무대 그대로면 차이가 아주 작다(JPEG 와 줄임 오차). 옷 없는 노엘, 하린과는 그보다 뚜렷이 다르다.
  expect(toStage).toBeLessThan(0.04);
  expect(toBareNoel).toBeGreaterThan(toStage * 2);
  expect(toHarin).toBeGreaterThan(toStage * 2);
});
