import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 홈 무대 기본 코디 그림의 뚜렷함과 메이크업 덧그림 순서. 기대값은 plan_UX14 DoD(H3, H5)에서 가져온다.
// UX14_SHOTS 를 주면 그 폴더에 찍는다. 바꾸기 전 화면을 같은 순서로 찍어 견줄 때 쓴다.
const EVIDENCE = process.env.UX14_SHOTS ?? "docs/plans/evidence/UX14";
const DENSITY = 3;

test.use({
  viewport: { width: 402, height: 874 },
  deviceScaleFactor: DENSITY,
  actionTimeout: 10_000,
});
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

const homeOutfit = (page: Page, name: string) =>
  page.getByTestId("home-stage").getByRole("img", { name: `${name} 기본 코디`, exact: true });

/** 그림을 다 받은 뒤 원래 크기와 화면에 그려진 자리 */
async function drawnImage(image: Locator) {
  const natural = () =>
    image.evaluate((node) => {
      const img = node as unknown as {
        complete: boolean;
        naturalWidth: number;
        naturalHeight: number;
      };
      return { width: img.complete ? img.naturalWidth : 0, height: img.naturalHeight };
    });
  await expect.poll(async () => (await natural()).width).toBeGreaterThan(0);
  const box = await image.boundingBox();
  if (!box) throw new Error("홈 무대 그림이 그려지지 않았어요");
  return { natural: await natural(), box };
}

/** 무대에 그려진 그림이 3배 밀도 화면을 채울 만큼 크고, 기본 사진과 비율이 같은지 본 뒤 찍는다 */
async function expectSharpStage(page: Page, name: string, file: string) {
  const { natural, box } = await drawnImage(homeOutfit(page, name).locator("img").first());
  await page.getByTestId("home-stage").screenshot({ path: `${EVIDENCE}/${file}.png` });
  expect.soft(natural.width).toBeGreaterThanOrEqual(Math.floor(box.width * DENSITY));
  expect.soft(natural.width / natural.height).toBeCloseTo(900 / 1205, 3);
}

/** 유나를 대표로 정하고 「일자 앞머리」 와 「핑크 블러셔」 를 저장한다 */
async function styleYuna(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "트윈" }).click();
  await page
    .getByRole("radiogroup", { name: "트윈 목록" })
    .getByRole("radio", { name: "유나" })
    .click();
  await expect(page.getByText("유나 162cm", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "대표로 설정" }).click();
  await page
    .getByRole("button", { name: "트윈 꾸미기", exact: true })
    .and(page.locator(":not([inert] *)"))
    .click();
  const tabs = page.getByRole("tablist", { name: "꾸미기 항목" });
  await tabs.getByRole("tab", { name: "헤어", exact: true }).click();
  await page
    .getByRole("radiogroup", { name: "헤어" })
    .getByRole("radio", { name: "일자 앞머리" })
    .click();
  await tabs.getByRole("tab", { name: "메이크업", exact: true }).click();
  await page
    .getByRole("radiogroup", { name: "메이크업" })
    .getByRole("radio", { name: "핑크 블러셔" })
    .click();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("트윈을 저장했어요");
}

test("H3: 홈 무대의 하린, 루루, 헤어와 메이크업을 바꾼 유나 그림이 3배 밀도 화면을 채운다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await expectSharpStage(page, "하린", "H3-harin");
  await page.getByRole("button", { name: "트윈 바꾸기" }).click();
  await page.getByRole("radiogroup", { name: "트윈" }).getByRole("radio", { name: "루루" }).click();
  await expectSharpStage(page, "루루", "H3-lulu");
  await styleYuna(page);
  await page.goto("/");
  await expect(homeOutfit(page, "유나").locator("img")).toHaveCount(2);
  await expectSharpStage(page, "유나", "H3-yuna-styled");
});

test("H5: 코디 그림을 늦게 받아도 메이크업 덧그림이 먼저 보이지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  await styleYuna(page);
  // 앱을 열면 기본 머리 그림을 받다가 저장한 헤어 그림으로 바뀐다. 그림 펴기를 늦춰, 앞 그림이 바뀐 뒤에 열린
  // 것으로 끝나게 한다. 이때도 새 그림이 열린 것으로 보면 안 된다.
  await page.addInitScript(() => {
    const proto = (
      globalThis as unknown as {
        HTMLImageElement: { prototype: { decode: (this: unknown) => Promise<void> } };
      }
    ).HTMLImageElement.prototype;
    const decode = proto.decode;
    proto.decode = function (this: unknown) {
      return new Promise<void>((done) => setTimeout(done, 500)).then(() => decode.call(this));
    };
  });
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  const outfit = (url: URL) =>
    /hime-bang/.test(decodeURIComponent(url.href)) && /outfit\./.test(url.href);
  await page.route(outfit, async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest((request) => outfit(new URL(request.url())));
  await page.goto("/");
  await asked;
  const images = homeOutfit(page, "유나").locator("img");
  await expect(images).toHaveCount(1);
  // 덧그림이 뒤늦게라도 붙지 않는지 잠깐 지켜본다.
  await page.waitForTimeout(1_000);
  await expect(images).toHaveCount(1);
  release();
  await expect(images).toHaveCount(2);
});
