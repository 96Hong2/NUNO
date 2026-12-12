import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 plan_UX9 DoD U1, U2, U4, U6, U8, U9 와 그 항목 표에서 가져온다.
// 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX9";
const DEFAULT_LABEL =
  "얼굴 폭 0, 눈 크기 0, 처음 체형, 어깨 폭 0, 좌우 100%, 위아래 100%, 키 162cm";

/** plan_UX9 U4 항목 표: 탭마다 항목 칩 이름과 막대 양 끝 글자 */
const FACE_PARTS: { tab: string; items: [string, string, string][] }[] = [
  {
    tab: "얼굴형",
    items: [
      ["얼굴 폭", "갸름하게", "넓게"],
      ["광대", "좁게", "넓게"],
      ["턱선", "갸름하게", "넓게"],
      ["턱 끝", "뾰족하게", "둥글게"],
      ["턱 길이", "짧게", "길게"],
      ["중안부", "짧게", "길게"],
    ],
  },
  {
    tab: "눈",
    items: [
      ["눈 크기", "작게", "크게"],
      ["눈 가로", "짧게", "길게"],
      ["눈 세로", "가늘게", "둥글게"],
      ["눈 간격", "좁게", "넓게"],
      ["눈꼬리", "내려가게", "올라가게"],
    ],
  },
  {
    tab: "코",
    items: [
      ["코 크기", "작게", "크게"],
      ["콧볼", "좁게", "넓게"],
      ["코 길이", "짧게", "길게"],
    ],
  },
  {
    tab: "입",
    items: [
      ["입 크기", "작게", "크게"],
      ["입 너비", "좁게", "넓게"],
      ["입술 두께", "얇게", "도톰하게"],
      ["인중 길이", "짧게", "길게"],
      ["입꼬리", "내려가게", "올라가게"],
    ],
  },
];

// Face Mesh 얼굴 윤곽 점 번호
const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
  176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];

interface Landmarks {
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

const editTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  await expect(figure.locator("canvas")).toBeVisible();
  return figure;
}

async function openEdit(page: Page): Promise<Locator> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page
    .getByRole("tablist", { name: "피팅룸 칸" })
    .getByRole("tab", { name: "트윈", exact: true })
    .click();
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  await expect(page).toHaveURL(/\/twin\/edit\?twin=harin&tab=face$/);
  return readyFigure(page, "twin-edit-figure");
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("화면에 그려지지 않았어요");
  return rect;
}

/** 무대에서 그림이 보이는 자리. 위쪽 배지와 아래 단추 줄은 뺀다 */
async function stageClip(page: Page) {
  const stage = await box(page.getByTestId("twin-edit-zoom").locator("xpath=../.."));
  return { x: stage.x, y: stage.y + 56, width: stage.width, height: stage.height - 56 - 64 };
}

/**
 * 하린 얼굴 윤곽을 그 둘레 상자 가운데에서 scale 배로 키운 다각형의 화면 좌표.
 * 「twin-edit-subject」 는 얼굴 점과 몸 점을 감싼 사각이라, 사진 비율 좌표를 그 사각에 펼쳐 화면 좌표를 얻는다.
 */
async function ovalOnScreen(page: Page, scale: number) {
  const subject = await box(page.getByTestId("twin-edit-subject"));
  const points = [...HARIN.face, ...HARIN.pose].map((p) => ({
    x: Math.min(1, Math.max(0, p[0]!)),
    y: Math.min(1, Math.max(0, p[1]!)),
  }));
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  const ring = FACE_OVAL.map((i) => ({
    x: subject.x + ((HARIN.face[i]![0]! - minX) / (maxX - minX)) * subject.width,
    y: subject.y + ((HARIN.face[i]![1]! - minY) / (maxY - minY)) * subject.height,
  }));
  const cx = (Math.min(...ring.map((p) => p.x)) + Math.max(...ring.map((p) => p.x))) / 2;
  const cy = (Math.min(...ring.map((p) => p.y)) + Math.max(...ring.map((p) => p.y))) / 2;
  return ring.map((p) => ({ x: cx + (p.x - cx) * scale, y: cy + (p.y - cy) * scale }));
}

/**
 * 두 화면 사진의 화소 차이를 브라우저 캔버스로 잰다. 바뀐 화소를 빨갛게 칠하고 다각형을 그린 그림과,
 * 다각형 밖에서 tolerance 화소보다 멀리 떨어져 바뀐 화소 수를 돌려준다.
 */
async function diffOutside(
  page: Page,
  before: Buffer,
  after: Buffer,
  polygon: { x: number; y: number }[],
  tolerance: number,
) {
  return page.evaluate(
    async ({ a, b, polygon, tolerance }) => {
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
      const two = marked.data;
      const inside = (x: number, y: number) => {
        let hit = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
          const p = polygon[i]!;
          const q = polygon[j]!;
          if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) hit = !hit;
        }
        return hit;
      };
      const edgeDistance = (x: number, y: number) => {
        let best = Infinity;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
          const p = polygon[i]!;
          const q = polygon[j]!;
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const t = Math.max(
            0,
            Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy)),
          );
          best = Math.min(best, Math.hypot(x - (p.x + t * dx), y - (p.y + t * dy)));
        }
        return best;
      };
      // 바뀐 화소는 뒤 그림의 ImageData 에 바로 칠하고, 견주기는 칠하기 전 사본으로 한다.
      const marks = two;
      const after = new Uint8ClampedArray(two.data);
      let changed = 0;
      let outside = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const k = (y * width + x) * 4;
          const differs =
            one.data[k] !== after[k] ||
            one.data[k + 1] !== after[k + 1] ||
            one.data[k + 2] !== after[k + 2];
          if (!differs) continue;
          changed += 1;
          marks.data[k] = 255;
          marks.data[k + 1] = 0;
          marks.data[k + 2] = 0;
          if (!inside(x + 0.5, y + 0.5) && edgeDistance(x + 0.5, y + 0.5) > tolerance) outside += 1;
        }
      }
      const context = marked.context;
      context.putImageData(marks, 0, 0);
      context.strokeStyle = "#0a84ff";
      context.lineWidth = 2;
      context.beginPath();
      polygon.forEach((p, i) => (i === 0 ? context.moveTo(p.x, p.y) : context.lineTo(p.x, p.y)));
      context.closePath();
      context.stroke();
      const blob = await marked.canvas.convertToBlob({ type: "image/png" });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = "";
      for (const byte of bytes) text += String.fromCharCode(byte);
      return { changed, outside, image: btoa(text) };
    },
    { a: before.toString("base64"), b: after.toString("base64"), polygon, tolerance },
  );
}

async function slider(page: Page, name: string) {
  const handle = page.getByRole("slider", { name, exact: true });
  await expect(handle).toBeVisible();
  return handle;
}

test("U1, U2: 「얼굴 폭」 양 끝 그림은 기본 그림과 얼굴 윤곽 1.45배 다각형 밖에서 같다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const figure = await openEdit(page);
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  const clip = await stageClip(page);
  const before = await page.screenshot({ clip });
  // 같은 상태를 두 번 찍어 그리기 잡음이 없는지 먼저 본다.
  expect((await page.screenshot({ clip })).equals(before)).toBe(true);
  const polygon = (await ovalOnScreen(page, 1.45)).map((p) => ({
    x: p.x - clip.x,
    y: p.y - clip.y,
  }));

  const width = await slider(page, "얼굴 폭");
  // 그물 한 칸(원본 약 2px)이 걸친 삼각형은 다각형 밖까지 화소가 바뀔 수 있어, 화면에서 원본 2px 만큼 여유를 둔다.
  const subject = await box(page.getByTestId("twin-edit-subject"));
  const xs = [...HARIN.face, ...HARIN.pose].map((p) => p[0]!);
  const pxPerSource = subject.width / ((Math.max(...xs) - Math.min(...xs)) * 900);
  const tolerance = 2 * pxPerSource + 1;
  for (const [key, value] of [
    ["End", 100],
    ["Home", -100],
  ] as const) {
    await width.focus();
    await page.keyboard.press(key);
    await expect(figure).toHaveAttribute("aria-label", new RegExp(`^얼굴 폭 ${value}, 눈 크기 0,`));
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
    const after = await page.screenshot({ clip });
    const result = await diffOutside(page, before, after, polygon, tolerance);
    writeFileSync(
      `${EVIDENCE}/U1-face-width-${value}-diff.png`,
      Buffer.from(result.image, "base64"),
    );
    await page.screenshot({ path: `${EVIDENCE}/U2-face-width-${value}.png` });
    expect(result.changed).toBeGreaterThan(0);
    expect(result.outside).toBe(0);
  }
  expect(errors).toEqual([]);
});

test("U4, U6, U8, U9: 「얼굴형」, 「눈」, 「코」, 「입」 항목을 양 끝까지 밀면 그 항목 값으로 그림이 바뀌고, 비교, 되돌리기, 저장이 된다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  mkdirSync(EVIDENCE, { recursive: true });
  const figure = await openEdit(page);
  await expect(editTab(page, "코")).toBeVisible();
  await expect(editTab(page, "입")).toBeVisible();

  for (const { tab, items } of FACE_PARTS) {
    await editTab(page, tab).click();
    await expect(editTab(page, tab)).toHaveAttribute("aria-selected", "true");
    // 얼굴 탭은 모두 얼굴을 크게 맞춘다.
    await expect
      .poll(async () => (await box(page.getByTestId("twin-edit-subject"))).width)
      .toBeGreaterThan(390);
    const chips = page.getByRole("tablist", { name: "조절 항목" }).getByRole("tab");
    await expect(chips).toHaveText(items.map(([label]) => label));
    const clip = await stageClip(page);
    const before = await page.screenshot({ clip });
    for (const [label, low, high] of items) {
      await page
        .getByRole("tablist", { name: "조절 항목" })
        .getByRole("tab", { name: label })
        .click();
      const handle = await slider(page, label);
      await expect(handle).toHaveAttribute("aria-valuemin", "-100");
      await expect(handle).toHaveAttribute("aria-valuemax", "100");
      await expect(page.getByText(low, { exact: true })).toBeVisible();
      await expect(page.getByText(high, { exact: true })).toBeVisible();
      await handle.focus();
      // U6: 화살표 한 번은 1 칸이다.
      await page.keyboard.press("ArrowRight");
      await expect(handle).toHaveAttribute("aria-valuenow", "1");
      await expect(handle.getByText("+1", { exact: true })).toBeVisible();
      await page.keyboard.press("End");
      await expect(handle).toHaveAttribute("aria-valuenow", "100");
      await expect(figure).toHaveAttribute("aria-label", new RegExp(`(^|, )${label} 100(,|$)`));
      await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
      await page.screenshot({ path: `${EVIDENCE}/U4-${tab}-${label}+100.png`, clip });
      await page.keyboard.press("Home");
      await expect(handle).toHaveAttribute("aria-valuenow", "-100");
      await expect(handle.getByText("-100", { exact: true })).toBeVisible();
      await expect(figure).toHaveAttribute("aria-label", new RegExp(`(^|, )${label} -100(,|$)`));
      await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(false);
      await page.screenshot({ path: `${EVIDENCE}/U4-${tab}-${label}-100.png`, clip });
      // Page Up 열 번이면 처음 값이다.
      for (let i = 0; i < 10; i += 1) await page.keyboard.press("PageUp");
      await expect(handle).toHaveAttribute("aria-valuenow", "0");
      await expect(handle.getByText("기본", { exact: true })).toBeVisible();
    }
    await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
    await expect.poll(async () => (await page.screenshot({ clip })).equals(before)).toBe(true);
  }

  // U8: 「코 크기」 와 「입꼬리」 를 바꾼다. 「처음과 비교」 는 누르는 동안만 처음 모습이다.
  await editTab(page, "코").click();
  await page
    .getByRole("tablist", { name: "조절 항목" })
    .getByRole("tab", { name: "코 크기" })
    .click();
  await (await slider(page, "코 크기")).focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("PageUp");
  await editTab(page, "입").click();
  await page
    .getByRole("tablist", { name: "조절 항목" })
    .getByRole("tab", { name: "입꼬리" })
    .click();
  await (await slider(page, "입꼬리")).focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("PageUp");
  const decorated = /^얼굴 폭 0, 눈 크기 0, 코 크기 40, 입꼬리 60, 처음 체형,/;
  await expect(figure).toHaveAttribute("aria-label", decorated);

  const compare = page.getByRole("button", { name: "처음과 비교" });
  await compare.hover();
  await page.mouse.down();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await page.screenshot({ path: `${EVIDENCE}/U8-compare.png` });
  await page.mouse.up();
  await expect(figure).toHaveAttribute("aria-label", decorated);

  // 「되돌리기」 는 앞 값으로 한 칸씩 돌아간다. Page Up 한 번이 한 칸이다.
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(figure).toHaveAttribute("aria-label", /, 코 크기 40, 입꼬리 50, /);
  await (await slider(page, "입꼬리")).focus();
  await page.keyboard.press("PageUp");
  await expect(figure).toHaveAttribute("aria-label", decorated);

  // 「기본 모습」 탭의 「기본값으로」 는 새 항목도 처음 값으로 돌리고, 「되돌리기」 한 번에 바꾼 값이 돌아온다.
  await editTab(page, "기본 모습").click();
  await page.getByRole("button", { name: "기본값으로" }).click();
  await expect(figure).toHaveAttribute("aria-label", DEFAULT_LABEL);
  await page.getByRole("button", { name: "되돌리기" }).click();
  await expect(figure).toHaveAttribute("aria-label", decorated);

  // 저장하지 않고 나가려 하면 묻는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  const leave = page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "계속 꾸미기" }).click();

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
  await page.screenshot({ path: `${EVIDENCE}/U8-saved.png` });

  // U9: 「트윈」 칸과 새로고침 뒤 다시 연 꾸미기 화면이 저장한 값으로 그린다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute(
    "aria-label",
    decorated,
  );
  await page.reload();
  await expect(await readyFigure(page, "twin-cell-figure")).toHaveAttribute(
    "aria-label",
    decorated,
  );
  await page.screenshot({ path: `${EVIDENCE}/U9-twin-cell.png` });
  // 「트윈」 칸 바로가기는 「얼굴형」, 「눈」, 「체형」 셋이다. 다시 열어도 저장한 값이다.
  await page.getByRole("button", { name: "얼굴형", exact: true }).click();
  await expect(await readyFigure(page, "twin-edit-figure")).toHaveAttribute(
    "aria-label",
    decorated,
  );

  // 「코디」 무대도 같은 꾸민 값으로 트윈을 그린다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await page
    .getByRole("tablist", { name: "피팅룸 칸" })
    .getByRole("tab", { name: "코디", exact: true })
    .click();
  await expect(await readyFigure(page, "coordi-stage-figure")).toHaveAttribute(
    "aria-label",
    decorated,
  );
  await page.screenshot({ path: `${EVIDENCE}/U9-coordi-stage.png` });
  expect(errors).toEqual([]);
});
