import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX6 W4, W5, W6 에서 가져온다.
// 「트윈 꾸미기」 무대는 두 손가락으로 1배~4배 확대, 축소하고, 확대하면 한 손가락으로 옮기되 트윈이 무대 밖으로 다 나가지 않는다.
// 「확대」, 「축소」 단추로도 배율을 바꾸고, 「얼굴형」, 「눈」, 「메이크업」 은 얼굴을 크게, 「기본 모습」, 「헤어」 는 전신이다.
test.use({ viewport: { width: 390, height: 844 } });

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
const zoomIn = (page: Page) =>
  visible(page, page.getByRole("button", { name: "확대", exact: true }));
const zoomOut = (page: Page) =>
  visible(page, page.getByRole("button", { name: "축소", exact: true }));
const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("화면에 그려지지 않았어요");
  return rect;
}

/** 그림 층의 transform 을 배율과 옮김으로 읽는다. 옮긴 뒤 키우므로 matrix(s, 0, 0, s, x, y) 꼴이다 */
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

async function openEdit(page: Page) {
  await page.goto("/twin/edit?twin=harin");
  await expect(page.getByRole("heading", { level: 1, name: "하린 꾸미기" })).toBeVisible();
  const figure = page.getByTestId("twin-edit-figure-ready");
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

/** 무대 가운데를 중심으로 두 손가락 사이를 from 에서 to 로 바꾼다 */
async function pinch(cdp: CDPSession, mid: { x: number; y: number }, from: number, to: number) {
  const pair = (spread: number) => [
    { x: mid.x - spread / 2, y: mid.y, id: 0 },
    { x: mid.x + spread / 2, y: mid.y, id: 1 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(from) });
  for (let step = 1; step <= 8; step += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: pair(from + ((to - from) * step) / 8),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/**
 * 한 손가락으로 무대를 dx, dy 만큼 끈다. 손가락 하나는 마우스로 끈다.
 * 헤드리스 Chromium 은 CDP 한 손가락 터치의 가로 자리를 제대로 내지 않아서다. 웹 응답자는 마우스도 같은 길로 받는다.
 */
async function drag(page: Page, at: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 10 });
  await page.mouse.up();
}

/** 무대 가운데가 트윈 몸 사각(얼굴 점과 몸 점을 감싼 자리) 안에 있는지 본다. 트윈이 무대 밖으로 다 나가지 않았다는 뜻이다 */
async function twinCoversStageMiddle(page: Page) {
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));
  const photo = await box(page.getByTestId("twin-edit-subject"));
  const middle = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
  return (
    photo.x <= middle.x + 0.5 &&
    middle.x <= photo.x + photo.width + 0.5 &&
    photo.y <= middle.y + 0.5 &&
    middle.y <= photo.y + photo.height + 0.5
  );
}

test("W5: 「얼굴형」, 「눈」, 「메이크업」 은 얼굴을 크게 맞추고, 「기본 모습」, 「헤어」 는 전신이며, 「확대」, 「축소」 단추로 1배~4배를 오간다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openEdit(page);

  // 처음 탭은 「얼굴형」 이라 얼굴이 크게 보인다. 얼굴 사각이 무대 가운데 위쪽에 온다.
  await expect(editTab(page, "얼굴형")).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  const faceView = await stageView(page);
  expect(faceView.zoom).toBeLessThanOrEqual(4);
  expect(await twinCoversStageMiddle(page)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/W5-web-face-tab-zoomed.png` });

  await editTab(page, "기본 모습").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBe(1);
  expect(await stageView(page)).toEqual({ zoom: 1, x: 0, y: 0 });
  await expect(zoomOut(page)).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/W5-web-base-tab-whole-body.png` });

  await editTab(page, "눈").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  await page.screenshot({ path: `${EVIDENCE}/W5-web-eyes-tab-zoomed.png` });

  await editTab(page, "헤어").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBe(1);
  await page.screenshot({ path: `${EVIDENCE}/W5-web-hair-tab-whole-body.png` });

  await editTab(page, "메이크업").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  await page.screenshot({ path: `${EVIDENCE}/W5-web-makeup-tab-zoomed.png` });

  // 전신에서 「확대」 를 누를 때마다 커지고, 4배에서 멈춘다. 「축소」 는 1배까지 줄인다.
  await editTab(page, "기본 모습").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBe(1);
  await zoomIn(page).click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeCloseTo(1.5, 2);
  await expect(zoomOut(page)).not.toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/W5-web-zoom-in-button.png` });
  // 1.5배씩 커져 세 번 더 누르면 4배에 닿는다.
  for (let press = 0; press < 3; press += 1) await zoomIn(page).click();
  await expect.poll(async () => (await stageView(page)).zoom).toBe(4);
  await expect(zoomIn(page)).toHaveAttribute("aria-disabled", "true");
  expect(await twinCoversStageMiddle(page)).toBe(true);
  await zoomOut(page).click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeLessThan(4);
  const smaller = (await stageView(page)).zoom;
  expect(smaller).toBeGreaterThan(1);
  // 1.5배씩 줄다가 1.2배 밑이면 1배로 맞춘다. 두 번 더 누르면 1배다.
  for (let press = 0; press < 2; press += 1) await zoomOut(page).click();
  await expect.poll(async () => await stageView(page)).toEqual({ zoom: 1, x: 0, y: 0 });
  expect(errors).toEqual([]);
});

test("W4: 두 손가락으로 벌리면 커지고 오므리면 작아지며(1배~4배), 확대한 무대를 한 손가락으로 옮겨도 트윈이 무대 밖으로 다 나가지 않는다", async ({
  page,
}) => {
  // 4배 무대를 백 번 가까이 끌어 그림을 천 번쯤 다시 그린다. 헤드리스 Chromium 은 GPU 없이 그려,
  // 2배 이상에서 겹치는 얼굴 확대용 그림까지 더하면 기계가 바쁠 때 30초를 넘는다(측정 32~40초).
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await openEdit(page);
  await editTab(page, "기본 모습").click();
  await expect.poll(async () => (await stageView(page)).zoom).toBe(1);
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));
  const mid = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
  const cdp = await page.context().newCDPSession(page);

  // 확대하지 않은 무대는 한 손가락으로 끌어도 움직이지 않는다.
  await drag(page, mid, 80, 60);
  expect(await stageView(page)).toEqual({ zoom: 1, x: 0, y: 0 });

  await pinch(cdp, mid, 60, 150);
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(1.5);
  // 웹에서 두 손가락 벌리기가 브라우저 화면 전체 확대로 새지 않는다. 무대 그림만 커진다.
  const viewportScale = await page.evaluate(
    () =>
      (globalThis as unknown as { visualViewport?: { scale: number } }).visualViewport?.scale ?? 1,
  );
  expect(viewportScale).toBe(1);
  const pinched = await stageView(page);
  expect(pinched.zoom).toBeLessThanOrEqual(4);
  await page.screenshot({ path: `${EVIDENCE}/W4-web-pinch-zoomed.png` });

  // 아주 크게 벌려도 4배에서 멈춘다.
  await pinch(cdp, mid, 40, 320);
  await expect.poll(async () => (await stageView(page)).zoom).toBe(4);

  // 한 손가락으로 옮기면 그림이 따라 움직인다.
  const before = await stageView(page);
  await drag(page, mid, -40, -30);
  await expect.poll(async () => (await stageView(page)).x).toBeLessThan(before.x);
  const moved = await stageView(page);
  expect(moved.zoom).toBe(4);
  expect(moved.y).toBeLessThan(before.y);

  // 무대 밖으로 아주 멀리 끌어도 무대 가운데에 트윈 사진이 남는다. 네 방향 모두 같다.
  for (const [name, dx, dy] of [
    ["right", 150, 0],
    ["left", -150, 0],
    ["down", 0, 150],
    ["up", 0, -150],
  ] as const) {
    for (let push = 0; push < 24; push += 1) await drag(page, mid, dx, dy);
    expect(await twinCoversStageMiddle(page)).toBe(true);
    await page.screenshot({ path: `${EVIDENCE}/W4-web-dragged-${name}.png` });
  }
  // 한계까지 옮긴 자리에서 같은 쪽으로 더 끌어도 그대로다.
  const edge = await stageView(page);
  await drag(page, mid, 0, -150);
  expect(await stageView(page)).toEqual(edge);
  await page.screenshot({ path: `${EVIDENCE}/W4-web-dragged-to-edge.png` });

  // 오므리면 작아지고, 1배까지 오므리면 옮김도 처음 자리로 돌아온다.
  await pinch(cdp, mid, 300, 150);
  await expect.poll(async () => (await stageView(page)).zoom).toBeLessThan(4);
  expect(await twinCoversStageMiddle(page)).toBe(true);
  await pinch(cdp, mid, 320, 20);
  await expect.poll(async () => await stageView(page)).toEqual({ zoom: 1, x: 0, y: 0 });
  await page.screenshot({ path: `${EVIDENCE}/W4-web-pinched-back.png` });
  expect(errors).toEqual([]);
});

test("W6: 확대한 무대에서도 막대 조절, 「처음과 비교」, 「되돌리기」, 「저장」 이 그대로 된다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const figure = await openEdit(page);
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  // 손으로도 배율을 한 번 바꾼 뒤에 본다.
  await zoomOut(page).click();
  await expect.poll(async () => (await stageView(page)).zoom).toBeLessThan(4);
  const zoomed = await stageView(page);
  expect(zoomed.zoom).toBeGreaterThan(1);

  // 막대를 끌면 값이 바뀌고 무대 배율과 자리는 그대로다.
  const slider = page.getByRole("slider", { name: "얼굴 폭" });
  const rect = await box(slider);
  // 손잡이(가운데 0)를 잡아 오른쪽 끝까지 끈다. 마우스 자리는 정수 화소로 잘리므로 정수 자리로만 움직인다.
  const thumb = 24;
  const start = Math.round(rect.x + thumb / 2 + 0.5 * (rect.width - thumb));
  const y = Math.round(rect.y + 42);
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(start + Math.round(0.5 * (rect.width - thumb)), y, { steps: 8 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuenow", "100");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100, 눈 크기 0,/);
  expect(await stageView(page)).toEqual(zoomed);
  await page.screenshot({ path: `${EVIDENCE}/W6-web-zoomed-slider.png` });

  // 「처음과 비교」 를 누르고 있는 동안 처음 모습이고, 확대는 그대로다.
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 0, 눈 크기 0,/);
  expect((await stageView(page)).zoom).toBeCloseTo(zoomed.zoom, 4);
  await page.screenshot({ path: `${EVIDENCE}/W6-web-zoomed-compare.png` });
  await page.mouse.up();
  await expect(compare).toHaveAttribute("aria-pressed", "false");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100,/);

  // 「되돌리기」 한 번에 막대가 처음 값으로 돌아온다.
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 0, 눈 크기 0,/);

  // 다시 밀어 「저장」 하면 저장 알림이 뜬다.
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuenow", "1");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  expect((await stageView(page)).zoom).toBeCloseTo(zoomed.zoom, 4);
  await page.screenshot({ path: `${EVIDENCE}/W6-web-zoomed-saved.png` });
  expect(errors).toEqual([]);
});

/** 무대 가운데가 트윈 몸 사각 안 어디에 있는지(사각 대비 0~1). 그림 자리가 바뀌어도 같으면 보던 자리가 그대로다 */
async function stageMiddleInSubject(page: Page) {
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));
  const photo = await box(page.getByTestId("twin-edit-subject"));
  return {
    x: (stage.x + stage.width / 2 - photo.x) / photo.width,
    y: (stage.y + stage.height / 2 - photo.y) / photo.height,
  };
}

test("W5, W6, W11: 키를 바꿔 저장하고 돌아와도, 「처음과 비교」 를 눌러도 확대해 보던 얼굴 자리가 그대로다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openEdit(page);
  await expect.poll(async () => (await stageView(page)).zoom).toBeGreaterThan(2);
  const zoomed = await stageView(page);
  const before = await stageMiddleInSubject(page);

  // 「체형」 탭이 연 체형 편집에서 키를 145cm 로 저장하고 꾸미기로 돌아온다.
  await editTab(page, "체형").click();
  await expect(page.getByTestId("twin-body-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("textbox", { name: "키", exact: true }).fill("145");
  await expect(page.getByText("키 145cm", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const figure = page.getByTestId("twin-edit-figure-ready");
  await expect(figure).toHaveAttribute("aria-label", /키 145cm$/);
  expect((await stageView(page)).zoom).toBeCloseTo(zoomed.zoom, 4);
  const shorter = await stageMiddleInSubject(page);
  expect(Math.abs(shorter.x - before.x)).toBeLessThan(0.01);
  expect(Math.abs(shorter.y - before.y)).toBeLessThan(0.01);

  // 「처음과 비교」 는 마지막으로 저장한 모습이라 누르는 동안에도 키 145cm 이고, 보던 얼굴 자리가 그대로다.
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(figure).toHaveAttribute("aria-label", /키 145cm$/);
  const comparing = await stageMiddleInSubject(page);
  expect(Math.abs(comparing.x - before.x)).toBeLessThan(0.01);
  expect(Math.abs(comparing.y - before.y)).toBeLessThan(0.01);
  await page.screenshot({ path: `${EVIDENCE}/W6-web-zoomed-compare-height-145.png` });
  await page.mouse.up();
  await expect(figure).toHaveAttribute("aria-label", /키 145cm$/);
  const released = await stageMiddleInSubject(page);
  expect(Math.abs(released.y - before.y)).toBeLessThan(0.01);
  expect(errors).toEqual([]);
});
