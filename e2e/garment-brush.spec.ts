import { expect, test, type Page } from "@playwright/test";

// 「배경을 지웠어요」 의 「지우기」 붓으로 문지른 자리는 그림 알파가 0 이 되고, 「복원」 으로 문지르면 돌아온다.
// 붓 입력은 손가락 화면 좌표에서 면 위치를 빼서 그림 비율 좌표로 바꾼다. 획의 가운데는 지워지고
// 획 굵기 밖은 그대로인지를 보면, 화면에서 문지른 자리와 구운 그림의 자리가 맞는지 알 수 있다.

/** 붓 「보통」 반지름(그림 폭 대비). cutout.tsx 의 BRUSHES 와 같다 */
const BRUSH_RADIUS = 0.03;
/** 획을 긋는 높이(그림 높이 대비)와 가로 구간. 좌우가 뒤집혀도 잡히게 가운데에서 비켜 둔다 */
const LINE_Y = 0.5;
const LINE_FROM = 0.3;
const LINE_TO = 0.55;

// 휴대폰 폭으로 연다. 넓은 화면에서는 그림이 1000px 넘게 커져 수십 px 어긋남이 획 굵기 안에 묻힌다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T12";
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });

const preview = (page: Page) => page.getByTestId("edit-surface").locator("img");

/** 지금 「배경을 지웠어요」 그림에서 비율 좌표 점들의 알파 */
async function alphaAt(page: Page, points: readonly (readonly [number, number])[]) {
  const src = await preview(page).getAttribute("src");
  if (!src) throw new Error("미리보기 그림 주소가 없다");
  return page.evaluate(
    async ({ src, points }) => {
      // e2e 타입에는 DOM 이 없어 쓰는 것만 적는다.
      interface Context2d {
        drawImage(image: unknown, x: number, y: number): void;
        getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
      }
      interface Canvas {
        width: number;
        height: number;
        getContext(kind: "2d"): Context2d | null;
      }
      const page = globalThis as unknown as {
        fetch(url: string): Promise<{ blob(): Promise<unknown> }>;
        createImageBitmap(blob: unknown): Promise<{ width: number; height: number }>;
        document: { createElement(tag: "canvas"): Canvas };
      };
      const image = await page.createImageBitmap(await (await page.fetch(src)).blob());
      const canvas = page.document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas 를 열지 못했다");
      ctx.drawImage(image, 0, 0);
      return points.map(([x, y]) => {
        const px = Math.min(canvas.width - 1, Math.floor(x * canvas.width));
        const py = Math.min(canvas.height - 1, Math.floor(y * canvas.height));
        return ctx.getImageData(px, py, 1, 1).data[3] ?? -1;
      });
    },
    { src, points },
  );
}

/** 그림 위에 가로 획을 긋는다. 좌표는 화면에 보이는 그림 네모 기준 비율이다 */
async function rub(page: Page) {
  await page.getByTestId("edit-surface").scrollIntoViewIfNeeded();
  const box = await preview(page).boundingBox();
  if (!box) throw new Error("미리보기 그림이 화면에 없다");
  const y = box.y + LINE_Y * box.height;
  await page.mouse.move(box.x + LINE_FROM * box.width, y);
  await page.mouse.down();
  await page.mouse.move(box.x + LINE_TO * box.width, y, { steps: 12 });
  await page.mouse.up();
}

/** 도구를 누른 뒤 그 도구용으로 새로 구운 그림이 올라올 때까지 기다린다 */
async function pickTool(page: Page, label: "지우기" | "복원", hint: string) {
  const before = await preview(page).getAttribute("src");
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByText(hint)).toBeVisible();
  await expect.poll(() => preview(page).getAttribute("src")).not.toBe(before);
}

test("「지우기」 로 문지른 자리만 투명해지고 「복원」 으로 문지르면 돌아온다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가" }).last().click();
  const sheet = page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" });
  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "앨범에서 고르기" }).click();
  await (await chooser).setFiles("e2e/fixtures/garments/knit-stripe.jpg");
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();

  await pickTool(page, "지우기", "손가락으로 문질러 지워요");
  await page.getByTestId("edit-surface").scrollIntoViewIfNeeded();
  const box = await preview(page).boundingBox();
  if (!box) throw new Error("미리보기 그림이 화면에 없다");
  // 획 반 굵기를 그림 높이 비율로 바꾼 값. 이 안은 지워지고, 두 배 밖은 그대로여야 한다.
  // 가로로도 획 양 끝 바로 안쪽은 지워지고, 끝에서 반지름 두 배 넘게 떨어진 곳은 그대로여야 한다.
  const half = (BRUSH_RADIUS * box.width) / box.height;
  const inside = [
    [LINE_FROM + 0.01, LINE_Y],
    [0.42, LINE_Y + half / 2],
    [0.48, LINE_Y - half / 2],
    [LINE_TO - 0.01, LINE_Y],
  ] as const;
  const outside = [
    [0.42, LINE_Y + half * 2],
    [0.42, LINE_Y - half * 2],
    [LINE_FROM - BRUSH_RADIUS * 2 - 0.01, LINE_Y],
    [LINE_TO + BRUSH_RADIUS * 2 + 0.01, LINE_Y],
  ] as const;
  const cleared = inside.map(() => 0);
  const solid = inside.map(() => 255);
  // 견본 니트는 이 점들이 모두 옷 위라 처음에는 불투명하다(누끼 WebP 는 옷 위 알파가 254 안팎이다).
  const before = await alphaAt(page, [...inside, ...outside]);
  for (const alpha of before) expect(alpha).toBeGreaterThanOrEqual(250);
  const outsideBefore = before.slice(inside.length);

  const erasedFrom = await preview(page).getAttribute("src");
  await rub(page);
  await expect.poll(() => preview(page).getAttribute("src")).not.toBe(erasedFrom);
  await expect.poll(() => alphaAt(page, inside)).toEqual(cleared);
  expect(await alphaAt(page, outside)).toEqual(outsideBefore);
  await shot(page, "b-web-brush-erased");

  await pickTool(page, "복원", "지운 부분을 문질러 복원해요");
  expect(await alphaAt(page, inside)).toEqual(cleared);
  const restoredFrom = await preview(page).getAttribute("src");
  await rub(page);
  await expect.poll(() => preview(page).getAttribute("src")).not.toBe(restoredFrom);
  // 「복원」 은 그 자리에 원본 사진(JPEG, 알파 255)을 되돌린다.
  await expect.poll(() => alphaAt(page, inside)).toEqual(solid);
  expect(await alphaAt(page, outside)).toEqual(outsideBefore);
  await shot(page, "b-web-brush-restored");
});
