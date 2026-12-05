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
export const LEGGINGS = "차콜 기모 레깅스";
export const SHOES = "베이지 퍼 트리밍 부츠";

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
  /** 어깨 폭 막대를 몇 칸 옮기나. 음수는 줄이기 */
  shoulder?: number;
  /** 「치수로 맞추기」 키 칸에 넣을 글자 */
  height?: string;
  /** 끝까지 누를 늘리기 버튼 이름 */
  stretch?: string;
}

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

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 화면 요소에서 읽는 몫. e2e 타입에는 DOM 이 없어 쓰는 것만 적는다 */
interface Measured {
  getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
  getAttribute(name: string): string | null;
}

/** 무대 위 옷 그림 자리(무대 상자 기준 픽셀). 접근 이름 「무대의 <옷 이름>」 으로 찾는다 */
async function pieceRects(page: Page): Promise<Map<string, Rect>> {
  const stage = await page.getByTestId("coordi-stage-box").boundingBox();
  if (!stage) throw new Error("무대 상자가 없어요");
  const rows = await page.getByTestId("stage-piece").evaluateAll((elements) =>
    elements.map((node) => {
      const element = node as unknown as Measured;
      const rect = element.getBoundingClientRect();
      return {
        name: element.getAttribute("aria-label") ?? "",
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
      };
    }),
  );
  return new Map(
    rows.map((row) => [
      row.name.replace(/^무대의 /, ""),
      {
        left: row.left - stage.x,
        top: row.top - stage.y,
        right: row.right - stage.x,
        bottom: row.bottom - stage.y,
      },
    ]),
  );
}

/** 화면 요소의 style. e2e 타입에는 DOM 이 없어 쓰는 몫만 적는다 */
interface Styled {
  style: { visibility: string };
}

export interface Exposure {
  /** 아우터 자리에서 비치는 몸 화소 비율 */
  outer: number;
  /** 다리 자리(레깅스 폭, 레깅스 위 끝부터 부츠 아래 끝)에서 비치는 몸 화소 비율 */
  legs: number;
}

/**
 * 옷 밖으로 비치는 몸 화소의 비율. 옷을 입은 무대와 옷 그림만 숨긴 무대를 견준다.
 * 숨긴 그림에서 무대 바탕색이 아닌 화소는 트윈 몸이고, 입은 그림에서도 같은 색이면 옷이 덮지 못한 몸이다.
 */
export async function measureExposure(page: Page, evidence: string): Promise<Exposure> {
  const stage = page.getByTestId("coordi-stage-box");
  const dressed = decodePng(await stage.screenshot({ path: evidence }));
  const rects = await pieceRects(page);
  const pieces = page.getByTestId("stage-piece");
  await pieces.evaluateAll((elements) => {
    for (const element of elements) (element as unknown as Styled).style.visibility = "hidden";
  });
  const bare = decodePng(await stage.screenshot());
  await pieces.evaluateAll((elements) => {
    for (const element of elements) (element as unknown as Styled).style.visibility = "";
  });
  const box = await stage.boundingBox();
  if (!box) throw new Error("무대 상자가 없어요");
  const scale = dressed.width / box.width;
  const outer = rects.get(OUTER);
  const leggings = rects.get(LEGGINGS);
  const shoes = rects.get(SHOES);
  if (!outer || !leggings || !shoes) throw new Error("견본 옷이 무대에 없어요");
  const legs = { left: leggings.left, right: leggings.right, top: leggings.top, bottom: shoes.bottom };
  return {
    outer: exposedShare(dressed, bare, outer, scale),
    legs: exposedShare(dressed, bare, legs, scale),
  };
}

function exposedShare(dressed: Pixels, bare: Pixels, rect: Rect, scale: number): number {
  const x0 = Math.max(0, Math.round(rect.left * scale));
  const x1 = Math.min(bare.width, Math.round(rect.right * scale));
  const y0 = Math.max(0, Math.round(rect.top * scale));
  const y1 = Math.min(bare.height, Math.round(rect.bottom * scale));
  let exposed = 0;
  let total = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * bare.width + x) * 4;
      total += 1;
      const body = [0, 1, 2].some(
        (c) => Math.abs((bare.rgba[i + c] ?? 0) - (STAGE_PINK[c] ?? 0)) > 24,
      );
      if (!body) continue;
      const same = [0, 1, 2].every(
        (c) => Math.abs((bare.rgba[i + c] ?? 0) - (dressed.rgba[i + c] ?? 0)) <= 10,
      );
      if (same) exposed += 1;
    }
  }
  return total === 0 ? 0 : exposed / total;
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
