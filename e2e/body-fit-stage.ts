import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";
import { decodePng, type Pixels } from "./png-pixels";

// 체형을 바꾼 트윈의 코디 무대에서 옷 밖으로 비치는 몸을 재는 도구.
// 시험 파일과 고치기 전 기대 그림을 찍는 일이 같은 순서로 무대를 꾸미도록 한곳에 둔다.

/** 무대에 입힐 견본 옷. 옷 목록 분류 칩 이름과 옷 이름이다 */
export const BODY_FIT_OUTFIT: readonly (readonly [string, string])[] = [
  ["아우터", "라벤더 후드 숏패딩"],
  ["하의", "아이보리 니트 플리츠 미니"],
  ["액세서리", "차콜 기모 레깅스"],
  ["액세서리", "아이보리 니트 레그워머"],
  ["신발", "베이지 퍼 트리밍 부츠"],
];

export const OUTER = "라벤더 후드 숏패딩";

/** 무대 분홍 바탕(apps/mobile/src/ui/stage-config.ts STAGE_PINK) */
const STAGE_PINK = [0xcd, 0xb7, 0xb9] as const;

export const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true });

/** 캔버스가 처음 그린 뒤에 붙는 -ready 를 기다린다 */
export async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

/** 꺼질 때까지 누른다. 꺼진 버튼은 누르지 않고, 상한을 넘기면 실패다 */
async function pressUntilDisabled(button: Locator, limit = 30): Promise<void> {
  for (let presses = 0; presses < limit; presses += 1) {
    if (await button.isDisabled()) return;
    await button.click();
  }
  await expect(button).toBeDisabled();
}

export interface BodyEdit {
  chip?: string;
  /** 「어깨 폭 늘리기」, 「어깨 폭 줄이기」 를 몇 번 누르나(한 번에 10). 음수는 줄이기 */
  shoulder?: number;
  /** 「세부 조절」 항목 칩 이름과, 그 항목 늘리기와 줄이기를 몇 번 누르나(한 번에 10). 음수는 줄이기 */
  items?: readonly (readonly [string, number])[];
  /** 「치수로 맞추기」 키 칸에 넣을 글자 */
  height?: string;
  /** 끝까지 누를 늘리기 버튼 이름 */
  stretch?: string;
}

/** 체형 편집에서 바꾼 「다리 길이」 막대 값 */
export const legLengthOf = (edit: BodyEdit): number =>
  (edit.items ?? []).reduce((sum, [item, presses]) => sum + (item === "다리 길이" ? presses * 10 : 0), 0);

/** 하린 체형 편집을 열어 값을 바꾸고 저장한다. 저장하면 「트윈」 칸으로 돌아온다 */
export async function saveBody(page: Page, edit: BodyEdit): Promise<void> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await readyFigure(page, "twin-body-figure");
  if (edit.chip) {
    const chip = page.getByRole("radiogroup", { name: "체형 고르기" }).getByRole("radio", {
      name: edit.chip,
    });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-checked", "true");
  }
  const shoulder = edit.shoulder ?? 0;
  const shoulderButton = page.getByRole("button", {
    name: shoulder < 0 ? "어깨 폭 줄이기" : "어깨 폭 늘리기",
  });
  for (let i = 0; i < Math.abs(shoulder); i += 1) await shoulderButton.click();
  for (const [item, presses] of edit.items ?? []) {
    const chip = page
      .getByRole("tablist", { name: "조절 항목" })
      .getByRole("tab", { name: item, exact: true });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-selected", "true");
    const button = page.getByRole("button", {
      name: `${item} ${presses < 0 ? "줄이기" : "늘리기"}`,
    });
    for (let i = 0; i < Math.abs(presses); i += 1) await button.click();
    await expect(page.getByRole("slider", { name: item, exact: true })).toHaveAttribute(
      "aria-valuenow",
      String(presses * 10),
    );
  }
  if (edit.height) await page.getByRole("textbox", { name: "키", exact: true }).fill(edit.height);
  if (edit.stretch) await pressUntilDisabled(page.getByRole("button", { name: edit.stretch }));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("체형을 저장했어요");
  await expect(page).toHaveURL("/fitting/twin");
}

/** 「코디」 칸에서 옷을 비우고 견본 옷 다섯 벌을 입힌다 */
export async function wearBodyFitOutfit(page: Page): Promise<void> {
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  const list = page.getByRole("list", { name: "옷 목록" });
  for (const [category, name] of BODY_FIT_OUTFIT) {
    await page.getByRole("button", { name: category, exact: true }).click();
    await list.getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByTestId("stage-piece")).toHaveCount(BODY_FIT_OUTFIT.length);
  await settleStage(page);
}

/** 「옷 조정」 화면의 무대. 아래에 코디 화면 무대가 하나 더 남아 있어 그 화면 안에서 찾는다 */
export const adjustStage = (page: Page) =>
  page.getByTestId("adjust-stage").getByTestId("coordi-stage-box");

/** 옷 그림을 모두 읽고 알림이 사라질 때까지 기다린다 */
export async function settleStage(
  page: Page,
  stage: Locator = page.getByTestId("coordi-stage-box"),
): Promise<void> {
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 10_000 });
  await page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
  // 옷 그림 비율을 읽은 뒤 자리를 다시 잡는다. 두 번 찍어 같을 때까지 기다린다.
  await expect
    .poll(async () => (await stage.screenshot()).equals(await stage.screenshot()), {
      timeout: 10_000,
    })
    .toBe(true);
}

/** 화면 요소의 style. e2e 타입에는 DOM 이 없어 쓰는 몫만 적는다 */
interface Styled {
  style: { visibility: string };
}

export interface Exposure {
  /** 몸통 띠(어깨 높이부터 골반 높이)의 몸 화소 가운데 옷 밖으로 비치는 비율 */
  outer: number;
  /** 다리 띠(골반 높이부터 발끝)의 몸 화소 가운데 옷 밖으로 비치는 비율 */
  legs: number;
}

/** 하린 사진 몸 점에서 띠 경계로 쓰는 높이와, 사진 사람 가림판이 차지하는 위아래 끝(0~1) */
interface BodyBands {
  top: number;
  bottom: number;
  shoulder: number;
  hip: number;
  ankle: number;
}

const HARIN = "apps/mobile/assets/twins/harin";
/** 한 줄에 몸 화소가 이만큼은 있어야 사람이 있는 줄로 본다. 가장자리 번짐을 세지 않는다 */
const ROW_MIN_PIXELS = 3;

let bands: BodyBands | null = null;

/**
 * 띠 경계를 사진 사람 높이에 대한 비율로 낸다. 「다리 길이」 밖의 체형 변형은 몸을 좌우로만 옮기고,
 * 키와 위아래 늘리기는 사람 전체를 위아래로 고르게 늘리므로, 이 비율은 상태가 바뀌어도 사람 위 같은 자리다.
 * 「다리 길이」 는 골반 위 몸을 통째로 올리고 다리만 늘이므로 `measureExposure` 가 따로 셈한다.
 */
function bodyBands(): BodyBands {
  if (bands) return bands;
  const landmarks = JSON.parse(readFileSync(`${HARIN}/landmarks.json`, "utf8")) as {
    pose: number[][];
  };
  const mask = decodePng(readFileSync(`${HARIN}/mask.png`));
  const rows = personRows(mask, (i) => (mask.rgba[i] ?? 0) > 127);
  const y = (index: number) => landmarks.pose[index]?.[1] ?? Number.NaN;
  bands = {
    top: rows.top / mask.height,
    bottom: rows.bottom / mask.height,
    shoulder: (y(11) + y(12)) / 2,
    hip: (y(23) + y(24)) / 2,
    ankle: (y(27) + y(28)) / 2,
  };
  return bands;
}

/** 사람이 있는 줄의 위아래 끝(화소 줄 번호, bottom 은 끝 줄 다음) */
function personRows(pixels: Pixels, isPerson: (index: number) => boolean) {
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < pixels.height; y += 1) {
    let count = 0;
    for (let x = 0; x < pixels.width; x += 1) {
      if (isPerson((y * pixels.width + x) * 4)) count += 1;
    }
    if (count < ROW_MIN_PIXELS) continue;
    if (top < 0) top = y;
    bottom = y + 1;
  }
  if (top < 0) throw new Error("사람이 있는 줄이 없어요");
  return { top, bottom };
}

/** 옷을 숨긴 무대에서 무대 바탕색이 아닌 화소. 트윈 몸(기본 회색 옷 포함)이다 */
const isBody = (bare: Pixels, i: number) =>
  [0, 1, 2].some((c) => Math.abs((bare.rgba[i + c] ?? 0) - (STAGE_PINK[c] ?? 0)) > 24);

/**
 * 옷 그림과 무대 위에 겹친 단추(트윈 고르기, 「옷 비우기」, 「내 코디」, 「조정하기」)를 숨기고 무대만 찍는다.
 * 무대 바탕 위에 남는 것은 트윈 그림뿐이다.
 */
async function bareStage(page: Page, stage: Locator): Promise<Buffer> {
  const hide = async (on: boolean) => {
    await page.locator("body").evaluate((body, hidden) => {
      (body as unknown as Styled).style.visibility = hidden ? "hidden" : "";
    }, on);
    await stage.evaluate((box, hidden) => {
      (box as unknown as Styled).style.visibility = hidden ? "visible" : "";
    }, on);
    await page.getByTestId("stage-piece").evaluateAll((elements, hidden) => {
      for (const element of elements) {
        (element as unknown as Styled).style.visibility = hidden ? "hidden" : "";
      }
    }, on);
  };
  await hide(true);
  const png = await stage.screenshot();
  await hide(false);
  return png;
}

/**
 * 옷 밖으로 비치는 몸 화소의 비율. 옷을 입은 무대와 옷 그림만 숨긴 무대를 견준다.
 * 숨긴 그림에서 무대 바탕색이 아닌 화소는 트윈 몸이고, 입은 그림에서도 같은 색이면 옷이 덮지 못한 몸이다.
 * 띠는 무대 폭 전체이고 옷 상자와 상관없이 몸 높이로 정한다. 분모는 그 띠의 몸 화소라 바탕이 섞이지 않는다.
 */
export async function measureExposure(
  page: Page,
  evidence: string,
  legLength = 0,
): Promise<Exposure> {
  const stage = page.getByTestId("coordi-stage-box");
  const dressed = decodePng(await stage.screenshot({ path: evidence }));
  const bare = decodePng(await bareStage(page, stage));
  const photo = bodyBands();
  const person = personRows(bare, (i) => isBody(bare, i));
  // 「다리 길이」 는 골반에서 발목까지를 막대 끝에서 ±6% 바꾸고(plan_UX10 항목 표), 그만큼 사람 키가 바뀐다.
  // 어깨와 골반은 통째로 옮겨지는 위 몸에 있어, 사람 맨 위에서 그 높이까지 거리는 그대로다.
  const rise = ((0.06 * legLength) / 100) * (photo.ankle - photo.hip);
  const toRow = (y: number) =>
    Math.round(
      person.top +
        ((y - photo.top) / (photo.bottom - photo.top + rise)) * (person.bottom - person.top),
    );
  const shoulder = toRow(photo.shoulder);
  const hip = toRow(photo.hip);
  return {
    outer: exposedShare(dressed, bare, shoulder, hip),
    legs: exposedShare(dressed, bare, hip, person.bottom),
  };
}

function exposedShare(dressed: Pixels, bare: Pixels, y0: number, y1: number): number {
  let exposed = 0;
  let body = 0;
  for (let y = Math.max(0, y0); y < Math.min(bare.height, y1); y += 1) {
    for (let x = 0; x < bare.width; x += 1) {
      const i = (y * bare.width + x) * 4;
      if (!isBody(bare, i)) continue;
      body += 1;
      const same = [0, 1, 2].every(
        (c) => Math.abs((bare.rgba[i + c] ?? 0) - (dressed.rgba[i + c] ?? 0)) <= 10,
      );
      if (same) exposed += 1;
    }
  }
  return body === 0 ? 0 : exposed / body;
}

/** 두 그림에서 채널 차이가 threshold 를 넘는 화소의 비율. 크기가 다르면 1 이다 */
export function changedShare(a: Pixels, b: Pixels, threshold = 8): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    if ([0, 1, 2].some((c) => Math.abs((a.rgba[i + c] ?? 0) - (b.rgba[i + c] ?? 0)) > threshold)) {
      changed += 1;
    }
  }
  return changed / (a.width * a.height);
}

/** 사진 위 띠(사진 대비 0~1). 비우면 사진 폭 전체다 */
export interface PhotoBand {
  top: number;
  bottom: number;
  left?: number;
  right?: number;
}

/**
 * 처음 체형 무대(트윈 기본 사진)에서 띠 안의 몸 화소 가운데 옷 밖으로 비치는 비율.
 * 기본 사진은 바탕이 무대색과 달라 몸을 그 트윈 mask.png 로 가린다. 옷 그림만 숨긴 무대와 입은 무대를 견준다.
 */
export async function measureMaskedExposure(
  page: Page,
  twin: string,
  band: PhotoBand,
  evidence?: string,
): Promise<number> {
  const stage = page.getByTestId("coordi-stage-box");
  const photo = stage.getByRole("img", { name: "트윈 기본 사진" }).locator("img");
  const [stageBox, photoBox] = [await stage.boundingBox(), await photo.boundingBox()];
  if (!stageBox || !photoBox) throw new Error("무대나 트윈 사진이 그려지지 않았어요");
  const dressed = decodePng(await stage.screenshot(evidence ? { path: evidence } : {}));
  await page.getByTestId("stage-piece").evaluateAll((elements) => {
    for (const element of elements) (element as unknown as Styled).style.visibility = "hidden";
  });
  const bare = decodePng(await stage.screenshot());
  await page.getByTestId("stage-piece").evaluateAll((elements) => {
    for (const element of elements) (element as unknown as Styled).style.visibility = "";
  });
  const mask = decodePng(readFileSync(`apps/mobile/assets/twins/${twin}/mask.png`));
  const scale = dressed.width / stageBox.width;
  const toX = (x: number) => Math.round((photoBox.x - stageBox.x + x * photoBox.width) * scale);
  const toY = (y: number) => Math.round((photoBox.y - stageBox.y + y * photoBox.height) * scale);
  let body = 0;
  let exposed = 0;
  for (let y = Math.max(0, toY(band.top)); y < Math.min(bare.height, toY(band.bottom)); y += 1) {
    const my = Math.floor(((y / scale - (photoBox.y - stageBox.y)) / photoBox.height) * mask.height);
    for (let x = Math.max(0, toX(band.left ?? 0)); x < Math.min(bare.width, toX(band.right ?? 1)); x += 1) {
      const mx = Math.floor(((x / scale - (photoBox.x - stageBox.x)) / photoBox.width) * mask.width);
      if (mx < 0 || my < 0 || mx >= mask.width || my >= mask.height) continue;
      if ((mask.rgba[(my * mask.width + mx) * 4] ?? 0) <= 127) continue;
      body += 1;
      const i = (y * bare.width + x) * 4;
      const same = [0, 1, 2].every(
        (c) => Math.abs((bare.rgba[i + c] ?? 0) - (dressed.rgba[i + c] ?? 0)) <= 10,
      );
      if (same) exposed += 1;
    }
  }
  return body === 0 ? 0 : exposed / body;
}
