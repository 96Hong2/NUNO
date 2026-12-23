import { expect, test, type Page } from "@playwright/test";
import { lookbookWith, saveLooks, signInWithGold } from "./server-looks";

// 「검색」 과 공개 범위 시트가 서버를 기다리거나 읽지 못했을 때. 기대값은 docs/plans/plan_UX55.md 의 DoD 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

const lookup = async (page: Page, query: string) => {
  await page.getByRole("textbox", { name: "검색어" }).fill(query);
  await page.getByRole("button", { name: "검색", exact: true }).click();
};

test("R1, R2: 서버 룩북을 기다리는 동안에도 휴대폰의 옷이 먼저 보이고, 룩북은 도착하면 더해진다", async ({
  page,
}) => {
  const token = await signInWithGold(page, 4);
  await lookbookWith(page, token, "코트 모음", []);
  await lookbookWith(page, token, "제주 여행", []);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/lookbooks", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/search");
  await lookup(page, "코트");
  await page.getByRole("tab", { name: /^상품 [1-9]/ }).click();
  await expect(page.getByRole("button", { name: COAT.name, exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^룩북/ })).toHaveCount(0);

  // 휴대폰에 없는 말은 룩북을 다 볼 때까지 없다고 하지 않는다
  await lookup(page, "제주");
  await expect(page.getByRole("progressbar", { name: "룩북을 불러오는 중" })).toBeVisible();
  await expect(page.getByText("「제주」 결과가 없어요.")).toHaveCount(0);
  release();
  await expect(page.getByRole("tab", { name: "룩북 1", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("button", { name: "룩북 제주 여행", exact: true })).toBeVisible();
});

test("R3: 룩북을 읽지 못하면 알리고, 「다시 시도」 를 누르면 찾는다", async ({ page }) => {
  const token = await signInWithGold(page, 4);
  await lookbookWith(page, token, "제주 여행", []);
  await page.route("**/v1/lookbooks", (route) => route.abort("internetdisconnected"));
  await page.goto("/search");
  await lookup(page, "제주");
  await expect(page.getByText("룩북을 불러오지 못했어요", { exact: true })).toBeVisible();
  await expect(page.getByText("「제주」 결과가 없어요.")).toHaveCount(0);
  await page.unroute("**/v1/lookbooks");
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.getByRole("button", { name: "룩북 제주 여행", exact: true })).toBeVisible();
  await expect(page.getByText("룩북을 불러오지 못했어요", { exact: true })).toHaveCount(0);
});

test("R4: 공개 범위 시트는 룩을 읽지 못하면 알리고, 「다시 시도」 를 누르면 고를 수 있다", async ({
  page,
}) => {
  const token = await signInWithGold(page, 4);
  await lookbookWith(page, token, "겨울 출근", await saveLooks(page, token, [COAT]));
  await page.goto("/fitting/lookbook");
  const pill = page.getByRole("button", { name: /^겨울 출근 공개 범위, / });
  await expect(pill).toBeVisible();
  const one = /\/v1\/looks\?lookbook=(?!all)/;
  await page.route(one, (route) => route.abort("internetdisconnected"));
  await pill.click();
  const sheet = page.getByRole("dialog", { name: "「겨울 출근」 공개 범위" });
  await sheet.getByRole("radio", { name: "일부 공개" }).click();
  await expect(sheet.getByText("일부 룩을 불러오지 못했어요", { exact: true })).toBeVisible();
  await page.unroute(one);
  await sheet.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(sheet.getByRole("checkbox", { name: "공개할 룩 1" })).toBeVisible();
});
