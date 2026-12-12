import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX10 DoD B1, B5 와 그 항목 표에서 가져온다.
// 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

const EVIDENCE = "docs/plans/evidence/UX10";
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";

type Band = "shoulder" | "waist" | "hip" | "thigh" | "calf" | "arm" | "leg" | "torso";

/**
 * 팔이 따라 옮겨지는 띠. 몸통 띠(어깨 폭, 허리, 골반)와 허벅지는 넓어진 몸에 팔이 묻히지 않게 팔을 기울이고,
 * 팔 굵기는 팔 자체를 바꾼다. 종아리는 팔에 닿지 않는다. 다리 길이 띠는 팔을 이미 품는다.
 */
const MOVES_ARMS: ReadonlySet<Band> = new Set(["shoulder", "waist", "hip", "thigh", "arm", "torso"]);

/** plan_UX10 항목 표: 항목 칩 이름, 막대 양 끝 글자, 움직이는 높이 띠 */
const ITEMS: [string, string, string, Band][] = [
  ["어깨 폭", "좁게", "넓게", "shoulder"],
  ["허리", "가늘게", "넓게", "waist"],
  ["골반", "좁게", "넓게", "hip"],
  ["허벅지", "가늘게", "굵게", "thigh"],
  ["종아리", "가늘게", "굵게", "calf"],
  ["팔 굵기", "가늘게", "굵게", "arm"],
  ["다리 길이", "짧게", "길게", "leg"],
];

interface Landmarks {
  image: { width: number; height: number };
  face: number[][];
  pose: number[][];
}
const HARIN = JSON.parse(
  readFileSync("apps/mobile/assets/twins/harin/landmarks.json", "utf8"),
) as Landmarks;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function openBody(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page
    .getByRole("tablist", { name: "피팅룸 칸" })
    .getByRole("tab", { name: "트윈", exact: true })
    .click();
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  const figure = await readyFigure(page, "twin-body-figure");
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  return figure;
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("화면에 그려지지 않았어요");
  return rect;
}

interface Px {
  x: number;
  y: number;
}

const pose = (index: number): Px => ({
  x: HARIN.pose[index]![0]! * HARIN.image.width,
  y: HARIN.pose[index]![1]! * HARIN.image.height,
});
const mean = (a: number, b: number) => (a + b) / 2;

/** 팔이 함께 옮겨지는 끝자리: 손목 아래로 팔꿈치에서 손목까지 길이의 이만큼(손끝 아래) */
const ARM_END = 0.9;
/**
 * 그물 한 칸 높이(사진 화소). 사진은 32줄 격자로 그려, 칸 안의 화소는 위아래 꼭짓점 이동을 나눠 받는다.
 * 그래서 달라진 화소는 띠 경계 밖 한 칸까지 번질 수 있다.
 */
const MESH_ROW = HARIN.image.height / 32;

/** 항목 표의 높이선(사진 화소). 겨드랑이와 허리는 어깨에서 골반까지 25%, 60% 다. */
function levels() {
  const chin = Math.max(...HARIN.face.map((point) => point[1]! * HARIN.image.height));
  const shoulder = mean(pose(11).y, pose(12).y);
  const hip = mean(pose(23).y, pose(24).y);
  const knee = mean(pose(25).y, pose(26).y);
  const ankle = mean(pose(27).y, pose(28).y);
  const hand = Math.max(
    ...[0, 1].map((side) => {
      const wrist = pose([15, 16][side]!);
      const elbow = pose([13, 14][side]!);
      return wrist.y + (wrist.y - elbow.y) * ARM_END;
    }),
  );
  return {
    chin,
    shoulderTop: Math.min(pose(11).y, pose(12).y),
    armpit: shoulder + (hip - shoulder) * 0.25,
    waist: shoulder + (hip - shoulder) * 0.6,
    hip,
    midThigh: hip + (knee - hip) * 0.5,
    knee,
    ankle,
    hand,
  };
}

/** 항목이 움직이는 높이 띠(사진 화소). 「어깨 폭」 은 가슴까지 함께 바뀌어 허리까지다. */
function band(kind: Band): [number, number] {
  const line = levels();
  switch (kind) {
    case "shoulder":
      return [line.chin, line.waist];
    case "waist":
      return [line.armpit, line.hip];
    case "hip":
      return [line.waist, line.midThigh];
    case "torso":
      // 「체형 고르기」 칩은 어깨, 허리, 골반 배율만 바꾼다. 세 띠를 합친 높이다.
      return [line.chin, line.midThigh];
    case "thigh":
      return [line.hip, line.knee];
    case "calf":
      return [line.knee, line.ankle];
    case "arm":
      return [line.shoulderTop, line.hand];
    case "leg":
      return [0, line.ankle];
  }
}

/**
 * 사진 화소를 무대 그림 상자 안 화면 점으로 바꾸는 식. 그림 틀은 `twinFrame` 과 같다:
 * 상자 가로와 높이의 92% 안에 비율 그대로 넣고, 가로 가운데, 아래 끝에 붙인다. 키 162cm 에서 배율 1 이다.
 */
function frameOf(width: number, height: number) {
  const scale = Math.min(width / HARIN.image.width, (height * 0.92) / HARIN.image.height);
  const left = (width - HARIN.image.width * scale) / 2;
  const top = height - HARIN.image.height * scale;
  return (p: Px): Px => ({ x: left + p.x * scale, y: top + p.y * scale });
}

/**
 * 달라져도 되는 자리(화면 점 다각형): 항목 높이 띠 한 장과, 팔을 옮기는 항목이면 어깨에서 손끝 아래까지 팔 둘레 두 줄.
 * 둘 다 그물 한 칸을 더한다. 팔은 어깨에서 손끝까지 곧게 함께 옮겨지므로 띠 밖에서도 달라질 수 있다.
 */
function allowedRegions(kind: Band, width: number, height: number): Px[][] {
  const toScreen = frameOf(width, height);
  const [low, high] = band(kind);
  const top = toScreen({ x: 0, y: low - MESH_ROW }).y;
  const bottom = toScreen({ x: 0, y: high + MESH_ROW }).y;
  const regions: Px[][] = [
    [
      { x: 0, y: top },
      { x: width, y: top },
      { x: width, y: bottom },
      { x: 0, y: bottom },
    ],
  ];
  if (!MOVES_ARMS.has(kind)) return regions;
  const half = Math.abs(pose(11).x - pose(12).x) / 2;
  // 팔 둘레: 팔 축에서 어깨 반폭의 두 배까지. 팔 밖에서 옮김 양이 0 이 되는 자리까지 든다.
  const reach = 2 * half;
  for (const side of [0, 1]) {
    const shoulder = pose([11, 12][side]!);
    const elbow = pose([13, 14][side]!);
    const wrist = pose([15, 16][side]!);
    const end = {
      x: wrist.x + (wrist.x - elbow.x) * ARM_END,
      y: wrist.y + (wrist.y - elbow.y) * ARM_END,
    };
    const below = { x: end.x, y: end.y + MESH_ROW };
    const axis = [{ x: shoulder.x, y: shoulder.y - MESH_ROW }, elbow, wrist, end, below];
    const left = axis.map((p) => toScreen({ x: p.x - reach, y: p.y }));
    const right = axis.map((p) => toScreen({ x: p.x + reach, y: p.y })).reverse();
    regions.push([...left, ...right]);
  }
  return regions;
}

/**
 * 두 화면 사진의 화소 차이를 브라우저 캔버스로 잰다. 바뀐 화소를 빨갛게 칠하고 허용 자리를 파랗게 그린 그림과,
 * 허용 자리 밖에서 바뀐 화소 수를 돌려준다. 바탕의 은은한 색 번짐은 threshold 아래로 두고 센다.
 */
async function diffOutside(
  page: Page,
  before: Buffer,
  after: Buffer,
  regions: Px[][],
  ratio: number,
  threshold: number,
) {
  return page.evaluate(
    async ({ a, b, regions, ratio, threshold }) => {
      // 시험 파일은 DOM 타입 없이 돈다. 브라우저에서 쓰는 이름만 좁게 적는다.
      interface Bitmap {
        width: number;
        height: number;
      }
      interface Context2d {
        strokeStyle: string;
        lineWidth: number;
        drawImage(image: Bitmap, x: number, y: number): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
        putImageData(data: { data: Uint8ClampedArray }, x: number, y: number): void;
        beginPath(): void;
        moveTo(x: number, y: number): void;
        lineTo(x: number, y: number): void;
        closePath(): void;
        stroke(): void;
      }
      interface Offscreen {
        getContext(kind: "2d"): Context2d | null;
        convertToBlob(options: { type: string }): Promise<Blob>;
      }
      const dom = globalThis as unknown as {
        createImageBitmap(blob: Blob): Promise<Bitmap>;
        OffscreenCanvas: new (width: number, height: number) => Offscreen;
      };
      const decode = (base64: string) =>
        dom.createImageBitmap(
          new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], {
            type: "image/png",
          }),
        );
      const [first, second] = await Promise.all([decode(a), decode(b)]);
      const { width, height } = first;
      const canvasOf = (image: Bitmap) => {
        const canvas = new dom.OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2d 캔버스가 없어요");
        context.drawImage(image, 0, 0);
        return { canvas, context, data: context.getImageData(0, 0, width, height) };
      };
      const one = canvasOf(first).data;
      const marked = canvasOf(second);
      const marks = marked.data;
      const after = new Uint8ClampedArray(marks.data);
      const scaled = regions.map((polygon) =>
        polygon.map((p) => ({ x: p.x * ratio, y: p.y * ratio })),
      );
      const inside = (polygon: { x: number; y: number }[], x: number, y: number) => {
        let hit = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
          const p = polygon[i]!;
          const q = polygon[j]!;
          if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) hit = !hit;
        }
        return hit;
      };
      let changed = 0;
      let outside = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const k = (y * width + x) * 4;
          const differs =
            Math.max(
              Math.abs(one.data[k]! - after[k]!),
              Math.abs(one.data[k + 1]! - after[k + 1]!),
              Math.abs(one.data[k + 2]! - after[k + 2]!),
            ) > threshold;
          if (!differs) continue;
          changed += 1;
          marks.data[k] = 255;
          marks.data[k + 1] = 0;
          marks.data[k + 2] = 0;
          if (!scaled.some((polygon) => inside(polygon, x + 0.5, y + 0.5))) outside += 1;
        }
      }
      const context = marked.context;
      context.putImageData(marks, 0, 0);
      context.strokeStyle = "#0a84ff";
      context.lineWidth = 2;
      for (const polygon of scaled) {
        context.beginPath();
        polygon.forEach((p, i) => (i === 0 ? context.moveTo(p.x, p.y) : context.lineTo(p.x, p.y)));
        context.closePath();
        context.stroke();
      }
      const blob = await marked.canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const byte of bytes) text += String.fromCharCode(byte);
      return { changed, outside, image: btoa(text) };
    },
    { a: before.toString("base64"), b: after.toString("base64"), regions, ratio, threshold },
  );
}

/** 막대에 초점을 두고 키를 누른다. Home 은 왼쪽 끝, End 는 오른쪽 끝이다. */
async function pressKey(slider: Locator, key: "Home" | "End") {
  await slider.focus();
  await slider.press(key);
}

test("B5: 「세부 조절」 항목 칩 일곱을 하나씩 골라 막대를 양 끝으로 밀면, 무대 그림은 그 항목 높이 띠와 팔 둘레 안에서만 바뀐다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const figure = await openBody(page);
  const rect = await box(figure);
  const clip = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  const before = await page.screenshot({ clip });
  // 같은 상태를 두 번 찍어 그리기 잡음이 없는지 먼저 본다.
  expect((await page.screenshot({ clip })).equals(before)).toBe(true);
  writeFileSync(`${EVIDENCE}/B5-default.png`, before);

  const chips = page.getByRole("tablist", { name: "조절 항목" }).getByRole("tab");
  await expect(chips).toHaveText(ITEMS.map(([name]) => name));

  for (const [name, low, high, kind] of ITEMS) {
    const chip = page.getByRole("tablist", { name: "조절 항목" }).getByRole("tab", { name });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-selected", "true");
    const slider = page.getByRole("slider", { name, exact: true });
    await expect(slider).toHaveAttribute("aria-valuemin", "-100");
    await expect(slider).toHaveAttribute("aria-valuemax", "100");
    await expect(slider).toHaveAttribute("aria-valuenow", "0");
    await expect(page.getByText(low, { exact: true })).toBeVisible();
    await expect(page.getByText(high, { exact: true })).toBeVisible();
    await expect(slider.getByText("기본", { exact: true })).toBeVisible();

    // 「−」, 「+」 는 한 번에 10 씩 민다.
    await page.getByRole("button", { name: `${name} 늘리기` }).click();
    await expect(slider).toHaveAttribute("aria-valuenow", "10");
    await expect(slider.getByText("+10", { exact: true })).toBeVisible();
    await expect(figure).toHaveAttribute("aria-label", new RegExp(`, ${name} 10,`));
    await page.getByRole("button", { name: `${name} 줄이기` }).click();
    await expect(slider).toHaveAttribute("aria-valuenow", "0");
    await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);

    for (const [key, value, end] of [
      ["End", "100", "max"],
      ["Home", "-100", "min"],
    ] as const) {
      await pressKey(slider, key);
      await expect(slider).toHaveAttribute("aria-valuenow", value);
      await expect(figure).toHaveAttribute("aria-label", new RegExp(`, ${name} ${value},`));
      await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
      // 그리기가 멈춘 뒤 찍는다.
      let after = await page.screenshot({ clip });
      await expect
        .poll(async () => {
          const next = await page.screenshot({ clip });
          const same = next.equals(after);
          after = next;
          return same;
        })
        .toBe(true);
      const regions = allowedRegions(kind, rect.width, rect.height);
      const diff = await diffOutside(page, before, after, regions, 2, 12);
      writeFileSync(`${EVIDENCE}/B5-${kind}-${end}.png`, after);
      writeFileSync(`${EVIDENCE}/B5-${kind}-${end}-diff.png`, Buffer.from(diff.image, "base64"));
      expect(diff.changed, `${name} ${value} 그림이 바뀌어야 한다`).toBeGreaterThan(200);
      expect(diff.outside, `${name} ${value} 띠 밖에서 바뀐 화소`).toBe(0);
    }
    // 다음 항목은 처음 그림에서 시작한다.
    const grow = page.getByRole("button", { name: `${name} 늘리기` });
    for (let i = 0; i < 10; i += 1) await grow.click();
    await expect(slider).toHaveAttribute("aria-valuenow", "0");
    await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  }
  expect(errors).toEqual([]);
});

test("B1: 「곡선 체형」, 「가는 체형」 을 고르면 무대 그림은 몸통 띠와 팔 둘레 안에서만 바뀐다. 팔 굵기와 곧음은 단위 시험과 증거 그림으로 본다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const figure = await openBody(page);
  const rect = await box(figure);
  const clip = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  const before = await page.screenshot({ clip });
  const chips = page.getByRole("radiogroup", { name: "체형 고르기" });
  for (const [name, file] of [
    ["곡선 체형", "curvy"],
    ["가는 체형", "slim"],
  ] as const) {
    await chips.getByRole("radio", { name }).click();
    await expect(figure).toHaveAttribute("aria-label", new RegExp(`, ${name}, `));
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
    // 그리기가 멈춘 뒤 찍는다.
    let after = await page.screenshot({ clip });
    await expect
      .poll(async () => {
        const next = await page.screenshot({ clip });
        const same = next.equals(after);
        after = next;
        return same;
      })
      .toBe(true);
    writeFileSync(`${EVIDENCE}/B1-${file}.png`, after);
    const regions = allowedRegions("torso", rect.width, rect.height);
    const diff = await diffOutside(page, before, after, regions, 2, 12);
    writeFileSync(`${EVIDENCE}/B1-${file}-diff.png`, Buffer.from(diff.image, "base64"));
    expect(diff.changed, `${name} 그림이 바뀌어야 한다`).toBeGreaterThan(200);
    expect(diff.outside, `${name} 몸통 띠와 팔 둘레 밖에서 바뀐 화소`).toBe(0);
  }
  expect(errors).toEqual([]);
});
