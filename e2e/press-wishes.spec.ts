import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { send } from "./server-posts";

// 찜을 이어서 누를 때 버려지거나 되살아나지 않는지. 기대값은 docs/plans/plan_UX43.md 의 DoD Z1~Z3 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

/** 찜하고 해제하는 요청을 1초 늦춘다. 통신이 느린 곳을 흉내 낸다 */
const slowWishes = (page: Page) =>
  page.route("**/v1/me/wishlist/*/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
const heart = (page: Page, name: string, on: boolean) =>
  page.getByRole("button", { name: `${name} ${on ? "찜 해제" : "찜하기"}` });

test("Z1: 트윈 마켓에서 하트 둘을 이어 누르면 둘 다 찜한다", async ({ page }) => {
  await signInWithGold(page, 1);
  await page.goto("/twin-market");
  await expect(heart(page, "물결 웨이브", false)).toBeVisible();
  await slowWishes(page);
  await heart(page, "물결 웨이브", false).click();
  await heart(page, "긴 생머리", false).click();
  await expect(heart(page, "물결 웨이브", true)).toBeVisible();
  await expect(heart(page, "긴 생머리", true)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(heart(page, "물결 웨이브", true)).toBeVisible();
  await expect(heart(page, "긴 생머리", true)).toBeVisible();
});

test("Z2: 옷 상세에서 찜하자마자 해제하면 해제한 하트와 처음 수가 남는다", async ({ page }) => {
  await signInWithGold(page, 1);
  await page.goto("/garment/sample/w24");
  const count = page.getByTestId("wish-count");
  await expect(page.getByRole("button", { name: "찜하기", exact: true })).toBeVisible();
  const start = await count.innerText();
  await slowWishes(page);
  await page.getByRole("button", { name: "찜하기", exact: true }).click();
  await page.getByRole("button", { name: "찜 해제", exact: true }).click();
  await expect(page.getByRole("alert").last()).toContainText("찜을 해제했어요");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByRole("button", { name: "찜하기", exact: true })).toBeVisible();
  await expect(count).toHaveText(start);
});

test("Z3: 찜 탭에서 둘을 이어 해제하다 하나가 실패하면 그 하나만 돌아온다", async ({ page }) => {
  const token = await signInWithGold(page, 1);
  await send(page, token, "PUT", "/v1/me/wishlist/sample/w21");
  await send(page, token, "PUT", "/v1/me/wishlist/sample/w24");
  await page.goto("/wish?tab=sample");
  const cards = page.getByTestId("wish-item-card");
  await expect(cards).toHaveCount(2);
  await page.route("**/v1/me/wishlist/sample/w21", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.fulfill({ status: 500, json: {} });
  });
  await heart(page, "그레이 더블 울 하프코트", true).click();
  await heart(page, "블랙 단추 스트랩 롱부츠", true).click();
  await expect(cards).toHaveCount(0);
  await expect(page.getByRole("alert").last()).toContainText("찜을 해제하지 못했어요");
  await expect(cards).toHaveCount(1);
  await expect(heart(page, "그레이 더블 울 하프코트", true)).toBeVisible();
  await page.reload();
  await expect(cards).toHaveCount(1);
  await expect(heart(page, "그레이 더블 울 하프코트", true)).toBeVisible();
});
