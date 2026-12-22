import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { SAMPLE_GARMENTS } from "../packages/outfit/src/index";
import {
  fitLegs,
  legBands,
  legShiftAt,
  legWidenAt,
  placeOnBody,
} from "../packages/wardrobe/src/index";
import {
  measureMaskedExposure,
  settleStage,
  stageResultDiff,
  wearBodyFitOutfit,
} from "./body-fit-stage";
import { decodePng } from "./png-pixels";

// 레깅스와 타이츠를 트윈 다리 폭까지 늘려 그린다. 기대값은 plan_UX13 DoD 에서 가져온다.
// 「고치기 전」 값은 고치기 전 main 에서 이 파일의 같은 재기로 잰 값이다(plan_UX13 「착수 실측」).
const EVIDENCE = "docs/plans/evidence/UX13";

test.use({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3 });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

const OUTLINES = JSON.parse(readFileSync("apps/mobile/assets/twins/leg-outline.json", "utf8")) as {
  step: number;
  unit: number;
  items: Record<string, { top: number; rows: number[][] }>;
};

/** 두 다리만 들어가는 띠: 반바지 밑단 아래부터 발목 위와 옷 끝 가운데 더 높은 줄까지, 두 다리의 바깥 끝 사이. 옆으로 내린 손은 들지 않는다 */
function legBand(twin: string, garmentBottom: number) {
  const outline = OUTLINES.items[twin];
  if (!outline) throw new Error(`${twin} 의 다리 윤곽이 없어요`);
  const { pose } = JSON.parse(
    readFileSync(`apps/mobile/assets/twins/${twin}/landmarks.json`, "utf8"),
  ) as { pose: number[][] };
  const ankle = ((pose[27]?.[1] ?? 0) + (pose[28]?.[1] ?? 0)) / 2;
  return {
    top: outline.top + 0.02,
    bottom: Math.min(ankle - 0.03, garmentBottom - 0.01),
    left: Math.min(...outline.rows.map((row) => row[0] ?? 1)) / OUTLINES.unit,
    right: Math.max(...outline.rows.map((row) => row[3] ?? 0)) / OUTLINES.unit,
  };
}

const stagePiece = (page: Page, name: string) =>
  page
    .getByTestId("coordi-stage-box")
    .getByTestId("stage-piece")
    .and(page.getByLabel(`무대의 ${name}`, { exact: true }));

/** 옷 상자 아래 끝(트윈 사진 높이 비율) */
async function bottomOnPhoto(page: Page, name: string): Promise<number> {
  const photo = await page
    .getByTestId("coordi-stage-box")
    .getByRole("img", { name: "트윈 기본 사진" })
    .locator("img")
    .boundingBox();
  const box = await stagePiece(page, name).boundingBox();
  if (!photo || !box) throw new Error("옷이나 트윈 사진이 그려지지 않았어요");
  return (box.y + box.height - photo.y) / photo.height;
}

async function openStage(page: Page, twin: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page).toHaveURL("/fitting/coordi");
  const menu = page.getByRole("button", { name: /, 트윈 메뉴 열기$/ });
  if (!((await menu.getAttribute("aria-label")) ?? "").startsWith(twin)) {
    await menu.click();
    const sheet = page.getByRole("dialog", { name: "내 트윈" });
    await sheet
      .getByRole("button", { name: `${twin}으로 바꾸기` })
      .or(sheet.getByRole("button", { name: `${twin}로 바꾸기` }))
      .click();
    await expect(sheet).toHaveCount(0);
  }
}

/** 옷을 비운 무대. 빈 무대에는 「옷 비우기」 가 없어 wearBodyFitOutfit 앞에서는 쓰지 않는다 */
async function openCoordi(page: Page, twin: string) {
  await openStage(page, twin);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
}

async function wear(page: Page, category: string, name: string) {
  await page
    .getByRole("group", { name: "옷 종류" })
    .getByRole("button", { name: new RegExp(`^${category}(, 입은 옷 있음)?$`) })
    .click();
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  const card = page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name, exact: true });
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await card.click();
  await expect(stagePiece(page, name)).toBeVisible();
}

/** 다리 띠의 몸 화소 가운데 옷 밖으로 비쳐도 되는 비율. 고치기 전은 하린 0.037~0.132, 루루 0.133~0.262, 모아 0.189~0.281 이다 */
const ALLOWED = 0.02;

const LEGWEAR = [
  ["액세서리", "차콜 기모 레깅스", "w38"],
  ["액세서리", "화이트 플라워 레이스 스타킹", "w15"],
  ["하의", "블랙 기모 레깅스", "w43"],
] as const;

const TWINS = [
  ["하린", "harin"],
  ["루루", "lulu"],
  ["모아", "moa"],
] as const;

for (const [name, twin] of TWINS) {
  test(`M4: ${name} 처음 체형 무대에서 레깅스와 스타킹 옆으로 다리 살이 비치지 않는다`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    for (const [category, garment, file] of LEGWEAR) {
      await openCoordi(page, name);
      await wear(page, category, garment);
      await settleStage(page);
      const share = await measureMaskedExposure(
        page,
        twin,
        legBand(twin, await bottomOnPhoto(page, garment)),
        `${EVIDENCE}/M4-${twin}-${file}.png`,
      );
      console.log(`M4 ${twin} ${file} ${share.toFixed(4)}`);
      expect(share, `${name} ${garment}`).toBeLessThanOrEqual(ALLOWED);
    }
  });
}

test("M5: 처음 체형 하린의 결과 그림이 레깅스를 무대와 같은 폭으로 그린다", async ({ page }) => {
  test.setTimeout(120_000);
  await openStage(page, "하린");
  await wearBodyFitOutfit(page);
  await page.getByTestId("coordi-stage-box").screenshot({ path: `${EVIDENCE}/M5-stage.png` });
  // 치마 아래 끝부터 레그워머 위까지 다리 띠다.
  const diff = await stageResultDiff(page, `${EVIDENCE}/M5-result.png`, {
    left: 0.38,
    right: 0.62,
    top: 0.58,
    bottom: 0.74,
  });
  console.log(
    `M5 결과 그림과 무대 차이: 전체 ${diff.whole.toFixed(4)}, 다리 띠 ${diff.region?.toFixed(4)}`,
  );
  expect(diff.whole).toBeLessThan(0.04);
  expect(diff.region).not.toBeNull();
  expect(diff.region ?? 1).toBeLessThan(0.04);
});

test("M5: 「내 코디」 시트의 작은 무대는 늘린 레깅스를 그림으로 보여 캔버스를 만들지 않는다", async ({
  page,
}) => {
  await openCoordi(page, "모아");
  await wear(page, "하의", "블랙 기모 레깅스");
  await settleStage(page);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요");
  if (!(await sheet.isVisible())) {
    await page.getByRole("button", { name: "내 코디", exact: true }).click();
  }
  const pieces = sheet.getByLabel("무대의 블랙 기모 레깅스", { exact: true });
  await expect(pieces.first()).toBeVisible();
  await expect(pieces.first().locator('img[src^="data:image/png"]')).toHaveCount(1);
  await expect(sheet.locator("canvas")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/M5-my-outfits.png` });
});

test("M5: 「트윈에 맞춰 보세요」 에서도 레깅스가 다리를 덮고, 「작게」 를 누르면 다리 폭도 같이 준다", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const name = "내 레깅스";
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles("apps/mobile/assets/sample-garments/w43.webp");
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("textbox", { name: "이름" }).fill(name);
  await page.getByRole("button", { name: "하의", exact: true }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();
  const garment = page.getByRole("img", { name: "맞춰 보는 옷" }).first();
  await expect(garment.locator("canvas")).toBeVisible();
  await expect(garment.getByTestId("stage-piece-loading")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/M5-fit.png` });
  // 무릎 높이 줄에서, 옷이 그려진 자리가 트윈 두 다리의 바깥 끝을 모두 덮는다.
  const outline = OUTLINES.items.harin;
  const knee = outline?.rows[Math.round((0.66 - outline.top) / OUTLINES.step)];
  const photo = await page.locator('img[src*="base"]:visible').last().boundingBox();
  if (!knee || !photo) throw new Error("트윈 사진이나 다리 윤곽이 없어요");
  const shot = decodePng(await page.screenshot());
  const row = Math.round((photo.y + 0.66 * photo.height) * 3);
  const dark = Array.from({ length: shot.width }, (_, x) => x).filter((x) =>
    [0, 1, 2].every((c) => (shot.rgba[(row * shot.width + x) * 4 + c] ?? 255) < 70),
  );
  const ratio = (x: number) => (x / 3 - photo.x) / photo.width;
  expect(ratio(dark[0] ?? Infinity)).toBeLessThanOrEqual((knee[0] ?? 0) / OUTLINES.unit + 0.004);
  expect(ratio(dark.at(-1) ?? 0)).toBeGreaterThanOrEqual((knee[3] ?? 1) / OUTLINES.unit - 0.004);
  const before = await garment.boundingBox();
  for (let i = 0; i < 4; i += 1) {
    await page.getByRole("button", { name: "작게", exact: true }).click();
  }
  const percent = page.getByText(/^\d+%$/);
  const scale = Number.parseInt((await percent.textContent()) ?? "", 10) / 100;
  expect(scale).toBeLessThan(0.95);
  const after = await garment.boundingBox();
  await page.screenshot({ path: `${EVIDENCE}/M5-fit-small.png` });
  if (!before || !after) throw new Error("맞춰 보는 옷이 없어요");
  expect(Math.abs(after.width / before.width - scale)).toBeLessThan(0.03);
  expect(Math.abs(after.height / before.height - scale)).toBeLessThan(0.02);
});

/** 브라우저에서 옷 그림 알파를 긴 변 side 칸으로 읽는다. e2e 타입에는 DOM 이 없어 쓰는 것만 적는다 */
interface Dom {
  createImageBitmap(blob: Blob): Promise<{ width: number; height: number }>;
  OffscreenCanvas: new (
    width: number,
    height: number,
  ) => {
    getContext(kind: "2d"): {
      drawImage(image: object, x: number, y: number, width: number, height: number): void;
      getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
    };
  };
}

async function readAlpha(page: Page, file: string, side: number) {
  const base64 = readFileSync(`apps/mobile/assets/sample-garments/${file}.webp`).toString("base64");
  const read = await page.evaluate(
    async ({ data, longSide }) => {
      const dom = globalThis as unknown as Dom;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const image = await dom.createImageBitmap(new Blob([bytes], { type: "image/webp" }));
      const scale = longSide / Math.max(image.width, image.height);
      const width = Math.round(image.width * scale);
      const height = Math.round(image.height * scale);
      const context = new dom.OffscreenCanvas(width, height).getContext("2d");
      context.drawImage(image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      const alpha = Array.from({ length: width * height }, (_, i) => pixels[i * 4 + 3] ?? 0);
      return { width, height, alpha, aspect: image.width / image.height };
    },
    { data: base64, longSide: side },
  );
  return { ...read, alpha: Uint8Array.from(read.alpha) };
}

test("M2, M3: 견본 다리 옷 여섯 벌은 트윈 여섯과 헤어 칸 모두에서 다리 끝까지 덮고, 와이드 팬츠는 폭을 늘리지 않는다", async ({
  page,
}) => {
  await page.goto("about:blank");
  /** 옷 밖으로 남아도 되는 다리 폭(사진 폭 비율). 폭 390 화면에서 1.6px 다 */
  const allowed = 0.004;
  const misses: string[] = [];
  let checked = 0;
  for (const file of ["w09", "w15", "w23", "w38", "w43", "w49", "w03", "w32"] as const) {
    const grid = await readAlpha(page, file, 256);
    const fine = await readAlpha(page, file, 800);
    const spot = SAMPLE_GARMENTS[file].stage;
    for (const [key, item] of Object.entries(OUTLINES.items)) {
      const { image, pose } = JSON.parse(
        readFileSync(`apps/mobile/assets/twins/${key}/landmarks.json`, "utf8"),
      ) as { image: { width: number; height: number }; pose: number[][] };
      const outline = {
        top: item.top,
        step: OUTLINES.step,
        rows: item.rows.map(
          (row) => row.map((x) => x / OUTLINES.unit) as [number, number, number, number],
        ),
      };
      const box = placeOnBody(spot, pose, grid.aspect / (image.width / image.height), "top");
      const fit = fitLegs(box, grid, pose, outline);
      if (file === "w03" || file === "w32") {
        // 다리 간격이 넓은 헤어 칸에서는 가운데만 맞추기도 한다. 폭은 어느 칸에서도 늘리지 않는다.
        const grown = Math.max(0, ...(fit?.widen ?? []).flatMap((row) => row.grow));
        expect(grown * box.width, `${file} ${key}`).toBeLessThanOrEqual(0.001);
        continue;
      }
      if (!fit) throw new Error(`${file} 를 ${key} 다리에 맞추지 못했어요`);
      const bands = legBands(fit);
      const ankle = ((pose[27]?.[1] ?? 0) + (pose[28]?.[1] ?? 0)) / 2;
      const cut = Math.round(fit.split * fine.width);
      let worst = 0;
      for (const [i, legs] of outline.rows.entries()) {
        const y = outline.top + i * outline.step;
        const v = (y - box.y) / box.height;
        if (v < fit.crotch + 0.03 || v > 0.98 || y > ankle - 0.03) continue;
        const line = Math.round(v * (fine.height - 1)) * fine.width;
        for (const [side, from, to, inner, outer] of [
          ["left", 0, cut, legs[1], legs[0]],
          ["right", cut, fine.width, legs[2], legs[3]],
        ] as const) {
          const cells = Array.from({ length: to - from }, (_, x) => from + x).filter(
            (x) => (fine.alpha[line + x] ?? 0) > 127,
          );
          const at = (cell: number) => {
            const u = cell / fine.width;
            const moved = legShiftAt(bands, side, v) + legWidenAt(fit.widen ?? [], side, u, v);
            return box.x + (u + moved) * box.width;
          };
          const first = at(cells[0] ?? 0);
          const last = at((cells.at(-1) ?? 0) + 1);
          worst = Math.max(worst, first - Math.min(inner, outer), Math.max(inner, outer) - last);
          checked += 1;
        }
      }
      if (worst > allowed) misses.push(`${file} ${key} ${(worst * 100).toFixed(2)}%`);
    }
  }
  expect(checked).toBeGreaterThan(5000);
  expect(misses).toEqual([]);
});
