import { inflateSync } from "node:zlib";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 로드맵 T9 DoD D13, D14, D15, D16 과 plan_T9 결정 29, 35, 37, 38, 39, 40, 와이어프레임 v31 체형 편집에서
// 가져온다. 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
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

const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

/** 캔버스가 처음 그린 뒤에 붙는 -ready 를 기다린다. wasm 이 오기 전의 기본 사진으로 찍지 않으려고다. */
async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function openBody(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await expect(page).toHaveURL("/fitting/twin");
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await expect(page.getByRole("heading", { level: 1, name: "하린 체형" })).toBeVisible();
  const figure = await readyFigure(page, "twin-body-figure");
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  return figure;
}

/**
 * 트윈 그림의 몸 자리만 찍는다. 위쪽 「처음 모습」 배지와 오른쪽 아래 「처음과 비교」 버튼이
 * 그림 위에 겹쳐 있어, 그 자리를 빼야 버튼 색이 바뀐 것을 트윈이 바뀐 것으로 읽지 않는다.
 */
async function figureShot(page: Page, figure: Locator): Promise<Buffer> {
  const rect = await figure.boundingBox();
  if (!rect) throw new Error("트윈 그림이 화면에 그려지지 않았어요");
  return page.screenshot({
    clip: {
      x: rect.x + rect.width * 0.1,
      y: rect.y + 44,
      width: rect.width * 0.8,
      height: rect.height * 0.75 - 44,
    },
  });
}

/** 꺼질 때까지 누른다. 꺼진 버튼은 누르지 않고(force 금지), 상한을 넘기면 실패다. */
async function pressUntilDisabled(button: Locator, limit = 20): Promise<number> {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await button.isDisabled()) return presses;
    await button.click();
  }
  await expect(button).toBeDisabled();
  return limit;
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

/** 무대 손잡이 가운데를 잡고 dx, dy 만큼 끈다. */
async function dragGrip(page: Page, grip: Locator, dx: number, dy: number) {
  const rect = await grip.boundingBox();
  if (!rect) throw new Error("손잡이가 화면에 그려지지 않았어요");
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}

test("D13, Y20: 「체형 고르기」 칩을 누르면 무대 트윈 체형이 바뀌고, 「처음과 비교」 를 누르고 있는 동안만 처음 체형이 보인다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const api = countApi(page);
  const figure = await openBody(page);
  const requestsBefore = api.count;

  const chips = page.getByRole("radiogroup", { name: "체형 고르기" });
  await expect(chips.getByRole("radio")).toHaveText([
    "처음 체형",
    "가는 체형",
    "보통",
    "곡선 체형",
    "탄탄한 체형",
    "여유 있는 체형",
  ]);
  await expect(chips.getByRole("radio", { name: "처음 체형" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // 같은 상태를 두 번 찍어 그리기 잡음이 없는지 본 뒤, 칩을 누르고 화소가 달라졌는지 본다(결정 39).
  const before = await figureShot(page, figure);
  expect((await figureShot(page, figure)).equals(before)).toBe(true);
  await chips.getByRole("radio", { name: "곡선 체형" }).click();
  await expect(chips.getByRole("radio", { name: "곡선 체형" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(figure).toHaveAttribute(
    "aria-label",
    "얼굴 폭 0, 눈 크기 0, 곡선 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm",
  );
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(false);
  await page.screenshot({ path: `${EVIDENCE}/D13-body-curvy.png` });

  // 「처음과 비교」 를 누르고 있는 동안만 처음 체형과 「처음 모습」 표시가 보이고, 손을 떼면 곡선 체형이다.
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/D13-body-compare.png` });
  await page.mouse.up();
  await expect(compare).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("처음 모습", { exact: true })).toHaveCount(0);
  await expect(figure).toHaveAttribute("aria-label", /곡선 체형/);
  // 칩을 고르는 동안 서버를 부르지 않는다.
  expect(api.count).toBe(requestsBefore);

  // 「되돌리기」 한 번에 칩을 고르기 전으로 돌아간다.
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(true);
  expect(errors).toEqual([]);
});

test("D14: 「어깨 폭」 막대를 오른쪽 끝까지 밀면 서버 요청 없이 무대 트윈 어깨 폭이 바뀌고, 「−」, 「+」 는 10 씩 민다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const api = countApi(page);
  const figure = await openBody(page);
  const before = await figureShot(page, figure);
  expect((await figureShot(page, figure)).equals(before)).toBe(true);
  const requestsBefore = api.count;

  const slider = page.getByRole("slider", { name: "어깨 폭" });
  await expect(slider).toHaveAttribute("aria-valuenow", "0");
  await dragSlider(page, slider, 1);
  await expect(slider).toHaveAttribute("aria-valuenow", "100");
  await expect(figure).toHaveAttribute("aria-label", /, 어깨 폭 100, /);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(false);
  expect(api.count).toBe(requestsBefore);
  await page.screenshot({ path: `${EVIDENCE}/D14-body-shoulder-100.png` });

  // 끝값 100 에서는 「어깨 폭 늘리기」 가 꺼지고, 「어깨 폭 줄이기」 는 10 씩 줄인다.
  await expect(page.getByRole("button", { name: "어깨 폭 늘리기" })).toBeDisabled();
  await page.getByRole("button", { name: "어깨 폭 줄이기" }).click();
  await expect(slider).toHaveAttribute("aria-valuenow", "90");
  await expect(figure).toHaveAttribute("aria-label", /, 어깨 폭 90, /);
  expect(errors).toEqual([]);
});

test("D15: 「직접 늘려 맞추기」 의 「−」, 「+」 와 무대 손잡이로 트윈을 늘리고 줄이며, 좌우 85~115%, 위아래 90~108% 를 넘지 않는다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const figure = await openBody(page);
  const before = await figureShot(page, figure);
  expect((await figureShot(page, figure)).equals(before)).toBe(true);

  const wider = page.getByRole("button", { name: "좌우 늘리기" });
  const narrower = page.getByRole("button", { name: "좌우 줄이기" });
  const taller = page.getByRole("button", { name: "위아래 늘리기" });
  const shorter = page.getByRole("button", { name: "위아래 줄이기" });

  // 좌우 「+」 한 번: 라벨의 「좌우 N%」 와 캔버스 화소가 바뀐다.
  await wider.click();
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 102%, 위아래 100%, 키 162cm$/);
  await expect.poll(async () => (await figureShot(page, figure)).equals(before)).toBe(false);

  await pressUntilDisabled(wider);
  await expect(wider).toBeDisabled();
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 115%, /);
  await expect(page.getByText("115%", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D15-body-stretch-x-115.png` });

  await pressUntilDisabled(narrower);
  await expect(narrower).toBeDisabled();
  await expect(wider).toBeEnabled();
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 85%, /);
  await expect(page.getByText("85%", { exact: true })).toBeVisible();

  const beforeY = await figureShot(page, figure);
  await pressUntilDisabled(taller);
  await expect(taller).toBeDisabled();
  await expect(figure).toHaveAttribute("aria-label", /, 위아래 108%, 키 162cm$/);
  await expect(page.getByText("108%", { exact: true })).toBeVisible();
  await expect.poll(async () => (await figureShot(page, figure)).equals(beforeY)).toBe(false);

  await pressUntilDisabled(shorter);
  await expect(shorter).toBeDisabled();
  await expect(figure).toHaveAttribute("aria-label", /, 위아래 90%, 키 162cm$/);
  await expect(page.getByText("90%", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D15-body-stretch-85-90.png` });

  // 「트윈 위에 손잡이 보이기」: 손잡이 셋이 무대에 뜬다. 오른쪽 손잡이를 끌면 좌우 값이 바뀌고,
  // 아무리 멀리 끌어도 115% 를 넘지 않는다.
  await page.getByRole("button", { name: "트윈 위에 손잡이 보이기" }).click();
  await expect(page.getByRole("button", { name: "손잡이 숨기기" })).toBeVisible();
  const right = page.getByRole("slider", { name: "좌우로 늘리거나 줄이기, 오른쪽 손잡이" });
  const top = page.getByRole("slider", { name: "위아래로 늘리거나 줄이기" });
  await expect(page.getByRole("slider", { name: /좌우로 늘리거나 줄이기/ })).toHaveCount(2);
  await expect(top).toBeVisible();
  await expect(right).toHaveAttribute("aria-valuenow", "85");
  await page.screenshot({ path: `${EVIDENCE}/D15-body-handles.png` });

  await dragGrip(page, right, 12, 0);
  const afterSmallDrag = Number(await right.getAttribute("aria-valuenow"));
  expect(afterSmallDrag).toBeGreaterThan(85);
  expect(afterSmallDrag).toBeLessThanOrEqual(115);
  await expect(figure).toHaveAttribute("aria-label", new RegExp(`, 좌우 ${afterSmallDrag}%, `));

  await dragGrip(page, right, 150, 0);
  await expect(right).toHaveAttribute("aria-valuenow", "115");
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 115%, /);

  // 위 손잡이를 위로 멀리 끌어도 108% 를 넘지 않는다.
  await dragGrip(page, top, 0, -200);
  await expect(top).toHaveAttribute("aria-valuenow", "108");
  await expect(figure).toHaveAttribute("aria-label", /, 위아래 108%, 키 162cm$/);
  await page.screenshot({ path: `${EVIDENCE}/D15-body-handles-dragged.png` });
  expect(errors).toEqual([]);
});

test("D16: 「저장」 을 누르면 알림이 뜨고, 「트윈」 칸과 「코디」 무대가 같은 체형이며 홈 무대 사진은 그대로다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  // 웹의 Image 는 접근 이름을 단 div 와 같은 이름의 img 둘로 그린다. 그림 주소는 img 의 src 다.
  const homeStage = page.getByRole("img", { name: "하린 기본 코디" }).locator("img");
  await expect(homeStage).toBeAttached();
  const homeSource = () => homeStage.getAttribute("src");
  const homeBefore = await homeSource();
  expect(homeBefore).toBeTruthy();

  const figure = await openBody(page);
  const wider = page.getByRole("button", { name: "어깨 폭 늘리기" });
  for (let i = 0; i < 3; i += 1) await wider.click();
  await page.getByRole("button", { name: "좌우 늘리기" }).click();
  await page.getByRole("button", { name: "좌우 늘리기" }).click();
  const expected = "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 30, 좌우 104%, 위아래 100%, 키 162cm";
  await expect(figure).toHaveAttribute("aria-label", expected);

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "체형을 저장했어요. 옷 핏 미리보기에 바로 써요",
  );
  await page.screenshot({ path: `${EVIDENCE}/D16-body-saved-toast.png` });

  // 「저장」 은 앞 화면 「트윈」 칸으로 돌아가고, 그 그림이 저장한 체형이다.
  await expect(page).toHaveURL("/fitting/twin");
  const cell = await readyFigure(page, "twin-cell-figure");
  await expect(cell).toHaveAttribute("aria-label", expected);

  // 「코디」 무대는 착장 사진 대신 같은 체형의 꾸민 트윈에 옷을 겹친다(결정 35).
  await fittingCell(page, "코디").click();
  const stage = await readyFigure(page, "coordi-stage-figure");
  await expect(stage).toHaveAttribute("aria-label", expected);
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" })).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D16-coordi-stage-same-body.png` });

  // 새로고침해도 기기 표의 새 판으로 같은 체형을 그린다.
  await page.reload();
  await expect(await readyFigure(page, "coordi-stage-figure")).toHaveAttribute(
    "aria-label",
    expected,
  );

  await page.getByRole("tab", { name: "홈" }).click();
  await expect(page.getByRole("img", { name: "하린 기본 코디" }).first()).toBeVisible();
  expect(await homeSource()).toBe(homeBefore);
  await page.screenshot({ path: `${EVIDENCE}/D16-home-stage-unchanged.png` });
  expect(errors).toEqual([]);
});

test("결정 38: 체형 칩 여섯과 막대 끝값 넷으로 체형 그림 10장을 남긴다", async ({ page }) => {
  const errors = watchErrors(page);
  const figure = await openBody(page);
  const shot = async (name: string) => {
    const rect = await figure.boundingBox();
    if (!rect) throw new Error("트윈 그림이 화면에 그려지지 않았어요");
    await page.screenshot({ path: `${EVIDENCE}/body-10/${name}.png`, clip: rect });
  };
  const chips = page.getByRole("radiogroup", { name: "체형 고르기" });
  const names: readonly [string, string][] = [
    ["처음 체형", "01-original"],
    ["가는 체형", "02-slim"],
    ["보통", "03-regular"],
    ["곡선 체형", "04-curvy"],
    ["탄탄한 체형", "05-athletic"],
    ["여유 있는 체형", "06-relaxed"],
  ];
  for (const [name, file] of names) {
    await chips.getByRole("radio", { name }).click();
    await expect(figure).toHaveAttribute("aria-label", new RegExp(`, ${name}, `));
    await shot(file);
  }
  await chips.getByRole("radio", { name: "처음 체형" }).click();
  const slider = page.getByRole("slider", { name: "어깨 폭" });
  await dragSlider(page, slider, 0);
  await expect(figure).toHaveAttribute("aria-label", /, 어깨 폭 -100, /);
  await shot("07-shoulder-minus-100");
  await dragSlider(page, slider, 1);
  await expect(figure).toHaveAttribute("aria-label", /, 어깨 폭 100, /);
  await shot("08-shoulder-plus-100");
  await dragSlider(page, slider, 0.5);
  await expect(figure).toHaveAttribute("aria-label", /, 어깨 폭 0, /);
  await pressUntilDisabled(page.getByRole("button", { name: "좌우 줄이기" }));
  await pressUntilDisabled(page.getByRole("button", { name: "위아래 줄이기" }));
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 85%, 위아래 90%, 키 162cm$/);
  await shot("09-stretch-85-90");
  await pressUntilDisabled(page.getByRole("button", { name: "좌우 늘리기" }), 30);
  await pressUntilDisabled(page.getByRole("button", { name: "위아래 늘리기" }));
  await expect(figure).toHaveAttribute("aria-label", /, 좌우 115%, 위아래 108%, 키 162cm$/);
  await shot("10-stretch-115-108");
  expect(errors).toEqual([]);
});

interface Pixels {
  width: number;
  height: number;
  /** 화소마다 RGBA 네 바이트 */
  rgba: Uint8Array;
}

/** Playwright 스크린숏(8비트 RGB 나 RGBA, 비월 없음 PNG)을 화소 배열로 푼다. */
function decodePng(png: Buffer): Pixels {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const chunks: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const colorType = body[9];
      if (body[8] !== 8 || body[12] !== 0 || (colorType !== 2 && colorType !== 6)) {
        throw new Error("8비트 RGB, RGBA 가 아닌 PNG 는 풀지 못해요");
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      chunks.push(body);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i += 1) {
      const value = raw[y * (stride + 1) + 1 + i] ?? 0;
      const left = i >= channels ? (rows[y * stride + i - channels] ?? 0) : 0;
      const up = y > 0 ? (rows[(y - 1) * stride + i] ?? 0) : 0;
      const upLeft = y > 0 && i >= channels ? (rows[(y - 1) * stride + i - channels] ?? 0) : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predictor = toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
      }
      rows[y * stride + i] = (value + predictor) & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      for (let c = 0; c < 4; c += 1) {
        rgba[(y * width + x) * 4 + c] =
          c < channels ? (rows[y * stride + x * channels + c] ?? 0) : 255;
      }
    }
  }
  return { width, height, rgba };
}

/**
 * 트윈 그림 상자 아래 끝에서 머리(옷을 겹쳤으면 모자) 맨 위까지의 높이(px).
 * 상자 가운데 세로 띠에서 맨 위 바탕색과 다른 첫 줄을 찾는다. 양옆 이름표와 버튼은 띠 밖에 있다.
 */
async function figureTopHeight(figure: Locator): Promise<number> {
  const { width, height, rgba } = decodePng(await figure.screenshot());
  const channel = (x: number, y: number, c: number) => rgba[(y * width + x) * 4 + c] ?? 0;
  const middle = Math.floor(width / 2);
  const differs = (x: number, y: number) =>
    [0, 1, 2].reduce((sum, c) => sum + Math.abs(channel(x, y, c) - channel(middle, 2, c)), 0) > 48;
  for (let y = 3; y < height; y += 1) {
    for (let x = Math.floor(width * 0.35); x < width * 0.65; x += 1) {
      if (differs(x, y)) return height - y;
    }
  }
  throw new Error("트윈 그림에서 머리를 찾지 못했어요");
}

/** 그리기가 멈출 때까지 잰다. 막대 값이 바뀐 직후의 앞 그림을 재지 않으려고 두 번 연속 같은 값을 받는다. */
async function steadyTopHeight(page: Page, figure: Locator): Promise<number> {
  let last = -1;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const now = await figureTopHeight(figure);
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(300);
  }
  throw new Error("트윈 그림 크기가 멈추지 않았어요");
}

/** 체형 편집 「치수로 맞추기」 키 칸에 글자를 넣고 저장해 「트윈」 칸과 「코디」 무대의 머리 높이를 잰다. */
async function saveHeightAndMeasure(
  page: Page,
  figure: Locator,
  text: string,
  label: string,
  evidence: string,
): Promise<{ cell: number; stage: number; cellBox: number; stageBox: number }> {
  await page.getByRole("textbox", { name: "키", exact: true }).fill(text);
  await expect(figure).toHaveAttribute("aria-label", label);
  await expect(page.getByText(`키 ${text}cm`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "체형을 저장했어요. 옷 핏 미리보기에 바로 써요",
  );
  await expect(page).toHaveURL("/fitting/twin");
  const cellFigure = await readyFigure(page, "twin-cell-figure");
  await expect(cellFigure).toHaveAttribute("aria-label", label);
  await expect(page.getByText(`하린 ${text}cm`, { exact: true })).toBeVisible();
  const cell = await steadyTopHeight(page, cellFigure);
  const cellBox = (await cellFigure.boundingBox())?.height ?? 0;
  await page.screenshot({ path: `${EVIDENCE}/${evidence}-twin-cell.png` });

  await fittingCell(page, "코디").click();
  const stageFigure = await readyFigure(page, "coordi-stage-figure");
  await expect(stageFigure).toHaveAttribute("aria-label", label);
  // 처음 값 장면(사진)과 같은 상자로 재려고 무대 상자 전체를 잰다.
  const stageBoxLocator = page.getByTestId("coordi-stage-box");
  const stage = await steadyTopHeight(page, stageBoxLocator);
  const stageBox = (await stageBoxLocator.boundingBox())?.height ?? 0;
  await page.screenshot({ path: `${EVIDENCE}/${evidence}-coordi-stage.png` });
  return { cell, stage, cellBox, stageBox };
}

test("치수로 맞추기: 키를 넣고 저장하면 「트윈」 칸과 「코디」 무대의 트윈이 같은 배율로 커지고, 홈 무대 사진은 그대로다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  const homeStage = page.getByRole("img", { name: "하린 기본 코디" }).locator("img");
  await expect(homeStage).toBeAttached();
  const homeBefore = await homeStage.getAttribute("src");
  expect(homeBefore).toBeTruthy();

  // 처음 키 162cm 는 「코디」 무대가 꾸민 트윈 대신 트윈 기본 사진을 그리고 옷 그림을 겹친다. 키 칸이 생기기 전과 같게
  // 사진을 무대 상자에 꽉 맞춰야 한다(가로 가운데, 세로 가운데, 비율 그대로). 작게 그리면 사진 바탕이 네모로 드러난다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "코디").click();
  const defaultStage = page.getByTestId("coordi-stage-box");
  // 웹에서는 사진 자리 상자와 그 안의 img 가 같은 이름이다. 바깥 상자가 사진을 그리는 자리다.
  const lookPhoto = defaultStage.getByRole("img", { name: "트윈 기본 사진" }).first();
  await expect(lookPhoto).toBeVisible();
  // 무대 상자 크기를 잰 뒤에 사진 자리가 정해진다. 자리가 잡힐 때까지 같은 단언을 다시 잰다.
  await expect(async () => {
    const stageRect = await defaultStage.boundingBox();
    const photoRect = await lookPhoto.boundingBox();
    if (!stageRect || !photoRect) throw new Error("「코디」 무대가 그려지지 않았어요");
    // 하린 사진은 900 × 1205 다(assets/twins/harin/landmarks.json).
    const photoAspect = 900 / 1205;
    const fitWidth = Math.min(stageRect.width, stageRect.height * photoAspect);
    expect(Math.abs(photoRect.width - fitWidth)).toBeLessThan(1);
    expect(Math.abs(photoRect.height - fitWidth / photoAspect)).toBeLessThan(1);
    expect(Math.abs(photoRect.x - (stageRect.x + (stageRect.width - fitWidth) / 2))).toBeLessThan(
      1,
    );
    expect(
      Math.abs(photoRect.y - (stageRect.y + (stageRect.height - fitWidth / photoAspect) / 2)),
    ).toBeLessThan(1);
  }).toPass({ timeout: 15_000 });
  let stage162 = 0;
  await expect(async () => {
    stage162 = await steadyTopHeight(page, defaultStage);
  }).toPass({ timeout: 15_000 });
  await page.screenshot({ path: `${EVIDENCE}/M-height-162-coordi-stage.png` });
  await fittingCell(page, "트윈").click();
  await expect(page.getByText("하린 162cm", { exact: true })).toBeVisible();
  const cell162 = await steadyTopHeight(page, await readyFigure(page, "twin-cell-figure"));

  const label = (height: number) =>
    `얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 ${height}cm`;
  let figure = await openBody(page);
  await expect(page.getByText("치수로 맞추기", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "키", exact: true })).toHaveValue("162");
  const short = await saveHeightAndMeasure(page, figure, "145", label(145), "M-height-145");

  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  figure = await readyFigure(page, "twin-body-figure");
  await expect(figure).toHaveAttribute("aria-label", label(145));
  await expect(page.getByRole("textbox", { name: "키", exact: true })).toHaveValue("145");
  await expect(page.getByRole("button", { name: "키 줄이기" })).toBeDisabled();
  await page.getByRole("textbox", { name: "키", exact: true }).fill("185");
  await expect(page.getByRole("button", { name: "키 늘리기" })).toBeDisabled();
  await page.screenshot({ path: `${EVIDENCE}/M-body-height-185.png` });
  const tall = await saveHeightAndMeasure(page, figure, "185", label(185), "M-height-185");

  // 와이어프레임 v31 배율 1 + (키 - 162) / 162 × 0.9 를 처음 키 162cm 를 1 로 두고 곱한다.
  // 큰 키는 처음 키에 위아래 108% 를 건 높이(1.08)에서 자른다. 상자 위쪽 여백이 그만큼이라 머리가 잘리지 않는다.
  const scale = (height: number) => Math.min(1 + ((height - 162) / 162) * 0.9, 1.08);
  const expectedRatio = scale(185) / scale(145);
  const cellRatio = tall.cell / short.cell;
  const stageRatio = tall.stage / short.stage;
  expect(cellRatio).toBeGreaterThan(expectedRatio - 0.03);
  expect(cellRatio).toBeLessThan(expectedRatio + 0.03);
  expect(stageRatio).toBeGreaterThan(expectedRatio - 0.03);
  expect(stageRatio).toBeLessThan(expectedRatio + 0.03);
  expect(Math.abs(cellRatio - stageRatio)).toBeLessThan(0.03);

  // 185cm 도 머리(무대에서는 겹친 모자) 위에 무대 바탕이 남는다. 머리가 상자 위 끝에서 잘리면
  // 재기 시작하는 넷째 줄부터 바탕색이 아니어서 높이가 상자 높이 - 3 이 된다.
  expect(tall.cell).toBeLessThan(tall.cellBox - 3);
  expect(tall.stage).toBeLessThan(tall.stageBox - 3);

  // 「트윈」 칸은 처음 키 162cm 도 같은 규칙이라 145 < 162 < 185 순이고 162cm 대비 공식 배율이다.
  const defaultRatio = scale(162) / scale(145);
  expect(cell162).toBeGreaterThan(short.cell);
  expect(cell162).toBeLessThan(tall.cell);
  expect(cell162 / short.cell).toBeGreaterThan(defaultRatio - 0.03);
  expect(cell162 / short.cell).toBeLessThan(defaultRatio + 0.03);
  expect(tall.cell / cell162).toBeGreaterThan(scale(185) - 0.03);
  expect(tall.cell / cell162).toBeLessThan(scale(185) + 0.03);
  // 「코디」 무대의 처음 키는 위에서 본 대로 사진을 상자에 꽉 맞춘 그대로라 145cm 트윈보다 크다.
  expect(stage162).toBeGreaterThan(short.stage);

  await page.getByRole("tab", { name: "홈" }).click();
  await expect(page.getByRole("img", { name: "하린 기본 코디" }).first()).toBeVisible();
  expect(await homeStage.getAttribute("src")).toBe(homeBefore);
  expect(errors).toEqual([]);
});

test("치수로 맞추기: 145~185cm 밖의 키나 숫자가 아닌 글자는 안내를 띄우고 저장하지 않는다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const figure = await openBody(page);
  const input = page.getByRole("textbox", { name: "키", exact: true });
  const guideText = "키는 145~185cm 사이 숫자로 넣어 주세요";
  // 안내 글은 키 칸의 설명으로 붙는다. 같은 글의 알림과 섞이지 않게 칸의 설명으로 본다.
  const guide = page
    .getByText(guideText, { exact: true })
    .and(page.locator(":not([role=alert] *)"));
  const save = page.getByRole("button", { name: "저장", exact: true });

  for (const bad of ["200", "140", "186"]) {
    await input.fill(bad);
    await expect(guide).toBeVisible();
    await expect(input).toHaveAccessibleDescription(guideText);
    await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
    await save.click();
    await expect(page.getByRole("alert")).toContainText(guideText);
    await expect(page).toHaveURL("/twin/body?twin=harin");
  }
  await page.screenshot({ path: `${EVIDENCE}/M-height-out-of-range.png` });

  // 숫자가 아닌 글자는 칸에 들어가지 않고, 비운 칸은 저장하지 않는다.
  await input.fill("");
  await input.pressSequentially("1a7");
  await expect(input).toHaveValue("17");
  await save.click();
  await expect(guide).toBeVisible();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await input.fill("");
  await save.click();
  await expect(guide).toBeVisible();
  await expect(page).toHaveURL("/twin/body?twin=harin");

  // 저장하지 않고 나가면 「트윈」 칸은 처음 키 그대로다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute(
    "aria-label",
    DEFAULT_LABEL,
  );
  expect(errors).toEqual([]);
});
