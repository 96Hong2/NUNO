import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX3 S(Y33, Y34, Y35)와 기획자 지시(트윈 꾸미기 헤어 샘플, 메이크업 샘플)에서 가져온다.
// 헤어 칸 그림은 여섯 트윈 모두 일곱 칸씩 있다(기본 머리 칸은 기본 그림). 온보딩 준비 단계는 트윈 고르기를 건너뛰어
// 하린이 대표다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX3/S";
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";
const STYLED = /^얼굴 폭 0, 눈 크기 0, 헤어 일자 앞머리, 메이크업 핑크 블러셔, 처음 체형,/;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

const twinEditButton = (page: Page) =>
  page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"));

const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

/**
 * 그림이 보이는 자리. 「트윈 꾸미기」 무대는 그림 층을 확대하므로 확대한 그림 상자 대신 무대 상자를 잰다.
 * 확대하지 않은 무대와 다른 화면에서는 그림 상자와 같다.
 */
async function shownRect(figure: Locator) {
  const zoomLayer = figure.locator("xpath=ancestor::*[@data-testid='twin-edit-zoom']");
  const target = (await zoomLayer.count()) > 0 ? zoomLayer.locator("xpath=../..") : figure;
  const rect = await target.boundingBox();
  if (!rect) throw new Error("트윈 그림이 화면에 그려지지 않았어요");
  return rect;
}

/** 머리와 얼굴 자리만 찍는다. 위 「처음 모습」 배지와 아래 「처음과 비교」 버튼을 뺀다. */
async function headShot(page: Page, figure: Locator): Promise<Buffer> {
  const rect = await shownRect(figure);
  return page.screenshot({
    clip: {
      x: rect.x + rect.width * 0.25,
      y: rect.y + 48,
      width: rect.width * 0.5,
      height: rect.height * 0.32,
    },
  });
}

/** 피팅룸 「트윈」 칸에서 유나를 대표로 정하고 「트윈 꾸미기」 를 연다. */
async function openYunaEdit(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  const list = page.getByRole("radiogroup", { name: "트윈 목록" });
  await list.getByRole("radio", { name: "유나" }).click();
  await expect(page.getByText("유나 162cm", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "대표로 설정" }).click();
  await expect(list.getByRole("radio", { name: "유나, 대표" })).toBeVisible();
  await twinEditButton(page).click();
  await expect(page).toHaveURL("/twin/edit?twin=yuna");
  // 트윈 칸에서 띄운 「대표 트윈으로 설정했어요」 알림이 넘어와도 아래 막대와 탭을 가리지 않는다.
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("대표 트윈으로 설정했어요");
  const alertBox = await alert.boundingBox();
  const sliderBox = await page.getByRole("slider", { name: "얼굴 폭" }).boundingBox();
  expect(alertBox && sliderBox && alertBox.y + alertBox.height <= sliderBox.y).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/Y33-toast-above-panel.png` });
  return readyFigure(page, "twin-edit-figure");
}

test("Y33, Y34: 헤어와 메이크업을 고르면 무대 트윈이 바뀌고, 비교 중에는 처음 모습이며, 저장 뒤 홈, 코디 무대, 트윈 칸이 같은 모습이다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const figure = await openYunaEdit(page);
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  const before = await headShot(page, figure);

  // 헤어: 여덟 썸네일 모두 고를 수 있고, 처음에는 유나 기본 머리 「긴 생머리」 가 골라져 있다.
  await editTab(page, "헤어").click();
  const hair = page.getByRole("radiogroup", { name: "헤어" });
  await expect(hair.getByRole("radio")).toHaveCount(8);
  await expect(hair.getByRole("radio", { name: "긴 생머리" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(hair.getByRole("radio", { name: /준비 중/ })).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/Y33-hair-list-yuna.png` });

  await hair.getByRole("radio", { name: "일자 앞머리" }).click();
  await expect(hair.getByRole("radio", { name: "일자 앞머리" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(figure).toHaveAttribute("aria-label", /헤어 일자 앞머리/);
  await expect.poll(async () => (await headShot(page, figure)).equals(before)).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/Y33-hair-hime-bang.png` });
  const hairOnly = await headShot(page, figure);

  // 메이크업: 맨 앞 「없음」 이 골라져 있고, 샘플을 고르면 얼굴에 덧그린다.
  await editTab(page, "메이크업").click();
  const makeup = page.getByRole("radiogroup", { name: "메이크업" });
  await expect(makeup.getByRole("radio")).toHaveText([
    "없음",
    "청순 내추럴",
    "핑크 블러셔",
    "글로시 로즈",
    "와인 무드",
    "퍼플 포인트",
  ]);
  await expect(makeup.getByRole("radio", { name: "없음" })).toHaveAttribute("aria-checked", "true");
  await makeup.getByRole("radio", { name: "핑크 블러셔" }).click();
  await expect(figure).toHaveAttribute("aria-label", STYLED);
  await expect.poll(async () => (await headShot(page, figure)).equals(hairOnly)).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/Y34-makeup-pink-blush.png` });

  // 「처음과 비교」 를 누르는 동안은 처음 머리와 메이크업 없음이다.
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect.poll(async () => (await headShot(page, figure)).equals(before)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/Y33-compare-pressed.png` });
  await page.mouse.up();
  await expect(figure).toHaveAttribute("aria-label", STYLED);
  // 두 번째로 짧게 눌러도 받아 둔 그림으로 바로 처음 모습을 그린다.
  await compare.hover();
  await page.mouse.down();
  await expect
    .poll(async () => (await headShot(page, figure)).equals(before), { timeout: 1_000 })
    .toBe(true);
  await page.mouse.up();
  await expect.poll(async () => (await headShot(page, figure)).equals(before)).toBe(false);

  // 막대(얼굴형, 눈)를 밀어도 메이크업은 같은 그물로 얼굴을 따라간다.
  await editTab(page, "얼굴형").click();
  const faceWidth = page.getByRole("slider", { name: "얼굴 폭" });
  await faceWidth.focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowRight");
  await editTab(page, "눈").click();
  const eye = page.getByRole("slider", { name: "눈 크기" });
  await eye.focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowRight");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 5, 눈 크기 5, 헤어 일자 앞머리/);
  await page.screenshot({ path: `${EVIDENCE}/Y34-makeup-face5-eye5.png` });
  // 막대는 처음 값으로 돌려 두고 헤어와 메이크업만 저장한다.
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowLeft");
  await editTab(page, "얼굴형").click();
  await faceWidth.focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("ArrowLeft");
  await expect(figure).toHaveAttribute("aria-label", STYLED);

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");

  // 트윈 칸이 저장한 모습으로 그리고, 새로고침해도 남는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute("aria-label", STYLED);
  await page.reload();
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute("aria-label", STYLED);
  await page.screenshot({ path: `${EVIDENCE}/Y33-twin-cell-saved.png` });
  // 트윈 칸 위 얼굴 목록의 유나 얼굴도 저장한 헤어 칸 사진이다.
  const yunaFace = page
    .getByRole("radiogroup", { name: "트윈 목록" })
    .getByRole("radio", { name: "유나, 대표" })
    .locator("img");
  await expect(yunaFace).toHaveAttribute("src", /hime-bang/);

  // 다시 열어도 고른 썸네일에 테두리가 남는다.
  await twinEditButton(page).click();
  await readyFigure(page, "twin-edit-figure");
  await editTab(page, "헤어").click();
  await expect(
    page.getByRole("radiogroup", { name: "헤어" }).getByRole("radio", { name: "일자 앞머리" }),
  ).toHaveAttribute("aria-checked", "true");
  await editTab(page, "메이크업").click();
  await expect(
    page.getByRole("radiogroup", { name: "메이크업" }).getByRole("radio", { name: "핑크 블러셔" }),
  ).toHaveAttribute("aria-checked", "true");
  await page.screenshot({ path: `${EVIDENCE}/Y33-reopen-kept.png` });
  await page.getByRole("button", { name: "뒤로" }).click();

  // 코디 무대는 꾸민 트윈 그림으로 그 머리와 메이크업을 그린다.
  await fittingCell(page, "코디").click();
  await expect(await readyFigure(page, "coordi-stage-figure")).toHaveAttribute(
    "aria-label",
    STYLED,
  );
  await page.screenshot({ path: `${EVIDENCE}/Y33-coordi-stage.png` });

  // 홈 무대 코디 사진은 일자 앞머리 칸의 사진이고 메이크업 덧그림이 얹힌다.
  await page.getByRole("tab", { name: "홈" }).click();
  const home = page.getByRole("img", { name: "유나 기본 코디" }).first();
  await expect(home).toBeVisible();
  const images = home.locator("img");
  await expect(images).toHaveCount(2);
  const sources = await Promise.all(
    [0, 1].map(async (index) =>
      decodeURIComponent((await images.nth(index).getAttribute("src")) ?? ""),
    ),
  );
  expect(sources).toHaveLength(2);
  expect(sources[0]).toContain("hime-bang");
  expect(sources[0]).toContain("outfit");
  expect(sources[1]).toContain("pink-blush");
  await page.screenshot({ path: `${EVIDENCE}/Y33-home-stage.png` });
  expect(errors).toEqual([]);
});

// 트윈마다 기본 머리(PRESET_DEFAULT_HAIR)와 골라 볼 다른 헤어 둘
const SIX_TWINS = [
  { twin: "yuna", name: "유나", base: "긴 생머리", picks: ["물결 웨이브", "메시 번"] },
  { twin: "harin", name: "하린", base: "리본 올림머리", picks: ["긴 생머리", "와인 반묶음"] },
  { twin: "serin", name: "세린", base: "일자 앞머리", picks: ["옆 땋은 머리", "레이어드"] },
  { twin: "moa", name: "모아", base: "긴 생머리", picks: ["일자 앞머리", "리본 올림머리"] },
  { twin: "lulu", name: "루루", base: "옆 땋은 머리", picks: ["메시 번", "물결 웨이브"] },
  { twin: "noel", name: "노엘", base: "와인 반묶음", picks: ["레이어드", "긴 생머리"] },
] as const;

test("Y33, Y35: 여섯 트윈 모두 헤어 여덟 칸을 고를 수 있고, 기본 머리를 다시 고르면 처음 값과 같다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });

  for (const { twin, name, base, picks } of SIX_TWINS) {
    await page.goto(`/twin/edit?twin=${twin}&tab=hair`);
    await expect(page.getByRole("heading", { level: 1, name: `${name} 꾸미기` })).toBeVisible();
    const figure = await readyFigure(page, "twin-edit-figure");
    const hair = page.getByRole("radiogroup", { name: "헤어" });
    await expect(hair.getByRole("radio")).toHaveCount(8);
    await expect(hair.getByRole("radio", { name: /준비 중/ })).toHaveCount(0);
    await expect(hair.getByRole("radio", { name: base })).toHaveAttribute("aria-checked", "true");
    const before = await headShot(page, figure);
    for (const [index, pick] of picks.entries()) {
      await hair.getByRole("radio", { name: pick }).click();
      await expect(hair.getByRole("radio", { name: pick })).toHaveAttribute("aria-checked", "true");
      await expect(figure).toHaveAttribute("aria-label", new RegExp(`헤어 ${pick}`));
      await expect.poll(async () => (await headShot(page, figure)).equals(before)).toBe(false);
      await page.screenshot({ path: `${EVIDENCE}/Y33-six-${twin}-${index + 1}.png` });
    }
    await hair.getByRole("radio", { name: base }).click();
    await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  }

  // 세린은 고른 헤어를 기본 머리로 되돌리면 바뀐 것이 없다.
  await page.goto("/twin/edit?twin=serin&tab=hair");
  const serin = await readyFigure(page, "twin-edit-figure");
  const serinHair = page.getByRole("radiogroup", { name: "헤어" });
  await expect(serinHair.getByRole("radio", { name: "일자 앞머리" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await serinHair.getByRole("radio", { name: "메시 번" }).click();
  await expect(serin).toHaveAttribute("aria-label", /헤어 메시 번/);
  await page.screenshot({ path: `${EVIDENCE}/Y33-serin-messy-bun.png` });
  await serinHair.getByRole("radio", { name: "일자 앞머리" }).click();
  await expect(serin).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("바뀐 것이 없어요");
  expect(errors).toEqual([]);
});

test("Y33: 룩에서 연 다른 트윈 무대에서 그 트윈을 꾸며 저장해도 코디 무대는 그 트윈 그대로다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  // 대표는 하린이고, 라우트 값 twin 으로 유나 무대를 연다(룩의 「입힐 트윈 선택」 과 같은 길).
  await page.goto("/fitting/coordi?twin=yuna");
  await page.getByRole("button", { name: "유나, 트윈 메뉴 열기" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "트윈 꾸미기" }).click();
  await expect(page).toHaveURL(/\/twin\/edit\?twin=yuna/);
  await readyFigure(page, "twin-edit-figure");
  await editTab(page, "헤어").click();
  await page
    .getByRole("radiogroup", { name: "헤어" })
    .getByRole("radio", { name: "메시 번" })
    .click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await page.getByRole("button", { name: "뒤로" }).click();

  const face = page.getByRole("button", { name: "유나, 트윈 메뉴 열기" });
  await expect(face).toBeVisible();
  await expect(face.locator("img")).toHaveAttribute("src", /messy-bun/);
  await expect(await readyFigure(page, "coordi-stage-figure")).toHaveAttribute(
    "aria-label",
    /헤어 메시 번/,
  );
  await page.screenshot({ path: `${EVIDENCE}/Y33-stage-twin-kept.png` });
  expect(errors).toEqual([]);
});
