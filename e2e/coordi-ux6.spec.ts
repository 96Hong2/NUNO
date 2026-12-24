import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";

// 코디 무대 확대 상태의 옮김 범위와 옷 벗기, 기능 스위치를 읽지 못했을 때의 「서버 연결 확인」.
// 기대값은 plan_UX6 W1~W3: 끝까지 끌어도 트윈 사람이 무대에 남고 줄이면 그 안으로 돌아온다,
// 확대해도 입힌 옷을 짧게 누르면 벗겨지고 끌다 뗀 손가락은 벗기지 않는다,
// 서버에 닿지 못하면 「이대로 입히기」 대신 연결 안내 단추가 보이고 누르거나 앱을 다시 앞으로 가져오면 다시 읽는다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX6/A";

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("요소가 화면에 그려지지 않았어요");
  return rect;
};

const stage = (page: Page) => page.getByTestId("coordi-stage");
const handle = (page: Page) => page.getByRole("button", { name: /^옷 목록 (크게 올리기|내리기)$/ });
const make = (page: Page) => page.getByRole("button", { name: "이대로 입히기" });
const retry = (page: Page) => page.getByRole("button", { name: "서버 연결 확인" });
/** 확대와 옮김을 받는 그림 층. boundingBox 는 transform 을 반영한다 */
const layer = (page: Page) => page.getByTestId("coordi-stage-box").locator("xpath=..");
const pieces = (page: Page) => page.getByTestId("stage-piece");

async function openCoordi(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(handle(page)).toBeVisible();
}

/** 옷을 비우고 하의와 아우터를 입혀 무대에 옷 그림 둘을 올린다. 옷 고르기 상태가 된다 */
async function wearTwo(page: Page) {
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(pieces(page)).toHaveCount(0);
  const list = page.getByRole("list", { name: "옷 목록" });
  await page.getByRole("button", { name: "하의", exact: true }).click();
  await list
    .getByRole("button", { name: /^(?!.*상세 보기$)/ })
    .nth(2)
    .click();
  await page.getByRole("button", { name: "아우터", exact: true }).click();
  await list
    .getByRole("button", { name: /^(?!.*상세 보기$)/ })
    .nth(1)
    .click();
  await expect(pieces(page)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "전체", exact: true })).toBeVisible();
}

type Point = { x: number; y: number };

/** 두 손가락을 mid 좌우로 from 간격에서 to 간격으로 벌리거나 오므린다 */
async function pinch(cdp: CDPSession, mid: Point, from: number, to: number) {
  const pair = (spread: number) => [
    { x: mid.x - spread, y: mid.y, id: 0 },
    { x: mid.x + spread, y: mid.y, id: 1 },
  ];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(from) });
  for (let step = 1; step <= 5; step += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: pair(from + ((to - from) * step) / 5),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** 한 손가락으로 at 에서 (dx, dy) 만큼 끌고 뗀다 */
async function drag(cdp: CDPSession, at: Point, dx: number, dy: number) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: at.x, y: at.y, id: 0 }],
  });
  for (let step = 1; step <= 8; step += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: at.x + (dx * step) / 8, y: at.y + (dy * step) / 8, id: 0 }],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** 한 손가락으로 짧게 누른다 */
async function tap(cdp: CDPSession, at: Point) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: at.x, y: at.y, id: 0 }],
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** 맨 위에 그린 무대 옷의 가운데. 무대 안쪽이고 위 단추와 도구 줄에 가리지 않는 자리여야 한다 */
async function topPieceCenter(page: Page): Promise<Point> {
  const stageBox = await box(stage(page));
  const tools = await box(make(page));
  const rect = await box(pieces(page).last());
  const at = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  expect(at.x).toBeGreaterThan(stageBox.x + 80);
  expect(at.x).toBeLessThan(stageBox.x + stageBox.width - 80);
  expect(at.y).toBeGreaterThan(stageBox.y + 130);
  expect(at.y).toBeLessThan(tools.y - 10);
  return at;
}

test.describe("터치 화면", () => {
  test.use({ hasTouch: true });

  test("W1: 확대한 무대를 끝까지 끌어도 트윈 사람이 무대에서 벗어나지 않고, 줄이면 옮김도 그 안으로 돌아온다", async ({
    page,
  }) => {
    // 옷 고르기 시트를 반쯤 올려 무대가 낮아진 상태(사진 폭이 가장 좁다)에서 확인한다.
    await openCoordi(page);
    await handle(page).click();
    await expect(page.getByRole("button", { name: "전체", exact: true })).toBeVisible();
    const stageBox = await box(stage(page));
    const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 150 };
    const cdp = await page.context().newCDPSession(page);
    const worn = await pieces(page).count();

    // 두 번 벌려 끝까지(3배) 키운다. 한 번은 두 손가락이 처음 움직인 뒤부터 재므로 두 배 남짓이다.
    await pinch(cdp, mid, 20, 70);
    await pinch(cdp, mid, 20, 70);
    await expect(layer(page)).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    const zoomed = await box(layer(page));
    expect(zoomed.width).toBeGreaterThan(stageBox.width * 2.8);

    // 트윈 사람 상자가 무대의 그림 칸(무대에서 바닥 도구 줄 76 을 뺀 높이)과 겹치는 폭과 높이.
    // 키운 사람이 칸보다 크면 칸을 다 덮고, 작으면 사람 전체가 칸 안에 있어야 한다.
    const expectPersonInside = async (shot: string) => {
      // 시험 브라우저는 두 손가락 벌리기로 페이지 자체도 조금 확대해 옮길 수 있어, 무대 자리를 매번 다시 잰다.
      const view = await box(stage(page));
      const area = { x: view.x, y: view.y, width: view.width, height: view.height - 76 };
      const person = await box(page.getByTestId("coordi-stage-person"));
      const overlapX =
        Math.min(person.x + person.width, area.x + area.width) - Math.max(person.x, area.x);
      const overlapY =
        Math.min(person.y + person.height, area.y + area.height) - Math.max(person.y, area.y);
      expect(overlapX).toBeGreaterThanOrEqual(Math.min(person.width, area.width) - 1);
      expect(overlapY).toBeGreaterThanOrEqual(Math.min(person.height, area.height) - 1);
      await page.screenshot({ path: `${EVIDENCE}/${shot}.png` });
      return person;
    };
    const centered = await expectPersonInside("W1-zoomed-centered");

    // 오른쪽 아래로 화면 안에서 여러 번 끈다(모두 합쳐 키운 폭보다 멀리). 사람이 따라 움직이되 무대에 남는다.
    for (let round = 0; round < 4; round += 1) await drag(cdp, mid, 150, 150);
    const downRight = await expectPersonInside("W1-drag-down-right-stops");
    expect(downRight.x).toBeGreaterThan(centered.x + 10);

    // 왼쪽 위로 여러 번 끈다.
    for (let round = 0; round < 6; round += 1) await drag(cdp, mid, -150, -100);
    const upLeft = await expectPersonInside("W1-drag-up-left-stops");
    expect(upLeft.x).toBeLessThan(downRight.x - 10);
    const upLeftLayer = await box(layer(page));

    // 오므려 줄이면 옮김 범위도 줄어 사람이 여전히 무대에 남는다.
    // 시험 브라우저가 앞의 두 손가락 벌리기로 키운 페이지 배율을 되돌려, 오므리기가 페이지 축소로 새지 않게 한다.
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    await pinch(cdp, mid, 70, 45);
    const smaller = await box(layer(page));
    expect(smaller.width).toBeLessThan(upLeftLayer.width - 10);
    expect(smaller.width).toBeGreaterThan(stageBox.width + 10);
    await expectPersonInside("W1-pinch-in-pulls-back");

    // 끌다 뗀 손가락은 옷을 벗기지 않았다.
    await expect(pieces(page)).toHaveCount(worn);
  });

  test("UX56: 옷 목록을 내린 큰 무대를 끝까지 키우면 트윈의 옆 끝을 무대 폭의 4분의 1까지 안쪽으로 가져올 수 있다", async ({
    page,
  }) => {
    await openCoordi(page);
    const stageBox = await box(stage(page));
    const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 260 };
    const cdp = await page.context().newCDPSession(page);
    await pinch(cdp, mid, 20, 70);
    await pinch(cdp, mid, 20, 70);
    // 앞의 벌리기로 시험 브라우저가 키운 페이지 배율을 되돌린다.
    await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
    expect((await box(layer(page))).width).toBeGreaterThan(stageBox.width * 2.8);

    /** 트윈 옆 끝이 무대 옆선에서 안쪽으로 들어온 거리. 위아래로는 트윈이 그림 칸을 다 덮는다 */
    const sides = async () => {
      const view = await box(stage(page));
      const person = await box(page.getByTestId("coordi-stage-person"));
      expect(person.y).toBeLessThanOrEqual(view.y + 1);
      expect(person.y + person.height).toBeGreaterThanOrEqual(view.y + view.height - 76 - 1);
      return { left: person.x - view.x, right: view.x + view.width - person.x - person.width };
    };
    const quarter = stageBox.width / 4;
    for (let round = 0; round < 4; round += 1) await drag(cdp, mid, 150, 0);
    await page.screenshot({ path: "docs/plans/evidence/UX56/P1-right-end.png" });
    expect(Math.abs((await sides()).left - quarter)).toBeLessThanOrEqual(2);
    for (let round = 0; round < 6; round += 1) await drag(cdp, mid, -150, 0);
    await page.screenshot({ path: "docs/plans/evidence/UX56/P1-left-end.png" });
    expect(Math.abs((await sides()).right - quarter)).toBeLessThanOrEqual(2);
  });

  test("W2: 확대한 무대에서 입힌 옷을 짧게 누르면 벗겨지고, 옷 위에서 끌다 뗀 손가락은 벗기지 않는다", async ({
    page,
  }) => {
    await openCoordi(page);
    await wearTwo(page);
    const stageBox = await box(stage(page));
    const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 150 };
    const cdp = await page.context().newCDPSession(page);
    const worn = await pieces(page).count();

    await pinch(cdp, mid, 20, 30);
    await expect(layer(page)).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");

    // 맨 위 옷 위에서 손가락을 대고 끌었다 뗀다: 무대만 옮겨지고 옷은 그대로다.
    const before = await box(layer(page));
    await drag(cdp, await topPieceCenter(page), 30, 20);
    await page.waitForTimeout(300);
    const moved = await box(layer(page));
    expect(Math.abs(moved.x - before.x) + Math.abs(moved.y - before.y)).toBeGreaterThan(10);
    await expect(pieces(page)).toHaveCount(worn);
    await expect(page.getByRole("alert").filter({ hasText: "벗었어요" })).toHaveCount(0);

    // 같은 옷을 짧게 누르면 벗겨지고 알림이 뜬다. 시트는 접히지 않는다.
    await tap(cdp, await topPieceCenter(page));
    await expect(pieces(page)).toHaveCount(worn - 1);
    await expect(page.getByRole("alert")).toContainText("벗었어요");
    await expect(page.getByRole("button", { name: "전체", exact: true })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/W2-zoomed-tap-takes-off.png` });
  });

  test("W2: 확대한 무대에서 마우스로 옷 위를 끌다 떼면 벗기지 않고, 짧게 누르면 벗긴다", async ({
    page,
  }) => {
    // 확대는 두 손가락으로만 하므로 터치로 키우고, 끌기와 누르기는 마우스로 한다.
    await openCoordi(page);
    await wearTwo(page);
    const stageBox = await box(stage(page));
    const cdp = await page.context().newCDPSession(page);
    const worn = await pieces(page).count();
    await pinch(cdp, { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 150 }, 20, 30);
    await expect(layer(page)).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");

    const at = await topPieceCenter(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 30, at.y + 20, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expect(pieces(page)).toHaveCount(worn);

    const again = await topPieceCenter(page);
    await page.mouse.click(again.x, again.y);
    await expect(pieces(page)).toHaveCount(worn - 1);
    await expect(page.getByRole("alert")).toContainText("벗었어요");
  });
});

test("W3: 기능 스위치를 읽지 못하면 「서버 연결 확인」 이 보이고, 누르면 다시 읽어 연결되면 「이대로 입히기」 가 나온다", async ({
  page,
}) => {
  await page.route("**/v1/feature-switches", (route) => route.abort("internetdisconnected"));
  await openCoordi(page);
  await expect(retry(page)).toBeVisible();
  await expect(retry(page)).toContainText("연결되면 입힐 수 있어요");
  await expect(make(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/W3-server-retry.png` });

  // 아직 닿지 못하면 알림을 띄우고 단추는 그대로다.
  await retry(page).click();
  await expect(page.getByRole("alert")).toContainText("서버에 연결하지 못했어요");
  await expect(retry(page)).toBeVisible();

  await page.unroute("**/v1/feature-switches");
  await retry(page).click();
  await expect(make(page)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/W3-retry-restores-make.png` });
});

test("W3: 기능 스위치를 읽지 못한 뒤 앱을 다시 앞으로 가져오면 다시 읽어 「이대로 입히기」 가 나온다", async ({
  page,
}) => {
  await page.route("**/v1/feature-switches", (route) => route.abort("internetdisconnected"));
  await openCoordi(page);
  await expect(retry(page)).toBeVisible();

  await page.unroute("**/v1/feature-switches");
  // 브라우저 탭을 숨겼다가 다시 보이게 한다. 웹의 AppState 는 이 신호로 background, active 를 알린다.
  const setVisibility = (state: "hidden" | "visible") =>
    page.evaluate(`(() => {
      Object.defineProperty(document, "visibilityState", { value: "${state}", configurable: true });
      Object.defineProperty(document, "hidden", { value: ${state === "hidden"}, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    })()`);
  await setVisibility("hidden");
  await setVisibility("visible");
  await expect(make(page)).toBeVisible();
  await expect(retry(page)).toHaveCount(0);
});

test("W3: 서버가 응답하지 않아도 10초 안에 「서버 연결 확인」 이 보인다", async ({ page }) => {
  // 사설 주소로 보낸 요청을 LTE 망이 버리는 경우처럼 응답이 오지 않게 붙잡아 둔다.
  await page.route("**/v1/feature-switches", () => undefined);
  await openCoordi(page);
  await expect(retry(page)).toBeVisible({ timeout: 10_000 });
  await expect(make(page)).toHaveCount(0);
});

test("W3: 서버가 「이대로 입히기」 스위치를 끈 정상 응답이면 두 단추 모두 보이지 않는다", async ({
  page,
}) => {
  let answered = 0;
  await page.route("**/v1/feature-switches", async (route) => {
    answered += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ switches: [{ key: "generate_look", enabled: false }] }),
    });
  });
  await openCoordi(page);
  await expect.poll(() => answered).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "코디 추천", exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(make(page)).toHaveCount(0);
  await expect(retry(page)).toHaveCount(0);
});
