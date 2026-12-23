import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { poster } from "./server-posts";

// 보고 있는 탭을 다시 누르면 맨 위로 가는지. 기대값은 docs/plans/plan_UX41.md 의 DoD X1~X3 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const run = crypto.randomUUID().slice(0, 4);
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });

/** 화면에 보이는 세로 스크롤 가운데 가장 많이 내려간 자리 */
const scrolled = (page: Page) =>
  page.evaluate<number>(
    `Math.max(0, ...[...document.querySelectorAll("div")]
      .filter((el) => !el.closest("[inert]") && el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.scrollTop))`,
  );

async function scrollDown(page: Page) {
  await page.mouse.move(195, 500);
  await expect(async () => {
    await page.mouse.wheel(0, 900);
    expect(await scrolled(page)).toBeGreaterThan(400);
  }).toPass({ timeout: 20_000 });
  // 다음 쪽이 붙고 스크롤이 멎기를 기다린다.
  await page.waitForLoadState("networkidle");
}

test("X1, X2, X3: 홈과 탐색을 내려 보다가 같은 탭을 다시 누르면 맨 위로 가고, 다른 탭에 다녀오면 보던 자리다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  // 탐색 「추천」 은 내 게시물을 빼므로 다른 계정이 올린다.
  const context = await browser.newContext();
  const author = await poster(await context.newPage(), "올린이");
  for (let i = 1; i <= 12; i += 1) await author.post(`${i}번째 글 ${run}`);
  await context.close();
  await signInWithGold(page, 1);

  await page.goto("/home");
  await expect(page.getByRole("button", { name: /게시물 보기$/ }).first()).toBeVisible();
  await scrollDown(page);
  const home = await scrolled(page);
  await tab(page, "탐색").click();
  await expect(page.getByRole("tab", { name: "추천", exact: true, selected: true })).toBeVisible();
  await tab(page, "홈").click();
  await expect.poll(() => scrolled(page)).toBe(home);
  await tab(page, "홈").click();
  await expect.poll(() => scrolled(page)).toBe(0);

  await tab(page, "탐색").click();
  await expect(page.getByTestId("explore-screen")).toBeVisible();
  await scrollDown(page);
  const explore = await scrolled(page);
  await tab(page, "홈").click();
  await tab(page, "탐색").click();
  await expect.poll(() => scrolled(page)).toBe(explore);
  await tab(page, "탐색").click();
  await expect.poll(() => scrolled(page)).toBe(0);
});
