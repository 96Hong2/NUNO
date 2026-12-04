import { expect, test, type Locator, type Page } from "@playwright/test";

// 코디 무대 세 단계(기본, 옷 고르기, 목록 전체), 무대 바닥 도구 줄, 무대 위 단추, 옷 카드 선택 표시.
// 기대값은 plan_UX3 Y4~Y7 과 개선 시안 v3 01_coordi(402x874): 기본 시트 170, 옷 고르기 시트 본문 절반,
// 목록 전체 무대 띠 72, 시트가 무대 아래를 20(띠는 8) 덮음, 도구 줄 48 이 무대 아랫변에서 28 위.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX3/B1";

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("요소가 화면에 그려지지 않았어요");
  return rect;
};

const stage = (page: Page) => page.getByTestId("coordi-stage");
const garmentList = (page: Page) => page.getByRole("list", { name: "옷 목록" });
const handle = (page: Page) => page.getByRole("button", { name: /^옷 목록 (크게 올리기|내리기)$/ });
const make = (page: Page) => page.getByRole("button", { name: "이대로 입히기" });
const suggest = (page: Page) => page.getByRole("button", { name: "코디 추천", exact: true });

/** 피팅룸 칸 줄 아랫변부터 하단 탭 윗변까지(본문 높이) */
async function bodyBox(page: Page) {
  const cells = await box(page.getByRole("tablist", { name: "피팅룸 칸" }));
  const bar = await box(page.getByRole("tab", { name: "홈" }));
  return { top: cells.y + cells.height, bottom: bar.y };
}

async function openCoordi(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(handle(page)).toBeVisible();
}

/** 무대 안 트윈 그림(착장 사진이나 기본 사진)이 무대 윗변과 도구 줄 윗변 사이에 다 들어오는지 */
async function expectFigureInside(page: Page) {
  const figure = await box(
    page.getByRole("img", { name: /^(코디를 입은 트윈 사진|트윈 기본 사진)$/ }).first(),
  );
  const stageBox = await box(stage(page));
  const tools = await box(make(page));
  expect(figure.y).toBeGreaterThanOrEqual(stageBox.y - 1);
  expect(figure.y + figure.height).toBeLessThanOrEqual(tools.y + 1);
}

test("Y4: 처음 연 코디 칸의 시트는 분류 칩과 옷 카드 한 줄(170)이고, 무대가 칸 줄 아래부터 시트 위까지다", async ({
  page,
}) => {
  await openCoordi(page);
  const body = await bodyBox(page);
  const stageBox = await box(stage(page));
  expect(Math.round(stageBox.y)).toBe(Math.round(body.top));
  // 시트 윗변 = 무대 아랫변 − 20, 시트 높이(하단 탭 위까지) 170
  const sheetTop = stageBox.y + stageBox.height - 20;
  expect(Math.abs(body.bottom - sheetTop - 170)).toBeLessThanOrEqual(1);

  await expect(page.getByRole("group", { name: "옷 종류" })).toBeVisible();
  const cards = garmentList(page).getByRole("button");
  await expect(cards.first()).toHaveAccessibleName("옷장에 옷 추가");
  const first = await box(cards.first());
  expect(Math.round(first.width)).toBe(76);
  expect(Math.round(first.height)).toBe(76);
  // 옷 카드는 가로 한 줄이다.
  expect(Math.round((await box(cards.nth(2))).y)).toBe(Math.round(first.y));

  await expect(page.getByRole("list", { name: /^(최근 입혀 본 코디|추천 코디)$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "전체", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "이전 코디" })).toHaveCount(0);
  await expectFigureInside(page);
  await page.screenshot({ path: `${EVIDENCE}/Y4-peek.png` });
});

test("Y5: 옷 카드를 누르면 옷 고르기, 손잡이를 위로 끌면 목록 전체, 「무대 크게 보기」 와 무대를 누르면 기본으로 돌아온다", async ({
  page,
}) => {
  await openCoordi(page);
  const body = await bodyBox(page);
  const bodyHeight = body.bottom - body.top;

  await page.getByRole("button", { name: "상의", exact: true }).click();
  await garmentList(page).getByRole("button").nth(2).click();
  // 옷 고르기: 시트가 본문 절반이다.
  await expect(page.getByRole("list", { name: "추천 코디" })).toBeVisible();
  const half = await box(stage(page));
  const halfSheetTop = half.y + half.height - 20;
  expect(Math.abs(body.bottom - halfSheetTop - bodyHeight / 2)).toBeLessThanOrEqual(1);
  // 4열 격자: 첫 줄 네 칸이 같은 높이, 다섯째 칸은 다음 줄
  const cells = garmentList(page).getByRole("button", { name: /^(?!.*상세 보기$)/ });
  const row = await Promise.all([0, 1, 2, 3, 4].map((index) => box(cells.nth(index))));
  for (const rect of row.slice(1, 4)) expect(Math.round(rect.y)).toBe(Math.round(row[0]!.y));
  expect(row[4]!.y).toBeGreaterThan(row[0]!.y + row[0]!.height);
  await expectFigureInside(page);
  await page.screenshot({ path: `${EVIDENCE}/Y5-half.png` });

  // 손잡이를 위로 끌면 목록 전체: 무대는 72 띠(+ 시트가 덮는 8)
  const grip = await box(handle(page));
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, grip.y - 120, { steps: 8 });
  await page.mouse.up();
  const back = page.getByRole("button", { name: "무대 크게 보기" });
  await expect(back).toBeVisible();
  expect(Math.round((await box(stage(page))).height)).toBe(80);
  await expect(page.getByRole("list", { name: "추천 코디" })).toHaveCount(0);
  await expect(make(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/Y5-full.png` });

  // 「무대 크게 보기」 를 누르면 기본으로 돌아온다.
  await back.click();
  await expect(page.getByRole("button", { name: "전체", exact: true })).toHaveCount(0);
  await expectFigureInside(page);

  // 손잡이를 누르면 옷 고르기, 무대 빈 자리를 누르면 기본
  await handle(page).click();
  await expect(page.getByRole("button", { name: "전체", exact: true })).toBeVisible();
  const halfStage = await box(stage(page));
  await page.mouse.click(halfStage.x + 30, halfStage.y + 140);
  await expect(page.getByRole("button", { name: "전체", exact: true })).toHaveCount(0);
});

test("Y6: 「이대로 입히기」 와 「코디 추천」 은 무대 바닥 도구 줄(48)에 있고 트윈 그림 아래에 있다", async ({
  page,
}) => {
  await openCoordi(page);
  for (const step of ["peek", "half"] as const) {
    if (step === "half") await handle(page).click();
    const stageBox = await box(stage(page));
    const makeBox = await box(make(page));
    const suggestBox = await box(suggest(page));
    expect(Math.round(makeBox.height)).toBe(48);
    expect(Math.round(suggestBox.height)).toBe(44);
    // 도구 줄 아랫변은 무대 아랫변에서 28 위, 두 단추는 도구 줄 가운데에 맞춘다.
    expect(Math.round(stageBox.y + stageBox.height - (makeBox.y + makeBox.height))).toBe(28);
    expect(Math.round(makeBox.y + makeBox.height / 2)).toBe(
      Math.round(suggestBox.y + suggestBox.height / 2),
    );
    expect(Math.round(suggestBox.x)).toBe(16);
    expect(Math.round(makeBox.x + makeBox.width)).toBe(402 - 16);
    await expectFigureInside(page);
  }
  // 「이대로 입히기」 옆 작은 글: 무료 장이 남았으면 그 수, 다 쓰면 「4골드」(make-look-copy 단위 시험)
  await expect(make(page)).toContainText(/무료 \d장 남음|4골드/);
});

test("Y7: 무대 왼쪽 위 트윈 얼굴과 「옷 비우기」, 오른쪽 위 「내 코디」 와 「조정하기」, 입은 옷 카드는 테두리와 체크만 있다", async ({
  page,
}) => {
  await openCoordi(page);
  const stageBox = await box(stage(page));
  const face = await box(page.getByRole("button", { name: /트윈 메뉴 열기$/ }));
  expect(Math.round(face.width)).toBe(48);
  expect(Math.round(face.x)).toBe(16);
  expect(Math.round(face.y - stageBox.y)).toBe(12);
  const undress = await box(page.getByRole("button", { name: "옷 비우기" }));
  expect(undress.y).toBeGreaterThan(face.y + face.height);
  const my = await box(page.getByRole("button", { name: "내 코디", exact: true }));
  const adjust = await box(page.getByRole("button", { name: "조정하기", exact: true }));
  expect(Math.round(my.x + my.width)).toBe(402 - 12);
  expect(Math.round(my.y - stageBox.y)).toBe(12);
  expect(adjust.y).toBeGreaterThan(my.y + my.height);
  expect(Math.round(adjust.x)).toBe(Math.round(my.x));

  // 처음 코디의 아우터 카드는 입은 옷이다: 체크 하나, 「입는 중」 딱지 없음, 분류 칩 체크는 그대로
  const worn = garmentList(page).getByRole("button", { pressed: true }).first();
  await expect(worn.getByTestId("selected-mark")).toHaveCount(1);
  await expect(page.getByText("입는 중", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "아우터, 입은 옷 있음" }).getByTestId("worn-check"),
  ).toBeVisible();

  // 옷 고르기 상태: 「전체」, 「즐겨찾기」, 되돌리기(이전 코디), 다시 하기(다음 코디)
  await handle(page).click();
  const all = await box(page.getByRole("button", { name: "전체", exact: true }));
  const favorite = await box(page.getByRole("button", { name: "즐겨찾기", exact: true }));
  const undo = await box(page.getByRole("button", { name: "이전 코디" }));
  const redo = await box(page.getByRole("button", { name: "다음 코디" }));
  for (const rect of [favorite, undo, redo]) {
    expect(Math.abs(rect.y + rect.height / 2 - (all.y + all.height / 2))).toBeLessThanOrEqual(2);
  }
  expect(undo.x).toBeGreaterThan(favorite.x + favorite.width);
  expect(Math.round(redo.x + redo.width)).toBe(402 - 4);
  await expect(
    page
      .getByRole("list", { name: "추천 코디" })
      .getByRole("button", { pressed: true })
      .getByTestId("selected-mark"),
  ).toHaveCount(1);
  await page.screenshot({ path: `${EVIDENCE}/Y7-half-tools.png` });

  // 「옷 비우기」 알림은 도구 줄 바로 위, 무대 아랫변에서 84 위에 아랫변이 온다.
  await page.getByRole("button", { name: "옷 비우기" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("옷을 모두 비웠어요");
  const now = await box(stage(page));
  const toast = await box(alert);
  expect(Math.abs(toast.y + toast.height - (now.y + now.height - 84))).toBeLessThanOrEqual(2);
});

test("하의를 입히면 칩이 「하의, 입은 옷 있음」 이고 입은 옷이 「옷 추가」 바로 뒤에 오며, 무대 옷을 누르면 벗기고 안내 띠는 없다", async ({
  page,
}) => {
  await openCoordi(page);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await expect(page.getByTestId("worn-check")).toHaveCount(0);

  await page.getByRole("button", { name: "하의", exact: true }).click();
  // 첫 칸은 「옷 추가」, 그 뒤가 옷이다. 둘째 옷(셋째 칸)을 입힌다.
  const cells = garmentList(page).getByRole("button", { name: /^(?!.*상세 보기$)/ });
  await expect(cells.first()).toHaveAccessibleName("옷장에 옷 추가");
  await expect(cells.first()).toHaveText("+옷 추가");
  const second = cells.nth(2);
  const name = (await second.getAttribute("aria-label")) ?? "";
  expect(name).not.toBe("");
  await second.click();

  const chip = page.getByRole("button", { name: "하의, 입은 옷 있음" });
  await expect(chip).toBeVisible();
  await expect(chip.getByTestId("worn-check")).toBeVisible();
  expect(Math.round((await box(chip)).height)).toBe(36);
  const worn = cells.nth(1);
  await expect(worn).toHaveAccessibleName(name);
  await expect(worn).toHaveAttribute("aria-pressed", "true");
  // 「입은 옷을 누르면 벗을 수 있어요」 안내 띠는 띄우지 않는다(기획자 결정: 설명 문구 줄이기).
  await expect(page.getByText("입은 옷을 누르면 벗을 수 있어요", { exact: true })).toHaveCount(0);

  // 옷 고르기 상태에서 무대의 옷을 누르면 벗기고 알림이 뜨며, 시트는 접히지 않는다.
  await page.getByRole("button", { name: "아우터", exact: true }).click();
  await garmentList(page).getByRole("button").nth(1).click();
  const pieces = page.getByTestId("stage-piece");
  await expect(pieces).toHaveCount(2);
  const outer = page.getByRole("button", { name: /^무대의 / }).last();
  await outer.click();
  await expect(pieces).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText("아우터를 벗었어요");
  await expect(page.getByRole("button", { name: "전체", exact: true })).toBeVisible();
});

test("옷 고르기 상태에서 무대를 끌거나 두 손가락으로 확대하면 접히지 않고, 짧게 누를 때만 기본으로 내려가며 즐겨찾기 거르기가 풀린다", async ({
  page,
}) => {
  await openCoordi(page);
  await handle(page).click();
  const all = page.getByRole("button", { name: "전체", exact: true });
  await expect(all).toBeVisible();
  await page.getByRole("button", { name: "즐겨찾기", exact: true }).click();
  await expect(page.getByRole("button", { name: "즐겨찾기", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // 무대 빈 자리를 끌어도 시트는 그대로다.
  const stageBox = await box(stage(page));
  const from = { x: stageBox.x + 30, y: stageBox.y + 140 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect(all).toBeVisible();

  // 오래 눌렀다 떼도 그대로다.
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect(all).toBeVisible();

  // 짧게 누르면 기본으로 내려가고, 다시 올리면 거르기가 「전체」 로 돌아와 있다.
  await page.mouse.click(from.x, from.y);
  await expect(all).toHaveCount(0);
  await handle(page).click();
  await expect(all).toHaveAttribute("aria-pressed", "true");
});

test.describe("터치 화면", () => {
  test.use({ hasTouch: true });

  test("옷 고르기 상태에서 두 손가락으로 무대를 확대하면 접히지 않고, 기본으로 내리면 확대가 풀린다", async ({
    page,
  }) => {
    await openCoordi(page);
    await handle(page).click();
    const all = page.getByRole("button", { name: "전체", exact: true });
    await expect(all).toBeVisible();
    const stageBox = await box(stage(page));
    const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 120 };
    const cdp = await page.context().newCDPSession(page);
    const points = (spread: number) => [
      { x: mid.x - spread, y: mid.y, id: 0 },
      { x: mid.x + spread, y: mid.y, id: 1 },
    ];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(20) });
    for (let step = 1; step <= 5; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: points(20 + step * 10),
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(100);
    await expect(all).toBeVisible();
    // 확대한 무대 그림은 1배보다 크다.
    const figure = page.getByTestId("coordi-stage-box").locator("xpath=..");
    await expect(figure).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");

    // 「무대 크게 보기」 대신 손잡이 아래로 끌기로 기본으로 내리면 확대가 처음으로 돌아온다.
    const grip = await box(handle(page));
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 120, { steps: 8 });
    await page.mouse.up();
    await expect(all).toHaveCount(0);
    await expect(figure).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  });

  // 기획자 아이폰 증상 「어떨 때는 코디 후에 이대로 입히기가 클릭이 안 돼」(plan_UX5 V7).
  // 아이폰에서는 확대한 무대가 한 손가락 끌기를 받으려고, 단추를 누르다 손가락이 몇 점 밀리면 누름을 가져갔다.
  // 웹의 응답자 처리는 이 가로챔이 일어나지 않아 고치기 전에도 통과한다. 고친 뒤에도 웹에서 같은 동작인지 지킨다.
  test("옷 고르기 상태에서 무대를 확대한 뒤 「이대로 입히기」 를 누르다 손가락이 조금 밀려도 단추가 눌린다", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await openCoordi(page);
    await handle(page).click();
    const all = page.getByRole("button", { name: "전체", exact: true });
    await expect(all).toBeVisible();
    const stageBox = await box(stage(page));
    const mid = { x: stageBox.x + stageBox.width / 2, y: stageBox.y + 120 };
    const cdp = await page.context().newCDPSession(page);
    const pair = (spread: number) => [
      { x: mid.x - spread, y: mid.y, id: 0 },
      { x: mid.x + spread, y: mid.y, id: 1 },
    ];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pair(20) });
    for (let step = 1; step <= 5; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: pair(20 + step * 10),
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const figure = page.getByTestId("coordi-stage-box").locator("xpath=..");
    await expect(figure).not.toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    const zoomed = await box(page.getByTestId("coordi-stage-box"));

    // 단추 가운데를 누르고 6 점 밀었다가 뗀다(손가락 누름의 흔한 흔들림).
    const button = await box(make(page));
    const at = { x: button.x + button.width / 2, y: button.y + button.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: at.x, y: at.y, id: 0 }],
    });
    for (let step = 1; step <= 3; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: at.x + step * 2, y: at.y + step * 2, id: 0 }],
      });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(
      page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" }),
    ).toBeVisible();
    // 누른 손가락이 무대를 옮기지 않았다.
    const still = await box(page.getByTestId("coordi-stage-box"));
    expect(Math.round(still.x)).toBe(Math.round(zoomed.x));
    expect(Math.round(still.y)).toBe(Math.round(zoomed.y));
    await page.screenshot({ path: "docs/plans/evidence/UX5/C/V7-web-zoomed-press-opens-join.png" });
    expect(errors).toEqual([]);
  });
});
