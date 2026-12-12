import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 로드맵 T9 DoD D10, D11, D12, D32 와 plan_T9 결정 34, 36, 39, 40, 와이어프레임 v31 「트윈」 칸과
// S49 「트윈 꾸미기」, plan_UX3 Y18~Y22 와 개선 시안 v3 04, 05 에서 가져온다.
// 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";

// 콘솔 오류와 페이지 오류가 하나라도 있으면 통과가 아니다.
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

// 서버 요청 수. 막대를 미는 동안 늘지 않아야 한다(결정 40).
function countApi(page: Page): { count: number } {
  const counter = { count: 0 };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/v1/")) counter.count += 1;
  });
  return counter;
}

// 홈 무대에도 같은 이름의 버튼이 있다. 지나간 홈 탭은 inert 로 남아, 보이는 탭 안의 버튼만 고른다.
const twinEditButton = (page: Page) =>
  page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"));

const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

/** 캔버스가 처음 그린 뒤에 붙는 -ready 를 기다린다. wasm 이 오기 전의 기본 사진으로 찍지 않으려고다. */
async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function openTwinCell(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await expect(page).toHaveURL("/fitting/twin");
  return readyFigure(page, "twin-cell-figure");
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

/**
 * 트윈 그림의 얼굴과 몸통 자리만 찍는다. 위쪽 「처음 모습」 배지와 오른쪽 아래 「처음과 비교」 버튼이
 * 그림 위에 겹쳐 있어, 그 자리를 빼야 버튼 색이 바뀐 것을 트윈이 바뀐 것으로 읽지 않는다.
 */
async function figureShot(page: Page, figure: Locator): Promise<Buffer> {
  const rect = await shownRect(figure);
  return page.screenshot({
    clip: {
      x: rect.x + rect.width * 0.1,
      y: rect.y + 56,
      width: rect.width * 0.8,
      height: rect.height * 0.7 - 56,
    },
  });
}

/**
 * 손잡이를 잡아 toRatio 자리의 값까지 끈다. 막대는 손잡이를 잡으면 값을 그대로 두고 손가락이 움직인 만큼만 민다.
 * 브라우저는 마우스 자리를 정수 화소로 잘라 넘기므로, 정수 자리로만 움직여 -100~100 막대의 한 칸(1~2px)을 정확히 맞춘다.
 */
async function dragSlider(page: Page, slider: Locator, toRatio: number) {
  const rect = await slider.boundingBox();
  if (!rect) throw new Error("막대가 화면에 그려지지 않았어요");
  const now = Number(await slider.getAttribute("aria-valuenow"));
  const min = Number(await slider.getAttribute("aria-valuemin"));
  const max = Number(await slider.getAttribute("aria-valuemax"));
  const thumb = 24;
  const usable = rect.width - thumb;
  const start = Math.round(rect.x + thumb / 2 + ((now - min) / (max - min)) * usable);
  const target = Math.round(min + toRatio * (max - min));
  const end = start + Math.round(((target - now) / (max - min)) * usable);
  const y = Math.round(rect.y + 42);
  await page.mouse.move(start, y);
  await page.mouse.down();
  await page.mouse.move(end, y, { steps: 8 });
  await page.mouse.up();
}

test("D10, D12, Y19: 「코디」 에서 옷을 입혀도 「트윈」 칸 트윈은 기본 차림이고, 대표를 보면 흐린 「대표 트윈」 이 있다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  const coat = page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: "그레이 더블 울 하프코트", exact: true });
  await coat.click();
  await expect(page.getByRole("button", { name: "무대의 그레이 더블 울 하프코트" })).toBeVisible();

  await fittingCell(page, "트윈").click();
  const figure = await readyFigure(page, "twin-cell-figure");
  // 트윈 그림은 막대 값만 그리고 입힌 옷 그림은 겹치지 않는다. 기본 사진이 회색 크롭 민소매와 쇼츠 차림이다.
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect(page.getByRole("button", { name: "무대의 그레이 더블 울 하프코트" })).toHaveCount(0);
  await expect(page.getByText("하린 162cm", { exact: true })).toBeVisible();

  const rep = page.getByRole("button", { name: "대표 트윈", exact: true });
  await expect(rep).toBeVisible();
  await expect(rep).toHaveAttribute("aria-disabled", "true");
  await expect(rep.getByText("대표 트윈")).toHaveCSS("color", "rgb(95, 92, 86)");
  await expect(page.getByRole("button", { name: "대표로 설정" })).toHaveCount(0);
  await expect(twinEditButton(page)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10-twin-cell-after-coordi.png` });
  expect(errors).toEqual([]);
});

test("D11, D32: 「얼굴형」, 「눈」 은 그 탭으로, 「체형」 은 체형 편집을 열고, 트윈 칸에 「메이크업」, 「헤어」, 새 트윈 버튼은 없다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openTwinCell(page);
  for (const name of ["메이크업", "헤어"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: /새 트윈/ })).toHaveCount(0);

  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  await expect(page).toHaveURL(/\/twin\/edit\?twin=harin&tab=face$/);
  const tabs = page.getByRole("tablist", { name: "꾸미기 항목" });
  // plan_UX3 S: 「트윈 꾸미기」 아래 탭에 「헤어」, 「메이크업」 이 「눈」 과 「체형」 사이에 생긴다.
  // plan_UX9 U4: 「눈」 뒤에 「코」, 「입」 탭이 생긴다.
  await expect(tabs.getByRole("tab")).toHaveText([
    "기본 모습",
    "얼굴형",
    "눈",
    "코",
    "입",
    "헤어",
    "메이크업",
    "체형",
  ]);
  await expect(tabs.getByRole("tab", { name: "얼굴형" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("slider", { name: "얼굴 폭" })).toBeVisible();
  for (const name of ["메이크업", "헤어"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: /새 트윈/ })).toHaveCount(0);
  await tabs.getByRole("tab", { name: "기본 모습" }).click();
  await expect(page.getByRole("radiogroup", { name: "기본 모습" })).toBeVisible();
  await expect(page.getByRole("button", { name: /새 트윈/ })).toHaveCount(0);
  await expect(page.getByText(/새 트윈/)).toHaveCount(0);

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await page.getByRole("button", { name: "눈", exact: true }).click();
  await expect(page).toHaveURL(/\/twin\/edit\?twin=harin&tab=eyes$/);
  await expect(
    page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name: "눈" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("slider", { name: "눈 크기" })).toBeVisible();

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await expect(page.getByRole("heading", { level: 1, name: "하린 체형" })).toBeVisible();
  await readyFigure(page, "twin-body-figure");
  await page.screenshot({ path: `${EVIDENCE}/D11-twin-body-open.png` });
  expect(errors).toEqual([]);
});

test("「트윈 꾸미기」: 「얼굴 폭」 을 밀면 서버 요청 없이 트윈이 바뀌고, 「되돌리기」, 「처음과 비교」, 나가기 시트, 「저장」 이 동작한다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const api = countApi(page);
  const cellBefore = await figureShot(page, await openTwinCell(page));
  await twinEditButton(page).click();
  await expect(page).toHaveURL("/twin/edit?twin=harin");
  await expect(page.getByRole("heading", { level: 1, name: "하린 꾸미기" })).toBeVisible();
  const figure = await readyFigure(page, "twin-edit-figure");
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);

  // 같은 상태를 두 번 찍어 그리기 잡음이 없는지 본 뒤, 밀고 나서 화소가 달라졌는지 본다(결정 39).
  const before = await figureShot(page, figure);
  expect((await figureShot(page, figure)).equals(before)).toBe(true);
  const requestsBefore = api.count;

  const slider = page.getByRole("slider", { name: "얼굴 폭" });
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  await dragSlider(page, slider, 1);
  await expect(slider).toHaveAttribute("aria-valuenow", "100");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100, 눈 크기 0,/);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(false);
  expect(api.count).toBe(requestsBefore);
  await page.screenshot({ path: `${EVIDENCE}/twin-edit-face-width-100.png` });

  // 막대 가운데 값은 「기본」, 양수는 「+100」 으로 보인다.
  await expect(slider.getByText("+100", { exact: true })).toBeVisible();

  // 「처음과 비교」 는 누르고 있는 동안만 처음 모습과 「처음 모습」 표시를 보이고, 손을 떼면 꾸민 모습이다.
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/twin-edit-compare.png` });
  await page.mouse.up();
  await expect(compare).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("처음 모습", { exact: true })).toHaveCount(0);
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 100,/);

  // 막대를 한 번 밀었으므로 되돌리기 한 번에 처음 값이고, 가운데 값은 「기본」 이다.
  const undoButton = page.getByRole("button", { name: "되돌리기" });
  await undoButton.click();
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  await expect(slider.getByText("기본", { exact: true })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);

  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 -1,/);

  // 손잡이를 눌렀다 떼기만 하면 값이 그대로라 「되돌리기」 목록에 쌓이지 않는다.
  // 그래서 「되돌리기」 한 번에 -1 을 민 앞 값인 0 으로 돌아간다.
  await dragSlider(page, slider, (-1 + 100) / 200);
  await expect(slider).toHaveAttribute("aria-valuenow", "-1");
  await undoButton.click();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(true);

  // 「눈」 탭의 「눈 크기」 를 +40 까지 민다(-5~5 막대의 두 칸 자리).
  await page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name: "눈" }).click();
  const eye = page.getByRole("slider", { name: "눈 크기" });
  await dragSlider(page, eye, (40 + 100) / 200);
  await expect(eye).toHaveAttribute("aria-valuenow", "40");
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 0, 눈 크기 40,/);
  // 눈은 그림에서 작아도 눈 크기를 밀면 화소가 달라져야 한다(결정 39).
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(false);
  expect(api.count).toBe(requestsBefore);

  // 저장하지 않고 「뒤로」 를 누르면 묻는다. 「계속 꾸미기」 는 시트만 닫는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  const leave = page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
  await expect(leave).toBeVisible();
  await expect(leave.getByText("바꾼 모습은 사라져요")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/twin-edit-leave-sheet.png` });
  await leave.getByRole("button", { name: "계속 꾸미기" }).click();
  await expect(leave).toHaveCount(0);
  await expect(page).toHaveURL("/twin/edit?twin=harin");

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");

  // 저장한 뒤에는 묻지 않고 나가고, 「트윈」 칸이 저장한 값으로 그린다. 새로고침해도 남는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  const cell = await readyFigure(page, "twin-cell-figure");
  await expect(cell).toHaveAttribute("aria-label", /^얼굴 폭 0, 눈 크기 40,/);
  await page.reload();
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute(
    "aria-label",
    /^얼굴 폭 0, 눈 크기 40,/,
  );
  // 「트윈」 칸도 처음 모습과 다르게 그린다.
  const cellAfter = await readyFigure(page, "twin-cell-figure");
  await expect.poll(async () => (await figureShot(page, cellAfter)).equals(cellBefore)).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/twin-cell-saved-eye-40.png` });
  expect(errors).toEqual([]);
});

test("「트윈 꾸미기」: 「나가기」 는 바꾼 값을 버리고, 다른 기본 모습을 누르면 「기본 모습은 바꿀 수 없어요」 가 뜬다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openTwinCell(page);
  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  const figure = await readyFigure(page, "twin-edit-figure");
  await dragSlider(page, page.getByRole("slider", { name: "얼굴 폭" }), 0);
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 -100,/);

  await page
    .getByRole("tablist", { name: "꾸미기 항목" })
    .getByRole("tab", { name: "기본 모습" })
    .click();
  const presets = page.getByRole("radiogroup", { name: "기본 모습" });
  await expect(presets.getByRole("radio")).toHaveCount(3);
  await expect(presets.getByRole("radio", { name: "하린" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await presets.getByRole("radio", { name: "유나" }).click();
  await expect(page.getByRole("alert")).toContainText("기본 모습은 바꿀 수 없어요");
  await expect(presets.getByRole("radio", { name: "하린" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.screenshot({ path: `${EVIDENCE}/twin-edit-base-locked.png` });

  // 「기본값으로」 는 얼굴 막대를 처음 값으로 돌리고, 「되돌리기」 로 다시 -100 이 된다.
  await page.getByRole("button", { name: "기본값으로" }).click();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(figure).toHaveAttribute("aria-label", /^얼굴 폭 -100,/);

  await page.getByRole("button", { name: "뒤로" }).click();
  const leave = page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
  await leave.getByRole("button", { name: "나가기" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute(
    "aria-label",
    DEFAULT_LABEL,
  );
  expect(errors).toEqual([]);
});

test("Y18, Y19: 트윈 칸 얼굴 목록에서 고른 트윈을 보고, 「대표로 설정」 을 눌러야 대표 트윈이 바뀐다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await openTwinCell(page);
  const list = page.getByRole("radiogroup", { name: "트윈 목록" });
  await expect(list.getByRole("radio")).toHaveCount(6);
  await expect(list.getByRole("radio", { name: "하린, 대표" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(list.getByText("대표", { exact: true })).toHaveCount(1);
  for (const name of ["얼굴형", "눈", "체형"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await page.screenshot({ path: "docs/plans/evidence/UX3/D/Y18-twin-cell-rep.png" });

  // 모아를 누르면 무대와 칩이 모아로 바뀌지만 대표는 하린 그대로다.
  await list.getByRole("radio", { name: "모아" }).click();
  await expect(list.getByRole("radio", { name: "모아" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("모아 162cm", { exact: true })).toBeVisible();
  await expect(list.getByRole("radio", { name: "하린, 대표" })).toBeVisible();
  await readyFigure(page, "twin-cell-figure");
  const setRep = page.getByRole("button", { name: "대표로 설정" });
  await expect(setRep).toBeVisible();
  await page.screenshot({ path: "docs/plans/evidence/UX3/D/Y18-twin-cell-other.png" });

  // 「트윈 꾸미기」 는 보고 있는 모아를 꾸민다.
  await twinEditButton(page).click();
  await expect(page).toHaveURL("/twin/edit?twin=moa");
  await expect(page.getByRole("heading", { level: 1, name: "모아 꾸미기" })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByText("모아 162cm", { exact: true })).toBeVisible();

  // 코디 무대는 아직 대표 하린이다. 보고 있는 트윈은 화면 상태라 칸을 떠났다 오면 대표 트윈을 본다.
  await fittingCell(page, "코디").click();
  await expect(page.getByRole("button", { name: "하린, 트윈 메뉴 열기" })).toBeVisible();
  await fittingCell(page, "트윈").click();
  await expect(page.getByText("하린 162cm", { exact: true })).toBeVisible();
  await list.getByRole("radio", { name: "모아" }).click();
  await expect(page.getByText("모아 162cm", { exact: true })).toBeVisible();

  await setRep.click();
  await expect(page.getByRole("alert")).toContainText("모아를 대표 트윈으로 설정했어요");
  await expect(list.getByRole("radio", { name: "모아, 대표" })).toBeVisible();
  await expect(page.getByRole("button", { name: "대표 트윈", exact: true })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.screenshot({ path: "docs/plans/evidence/UX3/D/Y19-twin-cell-set-rep.png" });
  await fittingCell(page, "코디").click();
  await expect(page.getByRole("button", { name: "모아, 트윈 메뉴 열기" })).toBeVisible();
  expect(errors).toEqual([]);
});
