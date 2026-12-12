import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { decodePng, lumaAround } from "./png-pixels";

// 기대값은 plan_UX5 V5(긴 머리의 몸 옆과 뒤 머리카락이 흐리거나 번지지 않고 사진처럼 또렷하다)와
// 루루 「일자 앞머리」 칸의 기본 사진(base.jpg)에서 가져온다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX5/H";

// 칸 사진(base.jpg)의 크기(화소)와 그물 텍스처 사각(landmarks.json 의 image).
// 그림 상자는 텍스처 사각을 비율 그대로 아래 가운데에 놓고(twinFrame), 사진은 그 사각에 꽉 채워 펼친다.
const PHOTO = { width: 900, height: 1205 };
const HEIGHT_SHARE = 0.92;
const LULU_HIME_IMAGE = (
  JSON.parse(
    readFileSync("apps/mobile/assets/twins/lulu/hair/hime-bang/landmarks.json", "utf8"),
  ) as { image: { width: number; height: number } }
).image;
const STAGE_PINK_LUMA = 0.299 * 0xcd + 0.587 * 0xb7 + 0.114 * 0xb9;

// 루루 「일자 앞머리」 사진에서 팔과 몸 사이로 보이는 뒷머리 자리(사진 화소). 사진 밝기는 모두 50 아래인 검은 머리다.
const LULU_HIME_HAIR = [
  { x: 362, y: 540 },
  { x: 524, y: 540 },
  { x: 542, y: 600 },
  { x: 548, y: 660 },
];
// 머리카락이 80% 넘게 불투명하면 밝기가 0.8 x 50 + 0.2 x 분홍(190) = 78 아래다. 마스크가 머리를 덜 담아 분홍과
// 섞이면 이 값을 넘는다.
const HAIR_LUMA_MAX = 80;
// 사진 왼쪽 위 바탕 자리. 자리 계산이 맞으면 무대 분홍으로 읽힌다.
const PHOTO_BACKGROUND = { x: 100, y: 100 };

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function openEdit(page: Page, twin: string): Promise<Locator> {
  await page.goto(`/twin/edit?twin=${twin}`);
  const figure = await readyFigure(page, "twin-edit-figure");
  await editTab(page, "헤어").click();
  return figure;
}

async function pickHair(page: Page, figure: Locator, name: string) {
  const hair = page.getByRole("radiogroup", { name: "헤어" });
  await hair.getByRole("radio", { name, exact: true }).click();
  await expect(hair.getByRole("radio", { name, exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(figure).toHaveAttribute("aria-label", new RegExp(`헤어 ${name}`));
  // 칸 그림을 새로 읽어 그릴 때까지 기다린다.
  await page.waitForTimeout(1_500);
}

/** 막대를 처음 값으로 둔 그림에서 사진 화소 자리의 화면 밝기를 잰다 */
async function photoLuma(
  figure: Locator,
  image: { width: number; height: number },
  points: { x: number; y: number }[],
): Promise<number[]> {
  const box = await figure.boundingBox();
  if (!box) throw new Error("트윈 그림이 화면에 그려지지 않았어요");
  const pixels = decodePng(await figure.screenshot());
  const ratio = pixels.width / box.width;
  const scale = Math.min(box.width / image.width, (box.height * HEIGHT_SHARE) / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  const left = (box.width - width) / 2;
  const top = box.height - height;
  return points.map((point) =>
    lumaAround(
      pixels,
      (left + (point.x / PHOTO.width) * width) * ratio,
      (top + (point.y / PHOTO.height) * height) * ratio,
    ),
  );
}

async function pressSlider(
  page: Page,
  name: string,
  key: "ArrowRight" | "ArrowLeft" | "Home" | "End" | "PageUp",
  times: number,
) {
  await page.getByRole("slider", { name }).focus();
  for (let i = 0; i < times; i += 1) await page.keyboard.press(key);
}

test("V5: 루루 「일자 앞머리」 의 팔 뒤 머리카락이 사진처럼 어둡게 남고, 긴 머리 칸과 막대 끝에서도 가장자리가 깨지지 않는다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });

  const figure = await openEdit(page, "lulu");
  await page.screenshot({ path: `${EVIDENCE}/lulu-side-braid.png` });

  await pickHair(page, figure, "일자 앞머리");
  await page.screenshot({ path: `${EVIDENCE}/lulu-hime-bang.png` });
  const lumas = await photoLuma(figure, LULU_HIME_IMAGE, LULU_HIME_HAIR);
  const [background] = await photoLuma(figure, LULU_HIME_IMAGE, [PHOTO_BACKGROUND]);
  expect(Math.abs((background ?? 0) - STAGE_PINK_LUMA)).toBeLessThan(5);
  for (const luma of lumas) expect(luma).toBeLessThan(HAIR_LUMA_MAX);

  // 얼굴형, 눈 막대를 양 끝까지 밀어도 머리 가장자리가 같은 그물로 따라간다.
  await editTab(page, "얼굴형").click();
  await pressSlider(page, "얼굴 폭", "End", 1);
  await editTab(page, "눈").click();
  await pressSlider(page, "눈 크기", "End", 1);
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100, 눈 크기 100, 헤어 일자 앞머리/);
  await page.screenshot({ path: `${EVIDENCE}/lulu-hime-bang-face100-eye100.png` });
  await pressSlider(page, "눈 크기", "Home", 1);
  await editTab(page, "얼굴형").click();
  await pressSlider(page, "얼굴 폭", "Home", 1);
  await expect(figure).toHaveAttribute(
    "aria-label",
    /^얼굴 폭 -100, 눈 크기 -100, 헤어 일자 앞머리/,
  );
  await page.screenshot({ path: `${EVIDENCE}/lulu-hime-bang-face-100-eye-100.png` });
  // Page Up 한 번이 10 칸이라 열 번이면 처음 값이다.
  await pressSlider(page, "얼굴 폭", "PageUp", 10);
  await editTab(page, "눈").click();
  await pressSlider(page, "눈 크기", "PageUp", 10);

  await editTab(page, "헤어").click();
  for (const [name, file] of [
    ["물결 웨이브", "lulu-wave-bang"],
    ["와인 반묶음", "lulu-wine-halfup"],
    ["긴 생머리", "lulu-long-seethrough"],
  ] as const) {
    await pickHair(page, figure, name);
    await page.screenshot({ path: `${EVIDENCE}/${file}.png` });
  }

  // 일자 앞머리로 저장하고 「체형」 화면에서 어깨 폭, 좌우, 위아래를 양 끝까지 민다.
  await pickHair(page, figure, "일자 앞머리");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await page.goto("/twin/body?twin=lulu");
  const body = await readyFigure(page, "twin-body-figure");
  await expect(body).toHaveAttribute("aria-label", /헤어 일자 앞머리/);
  for (const [grow, file] of [
    ["늘리기", "lulu-hime-bang-body-max"],
    ["줄이기", "lulu-hime-bang-body-min"],
  ] as const) {
    for (const part of ["어깨 폭", "좌우", "위아래"]) {
      const button = page.getByRole("button", { name: `${part} ${grow}` });
      for (let i = 0; i < 40 && !(await button.isDisabled()); i += 1) await button.click();
      await expect(button).toBeDisabled();
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${EVIDENCE}/${file}.png` });
  }

  // 다른 트윈의 긴 머리: 노엘 기본 「와인 반묶음」, 모아 「물결 웨이브」, 하린 「긴 생머리」.
  await openEdit(page, "noel");
  await page.screenshot({ path: `${EVIDENCE}/noel-wine-halfup.png` });
  const moa = await openEdit(page, "moa");
  await pickHair(page, moa, "물결 웨이브");
  await page.screenshot({ path: `${EVIDENCE}/moa-wave-bang.png` });
  const harin = await openEdit(page, "harin");
  await pickHair(page, harin, "긴 생머리");
  await page.screenshot({ path: `${EVIDENCE}/harin-long-seethrough.png` });

  expect(errors).toEqual([]);
});
