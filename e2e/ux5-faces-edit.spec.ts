import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { saveLooks, signInWithGold } from "./server-looks";

// 기대값은 plan_UX5 V1, V3, V4 에서 가져온다. 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX5/F";
const W11_EVIDENCE = "docs/plans/evidence/UX6/D";
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";
const TWINS = ["yuna", "harin", "serin", "moa", "lulu", "noel"] as const;
type TwinKey = (typeof TWINS)[number];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

interface Marks {
  image: { width: number; height: number };
  face: number[][];
}

/** 트윈 기본 머리 칸의 얼굴 점. 시험이 앱 계산과 따로 얼굴 폭과 눈 자리를 구한다 */
function marksOf(twin: TwinKey): Marks {
  return JSON.parse(
    readFileSync(`apps/mobile/assets/twins/${twin}/landmarks.json`, "utf8"),
  ) as Marks;
}

interface Placed {
  size: number;
  /** 원 지름 대비 눈 가운데 가로, 세로 자리와 얼굴 폭 */
  eyeX: number;
  eyeY: number;
  faceWidth: number;
}

/** 얼굴 원과 그 안 사진의 화면 좌표로, 원 안에서 눈 가운데와 얼굴 폭이 어디에 오는지 잰다 */
async function placed(circle: Locator, image: Locator, twin: TwinKey): Promise<Placed> {
  await expect(image).toBeVisible();
  // 시트가 올라오는 중에 재면 원과 사진이 다른 순간의 자리라, 두 번 잰 값이 같아질 때까지 다시 잰다.
  const read = async () => ({ box: await circle.boundingBox(), photo: await image.boundingBox() });
  let { box, photo } = await read();
  for (let tries = 0; tries < 20; tries += 1) {
    const next = await read();
    const same = JSON.stringify(next) === JSON.stringify({ box, photo });
    ({ box, photo } = next);
    if (same) break;
  }
  if (!box || !photo) throw new Error("얼굴 원이 그려지지 않았어요");
  const marks = marksOf(twin);
  const xs = marks.face.map((point) => point[0] ?? 0);
  const eye = [33, 133, 362, 263].map((index) => marks.face[index] ?? [0, 0]);
  const eyeX = eye.reduce((sum, point) => sum + (point[0] ?? 0), 0) / eye.length;
  const eyeY = eye.reduce((sum, point) => sum + (point[1] ?? 0), 0) / eye.length;
  const size = box.width;
  return {
    size,
    eyeX: (photo.x + eyeX * photo.width - box.x) / size,
    eyeY: (photo.y + eyeY * photo.height - box.y) / size,
    faceWidth: ((Math.max(...xs) - Math.min(...xs)) * photo.width) / size,
  };
}

/** 여섯 트윈 원의 얼굴 폭과 눈 자리가 원 지름의 1% 안에서 같고, 눈이 원 가로 가운데에 온다 */
function expectSameCrop(list: Placed[]) {
  const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
  expect(spread(list.map((item) => item.faceWidth))).toBeLessThan(0.01);
  expect(spread(list.map((item) => item.eyeY))).toBeLessThan(0.01);
  for (const item of list) {
    expect(Math.abs(item.eyeX - 0.5)).toBeLessThan(0.01);
    // 얼굴이 원을 넘치거나 머리 장식 때문에 작아지지 않는다: 얼굴 폭은 원의 40~55%, 눈은 원 위쪽 절반 안.
    expect(item.faceWidth).toBeGreaterThan(0.4);
    expect(item.faceWidth).toBeLessThan(0.55);
    expect(item.eyeY).toBeGreaterThan(0.35);
    expect(item.eyeY).toBeLessThan(0.55);
  }
}

async function sixFaces(scope: Locator): Promise<Placed[]> {
  const list: Placed[] = [];
  for (const twin of TWINS) {
    list.push(
      await placed(
        scope.getByTestId(`twin-face-${twin}`),
        scope.getByTestId(`twin-face-${twin}-image`),
        twin,
      ),
    );
  }
  return list;
}

const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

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

async function holdCompare(page: Page) {
  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
}

test("V1: 「트윈 바꾸기」, 「내 트윈」, 트윈 칸 목록, 마이, 설정의 얼굴 원이 여섯 트윈 모두 얼굴 점 기준으로 같은 크기와 자리로 잘린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });

  // 홈 무대 「트윈 바꾸기」 시트
  await page.goto("/");
  await page
    .getByRole("button", { name: "트윈 바꾸기" })
    .and(page.locator(":not([inert] *)"))
    .click();
  const switchSheet = page.getByRole("radiogroup", { name: "트윈" });
  expectSameCrop(await sixFaces(switchSheet));
  await page.screenshot({ path: `${EVIDENCE}/v1-web-switch-sheet.png` });
  // 홈 무대 왼쪽 위 얼굴 원(48 테두리 안 46)도 같은 자리다.
  const stageList = [
    await placed(
      page.getByTestId("stage-twin-face").getByTestId("twin-face-harin"),
      page.getByTestId("stage-twin-face").getByTestId("twin-face-harin-image"),
      "harin",
    ),
  ];
  await page.getByRole("button", { name: "닫기" }).last().click();

  // 코디 칸 「내 트윈」 시트
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "하린, 트윈 메뉴 열기" }).click();
  const mySheet = page.getByRole("dialog", { name: "내 트윈" });
  expectSameCrop(await sixFaces(mySheet));
  await page.screenshot({ path: `${EVIDENCE}/v1-web-my-twin-sheet.png` });
  await mySheet.getByRole("button", { name: "닫기" }).click();

  // 트윈 칸 얼굴 목록
  await fittingCell(page, "트윈").click();
  await expect(page).toHaveURL("/fitting/twin");
  const cellList = page.getByRole("radiogroup", { name: "트윈 목록" });
  expectSameCrop(await sixFaces(cellList));
  await page.screenshot({ path: `${EVIDENCE}/v1-web-twin-cell-list.png` });

  // 마이 프로필 얼굴(64)과 설정 프로필 카드 얼굴(40)
  await page.getByRole("tab", { name: "마이" }).click();
  const my = page.getByTestId("my-twin-face");
  stageList.push(
    await placed(
      my.getByTestId("twin-face-harin"),
      my.getByTestId("twin-face-harin-image"),
      "harin",
    ),
  );
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page).toHaveURL("/settings");
  const settings = page.getByTestId("settings-twin-face");
  stageList.push(
    await placed(
      settings.getByTestId("twin-face-harin"),
      settings.getByTestId("settings-twin-face-image"),
      "harin",
    ),
  );
  await page.screenshot({ path: `${EVIDENCE}/v1-web-settings.png` });

  // 크기가 다른 원(46, 64, 40)도 시트 원과 같은 비율이다.
  expectSameCrop(stageList);
  expect(stageList.map((item) => Math.round(item.size))).toEqual([46, 64, 40]);
  expect(errors).toEqual([]);
});

test("V3, V4: 꾸미던 모습이 저장 전에도 체형 화면으로 이어지고 돌아와도 남으며, 두 화면 「처음과 비교」 는 마지막으로 저장한 모습이다(UX6 W11)", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });

  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  await page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"))
    .click();
  await expect(page).toHaveURL(/\/twin\/edit/);
  const edit = await readyFigure(page, "twin-edit-figure");
  await expect(edit).toHaveAttribute("aria-label", DEFAULT_LABEL);

  // 저장하지 않고 얼굴 폭을 오른쪽 끝까지 밀고 헤어를 바꾼다.
  await editTab(page, "얼굴형").click();
  await dragSlider(page, page.getByRole("slider", { name: "얼굴 폭" }), 1);
  await editTab(page, "헤어").click();
  await page
    .getByRole("radiogroup", { name: "헤어" })
    .getByRole("radio", { name: "일자 앞머리" })
    .click();
  const styled =
    "얼굴 폭 100, 눈 크기 0, 헤어 일자 앞머리, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";
  await expect(edit).toHaveAttribute("aria-label", styled);

  // 「체형」 으로 가면 체형 화면 무대가 꾸미던 모습이다. 체형 칸은 바뀌지 않아 「저장」 은 꺼져 있다.
  await editTab(page, "체형").click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  const body = await readyFigure(page, "twin-body-figure");
  await expect(body).toHaveAttribute("aria-label", styled);
  const bodySave = page.getByRole("button", { name: "저장", exact: true });
  await expect(bodySave).toHaveCSS("background-color", "rgb(231, 230, 227)");
  await page.screenshot({ path: `${EVIDENCE}/v3-web-body-keeps-edit-draft.png` });
  // 꺼진 「저장」 을 누르면 「바뀐 것이 없어요」 만 뜨고 저장하지 않아 체형 화면에 남는다.
  await bodySave.click();
  await expect(page.getByRole("alert")).toContainText("바뀐 것이 없어요");
  await expect(page).toHaveURL("/twin/body?twin=harin");

  // 체형, 어깨 폭, 키, 늘리기를 모두 바꾼다.
  await page
    .getByRole("radiogroup", { name: "체형 고르기" })
    .getByRole("radio", { name: "곡선 체형" })
    .click();
  await page.getByRole("button", { name: "어깨 폭 늘리기" }).click();
  await page.getByRole("button", { name: "키 늘리기" }).click();
  await page.getByRole("button", { name: "좌우 늘리기" }).click();
  await page.getByRole("button", { name: "위아래 늘리기" }).click();
  const changed =
    "얼굴 폭 100, 눈 크기 0, 헤어 일자 앞머리, 곡선 체형, 어깨 폭 10, 좌우 102%, 위아래 102%, 키 163cm";
  await expect(body).toHaveAttribute("aria-label", changed);

  // 체형 화면 「처음과 비교」: 누르는 동안 마지막으로 저장한 모습이다. 아직 아무것도 저장하지 않아 처음 값이다.
  await holdCompare(page);
  await expect(body).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await expect(page.getByText("키 162cm", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/v4-web-body-compare.png` });
  await page.mouse.up();
  await expect(body).toHaveAttribute("aria-label", changed);

  // 체형을 저장하면 꾸미기로 돌아오고, 꾸미던 얼굴 폭과 헤어가 그대로 남은 채 새 체형이다.
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page).toHaveURL(/\/twin\/edit/);
  await expect(edit).toHaveAttribute("aria-label", changed);
  await page.screenshot({ path: `${EVIDENCE}/v3-web-back-to-edit.png` });

  // 꾸미기 화면 「처음과 비교」 는 방금 저장한 체형에, 저장하지 않은 얼굴은 저장 전 값인 모습이다.
  const savedOnly = "얼굴 폭 0, 눈 크기 0, 곡선 체형, 어깨 폭 10, 좌우 102%, 위아래 102%, 키 163cm";
  await holdCompare(page);
  await expect(edit).toHaveAttribute("aria-label", savedOnly);
  await page.screenshot({ path: `${EVIDENCE}/v4-web-edit-compare.png` });
  await page.mouse.up();
  await expect(edit).toHaveAttribute("aria-label", changed);

  // 체형 화면에서 저장하지 않고 「‹」 로 돌아와도 꾸미던 값은 남는다.
  await editTab(page, "체형").click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await expect(await readyFigure(page, "twin-body-figure")).toHaveAttribute("aria-label", changed);
  await page.getByRole("button", { name: "뒤로" }).and(page.locator(":not([inert] *)")).click();
  await expect(page).toHaveURL(/\/twin\/edit/);
  await expect(edit).toHaveAttribute("aria-label", changed);

  // 꾸미기를 「나가기」 로 저장하지 않고 나가 다시 열면, 체형 저장은 체형 칸만 적어 얼굴 폭 0, 처음 헤어다.
  await page.getByRole("button", { name: "뒤로" }).and(page.locator(":not([inert] *)")).click();
  await page.getByRole("button", { name: "나가기", exact: true }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"))
    .click();
  await expect(page).toHaveURL(/\/twin\/edit/);
  await expect(await readyFigure(page, "twin-edit-figure")).toHaveAttribute(
    "aria-label",
    savedOnly,
  );
  // 새로고침해 기기 DB 에서 다시 읽어도 같다.
  await page.reload();
  await expect(await readyFigure(page, "twin-edit-figure")).toHaveAttribute(
    "aria-label",
    savedOnly,
  );
  await page.screenshot({ path: `${EVIDENCE}/v3-web-reopen-saved-body-only.png` });

  mkdirSync(W11_EVIDENCE, { recursive: true });
  // 꾸미기를 저장하면 그 모습이 새 처음 모습이다. 저장 뒤 더 바꾸고 비교하면 저장한 모습이 보인다.
  const reopened = await readyFigure(page, "twin-edit-figure");
  await editTab(page, "얼굴형").click();
  await dragSlider(page, page.getByRole("slider", { name: "얼굴 폭" }), 1);
  const savedFace =
    "얼굴 폭 100, 눈 크기 0, 곡선 체형, 어깨 폭 10, 좌우 102%, 위아래 102%, 키 163cm";
  await expect(reopened).toHaveAttribute("aria-label", savedFace);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await dragSlider(page, page.getByRole("slider", { name: "얼굴 폭" }), 0);
  const afterSave =
    "얼굴 폭 -100, 눈 크기 0, 곡선 체형, 어깨 폭 10, 좌우 102%, 위아래 102%, 키 163cm";
  await expect(reopened).toHaveAttribute("aria-label", afterSave);
  await holdCompare(page);
  await expect(reopened).toHaveAttribute("aria-label", savedFace);
  await page.screenshot({ path: `${W11_EVIDENCE}/w11-web-edit-compare-saved.png` });
  await page.mouse.up();
  await expect(reopened).toHaveAttribute("aria-label", afterSave);

  // 체형 화면 「처음과 비교」 도 저장한 얼굴 폭 100 을 보이고, 저장하지 않은 얼굴 폭 -100 은 저장 전 값으로 돌아간다.
  await editTab(page, "체형").click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  const bodyAgain = await readyFigure(page, "twin-body-figure");
  await expect(bodyAgain).toHaveAttribute("aria-label", afterSave);
  await holdCompare(page);
  await expect(bodyAgain).toHaveAttribute("aria-label", savedFace);
  await page.screenshot({ path: `${W11_EVIDENCE}/w11-web-body-compare-saved.png` });
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test("V1: 룩북 「입힐 트윈 선택」 시트의 얼굴 원도 여섯 트윈 모두 같은 크기와 자리로 잘린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const token = await signInWithGold(page, 12);
  await saveLooks(page, token, [
    { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" },
  ]);
  await page.reload();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "룩북").click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await page
    .getByTestId("lookbook-book")
    .getByRole("button", { name: "트윈에 입혀 보기", exact: true })
    .click();
  const pick = page.getByRole("dialog", { name: "입힐 트윈 선택" });
  await expect(pick.getByRole("radio")).toHaveCount(6);
  expectSameCrop(await sixFaces(pick));
  await page.screenshot({ path: `${EVIDENCE}/v1-web-wear-twin-sheet.png` });
  expect(errors).toEqual([]);
});
