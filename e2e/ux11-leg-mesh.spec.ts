import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  adjustStage,
  fittingCell,
  legLengthOf,
  measureExposure,
  readyFigure,
  saveBody,
  settleStage,
  stageResultDiff,
  wearBodyFitOutfit,
  type BodyEdit,
  type Exposure,
} from "./body-fit-stage";

// 꾸민 트윈의 「코디」 무대에서 다리를 맞춘 옷(레깅스, 레그워머)이 트윈 다리와 같은 그물로 휘어,
// 다리 항목 끝값에서도 옷 밖으로 몸이 비치지 않는다. 기대값은 plan_UX11 DoD:
// L3 다리 띠 비치는 몸 비율이 처음 체형보다 0.3%p, 레깅스가 몸 밖으로 번진 평균 폭이 1px 넘게 크지 않다,
// L4 결과 그림과 무대가 사진 전체와 다리 띠에서 평균 차이 0.04 미만이다,
// L6 「옷 조정」 손잡이 상자가 그물 옷을 감싸고 크기, 각도, 좌우 반전이 그물 옷에 같이 걸린다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX11";
/** 처음 체형보다 더 비쳐도 되는 몫 */
const ALLOWED_EXTRA = 0.003;
/**
 * 레깅스 화소 가운데 몸 밖에 그려진 비율이 처음 체형보다 더 커져도 되는 몫.
 * 견본 레깅스는 처음 체형부터 다리 사이 빈틈을 덮어, 다리가 넓어지면 번진 폭도 같은 비율로 넓어진다.
 * 그래서 폭(px)이 아니라 비율로 견준다(2026-12-13 기획자 결정).
 */
const ALLOWED_SPILL = 0.02;
/** 다리 띠(사진 대비). 하린 골반 높이 0.47 부터 발목 높이 0.88, 두 다리를 다 덮는 가운데 폭이다 */
const LEG_REGION = { left: 0.36, top: 0.47, right: 0.64, bottom: 0.88 };
/** 비치는 몸을 재는 무대 그림의 화소 배율 */
const SCALE = 3;
const LEGGINGS = "차콜 기모 레깅스";

test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

/** 체형 값이나, 체형은 처음 값이고 헤어만 바꾼 값 */
type LegEdit = BodyEdit | { hair: string };

/** 「트윈 꾸미기」 「헤어」 탭에서 헤어만 바꿔 저장하고 「트윈」 칸으로 돌아온다 */
async function saveHair(page: Page, hair: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, "트윈").click();
  await readyFigure(page, "twin-cell-figure");
  await page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"))
    .click();
  await readyFigure(page, "twin-edit-figure");
  await page
    .getByRole("tablist", { name: "꾸미기 항목" })
    .getByRole("tab", { name: "헤어", exact: true })
    .click();
  await page.getByRole("radiogroup", { name: "헤어" }).getByRole("radio", { name: hair }).click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
}

/** 무대 안 레깅스 옷 조각 */
const leggingsPiece = (stage: Locator) =>
  stage.getByTestId("stage-piece").and(stage.page().getByLabel(`무대의 ${LEGGINGS}`, { exact: true }));

async function dressedStage(page: Page, edit: LegEdit, name: string): Promise<Exposure> {
  if ("hair" in edit) await saveHair(page, edit.hair);
  else await saveBody(page, edit);
  await fittingCell(page, "코디").click();
  await readyFigure(page, "coordi-stage-figure");
  await wearBodyFitOutfit(page);
  // 꾸민 트윈이면 레깅스를 그물 캔버스로 그린다. 헤어만 바꾼 트윈도 같다.
  await expect(leggingsPiece(page.getByTestId("coordi-stage-box")).locator("canvas")).toHaveCount(1);
  return measureExposure(
    page,
    `${EVIDENCE}/L3-${name}.png`,
    "hair" in edit ? 0 : legLengthOf(edit),
    LEGGINGS,
  );
}

const STATES: readonly (readonly [string, LegEdit])[] = [
  // 헤어만 바꾼 트윈도 꾸민 트윈이라 레깅스를 그물로 그린다. 처음 체형과 같은 덮임이어야 한다.
  ["hair-only", { hair: "일자 앞머리" }],
  ["thigh-max", { items: [["허벅지", 10]] }],
  ["thigh-min", { items: [["허벅지", -10]] }],
  ["calf-max", { items: [["종아리", 10]] }],
  ["calf-min", { items: [["종아리", -10]] }],
  ["leg-max", { items: [["다리 길이", 10]] }],
  ["leg-min", { items: [["다리 길이", -10]] }],
  [
    "curvy-legs-max",
    {
      chip: "곡선 체형",
      items: [
        ["허벅지", 10],
        ["종아리", 10],
        ["다리 길이", 10],
      ],
    },
  ],
];

test.describe("다리 항목을 바꾼 트윈에 입힌 레깅스", () => {
  test.describe.configure({ timeout: 90_000 });
  test.use({ deviceScaleFactor: SCALE });
  let baseline: Exposure | null = null;

  test.beforeAll(async ({ browser }) => {
    // 처음 체형도 꾸민 트윈 그림으로 견주려고, 몸 모양을 바꾸지 않는 키 163cm 로 저장한다.
    const context = await browser.newContext({
      storageState: test.info().project.use.storageState,
      viewport: { width: 402, height: 874 },
      deviceScaleFactor: SCALE,
      baseURL: test.info().project.use.baseURL,
    });
    const page = await context.newPage();
    baseline = await dressedStage(page, { height: "163" }, "original-163");
    console.log(`처음 체형: 다리 ${baseline.legs.toFixed(4)}, 레깅스 번짐 ${baseline.spill?.toFixed(4)}`);
    await context.close();
  });

  for (const [name, edit] of STATES) {
    test(`${name}: 다리 띠에서 비치는 몸과 레깅스가 몸 밖으로 번진 비율이 처음 체형보다 늘지 않는다`, async ({
      page,
    }) => {
      const exposure = await dressedStage(page, edit, name);
      if (!baseline) throw new Error("처음 체형을 재지 못했어요");
      // 레깅스 하나만 남긴 무대를 못 찍으면 두 번짐이 모두 0 이 되어 판정이 헛돈다.
      expect(baseline.spill ?? 0).toBeGreaterThan(0);
      console.log(`${name}: 다리 ${exposure.legs.toFixed(4)}, 레깅스 번짐 ${exposure.spill?.toFixed(4)}`);
      expect(exposure.legs).toBeLessThanOrEqual(baseline.legs + ALLOWED_EXTRA);
      expect(exposure.spill).not.toBeNull();
      expect(exposure.spill ?? Infinity).toBeLessThanOrEqual((baseline.spill ?? 0) + ALLOWED_SPILL);
    });
  }
});

/** 「옷 조정」 을 열어 레깅스를 고른다. 무대가 다 그려질 때까지 기다린다 */
async function openAdjustOnLeggings(page: Page) {
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await settleStage(page, adjustStage(page));
  await page
    .getByRole("radiogroup", { name: "입은 옷" })
    .getByRole("radio", { name: LEGGINGS })
    .click();
}

/** 고른 옷의 「크기」 나 「각도」 막대를 오른쪽 화살표로 presses 번 민다 */
async function pushSlider(page: Page, name: "크기" | "각도", presses: number) {
  const slider = page.getByRole("slider", { name });
  await slider.focus();
  for (let i = 0; i < presses; i += 1) await page.keyboard.press("ArrowRight");
}

/**
 * 캔버스부터 옷 조각까지 걸린 변환을 곱해 각도(도)와 좌우 반전(행렬식 부호)을 낸다.
 * 레깅스 그림은 거의 좌우 대칭이라 반전을 화소로 가려내기 어렵다.
 */
const pieceTransform = (piece: Locator) =>
  piece.locator("canvas").evaluate((canvas) => {
    interface Matrix {
      a: number;
      b: number;
      c: number;
      d: number;
      multiply(other: Matrix): Matrix;
    }
    const dom = globalThis as unknown as {
      getComputedStyle(node: unknown): { transform: string };
      DOMMatrix: new (init?: string) => Matrix;
    };
    let total = new dom.DOMMatrix();
    let node = canvas as unknown as { parentElement: unknown; dataset?: { testid?: string } };
    while (node) {
      const css = dom.getComputedStyle(node).transform;
      if (css && css !== "none") total = new dom.DOMMatrix(css).multiply(total);
      if (node.dataset?.testid === "stage-piece") break;
      node = node.parentElement as typeof node;
    }
    return {
      angle: (Math.atan2(total.b, total.a) * 180) / Math.PI,
      det: total.a * total.d - total.b * total.c,
    };
  });

// 「허벅지」 -100 은 옛 상자 그리기와 그물 그리기의 레깅스 폭 차이가 가장 큰 상태다(plan_UX11 깨뜨려 확인 표).
const RESULT_STATES = [
  { name: "thigh-max", presses: 10, adjusted: false },
  { name: "thigh-min", presses: -10, adjusted: false },
  { name: "thigh-min-adjusted", presses: -10, adjusted: true },
] as const;

for (const { name, presses, adjusted } of RESULT_STATES) {
  test(`허벅지 ${presses > 0 ? "+" : ""}${presses * 10} 트윈${adjusted ? "의 레깅스를 「옷 조정」 으로 키우고 돌리고 뒤집어" : "으로"} 「이대로 입히기」 하면 결과 그림이 무대 화면과 같다`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await saveBody(page, { items: [["허벅지", presses]] });
    await fittingCell(page, "코디").click();
    await readyFigure(page, "coordi-stage-figure");
    await wearBodyFitOutfit(page);
    if (adjusted) {
      await openAdjustOnLeggings(page);
      await pushSlider(page, "크기", 10);
      await expect(page.getByRole("slider", { name: "크기" })).toHaveAttribute("aria-valuenow", "110");
      await pushSlider(page, "각도", 6);
      await expect(page.getByText("6°", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "좌우 반전", exact: true }).click();
      const piece = leggingsPiece(adjustStage(page));
      await expect.poll(async () => (await pieceTransform(piece)).det).toBeLessThan(0);
      await page.getByRole("button", { name: "완료", exact: true }).click();
      await expect(page).toHaveURL(/\/fitting\/coordi/);
      await settleStage(page);
    }
    await page.getByTestId("coordi-stage-box").screenshot({ path: `${EVIDENCE}/L4-${name}-stage.png` });
    const diff = await stageResultDiff(page, `${EVIDENCE}/L4-${name}-result.png`, LEG_REGION);
    console.log(`L4 ${name}: 사진 전체 ${diff.whole.toFixed(4)}, 다리 띠 ${diff.region?.toFixed(4)}`);
    expect(diff.whole).toBeLessThan(0.04);
    expect(diff.region).not.toBeNull();
    expect(diff.region ?? 1).toBeLessThan(0.04);
  });
}

test("허벅지를 끝까지 늘린 트윈의 「옷 조정」 에서 레깅스 손잡이 상자가 레깅스를 감싸고, 크기와 각도와 좌우 반전이 같이 걸린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await saveBody(page, { items: [["허벅지", 10]] });
  await fittingCell(page, "코디").click();
  await readyFigure(page, "coordi-stage-figure");
  await wearBodyFitOutfit(page);
  await openAdjustOnLeggings(page);
  const stage = adjustStage(page);
  const piece = leggingsPiece(stage);
  const selection = stage.getByTestId("adjust-selection");
  // 그물 옷은 캔버스로 그린다. 손잡이 상자와 옷 조각 상자, 그 안 캔버스가 같은 자리다.
  const boxes = async () => {
    const [p, s, c] = [
      await piece.boundingBox(),
      await selection.boundingBox(),
      await piece.locator("canvas").boundingBox(),
    ];
    if (!p || !s || !c) throw new Error("레깅스, 손잡이 상자, 캔버스 가운데 그려지지 않은 것이 있어요");
    return { p, s, c };
  };
  const before = await boxes();
  for (const box of [before.s, before.c]) {
    expect(Math.abs(box.x - before.p.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y - before.p.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.width - before.p.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.height - before.p.height)).toBeLessThanOrEqual(1);
  }
  await stage.screenshot({ path: `${EVIDENCE}/L6-selected.png` });

  await pushSlider(page, "크기", 15);
  await expect(page.getByRole("slider", { name: "크기" })).toHaveAttribute("aria-valuenow", "115");
  await settleStage(page, stage);
  const bigger = await boxes();
  expect(bigger.c.width / before.c.width).toBeCloseTo(1.15, 2);
  expect(bigger.c.height / before.c.height).toBeCloseTo(1.15, 2);
  expect(Math.abs(bigger.s.width - bigger.c.width)).toBeLessThanOrEqual(1);

  const transform = () => pieceTransform(piece);
  const plain = await transform();
  expect(plain.angle).toBeCloseTo(0, 3);
  expect(plain.det).toBeGreaterThan(0);
  await pushSlider(page, "각도", 15);
  await expect(page.getByText("15°", { exact: true })).toBeVisible();
  const turned = await transform();
  expect(turned.angle).toBeCloseTo(15, 1);
  expect(turned.det).toBeGreaterThan(0);
  await page.getByRole("button", { name: "좌우 반전", exact: true }).click();
  await settleStage(page, stage);
  expect((await transform()).det).toBeLessThan(0);
  await stage.screenshot({ path: `${EVIDENCE}/L6-turned-flipped.png` });
});
