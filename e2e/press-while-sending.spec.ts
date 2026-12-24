import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { poster } from "./server-posts";

// 앞서 누른 것을 서버에 보내는 중에 또 누른 것이 버려지지 않는지. 기대값은 docs/plans/plan_UX42.md 의 DoD Y1~Y3 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const run = crypto.randomUUID().slice(0, 4);

/** 이 주소로 가는 요청을 1초 늦춘다. 통신이 느린 곳을 흉내 낸다 */
const slow = (page: Page, url: string) =>
  page.route(url, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });

const searchFor = async (page: Page, words: string) => {
  await page.goto("/explore-search");
  const input = page.getByRole("textbox", { name: "검색어" });
  await input.fill(words);
  await input.press("Enter");
};

test("Y1, Y2: 하트와 저장은 보내는 중에 다시 눌러도 마지막으로 누른 값이 화면과 서버에 남는다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const author = await poster(await context.newPage(), "올린이");
  const postId = await author.post(`빨리 누를 글 ${run}`);
  await context.close();
  await signInWithGold(page, 1);

  await page.goto(`/post/${postId}`);
  const like = page.getByTestId("post-like");
  const save = page.getByTestId("post-save");
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await slow(page, `**/v1/posts/${postId}/like`);
  await slow(page, `**/v1/posts/${postId}/save`);

  // 켜자마자 끄고, 그 사이에 사진을 두 번 누른다. 마지막은 켜짐이다.
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "이 사진의 옷 보기" }).dblclick();
  await expect(like).toHaveAttribute("aria-pressed", "true");

  // 저장은 켜자마자 끈다. 마지막은 꺼짐이고 알림도 마지막 값만 말한다.
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("alert").last()).toContainText("게시물 저장을 취소했어요");

  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(save).toHaveAttribute("aria-pressed", "false");
});

test("Y3: 유저 검색에서 한 사람을 팔로우하는 동안 다른 사람도 팔로우할 수 있다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const seeds = await context.newPage();
  await poster(seeds, `빠른${run}가`);
  await poster(seeds, `빠른${run}나`);
  await context.close();
  await signInWithGold(page, 1);
  await slow(page, "**/v1/users/*/follow");

  const both = async () => {
    await searchFor(page, `빠른${run}`);
    const results = page.getByRole("tablist", { name: "검색 결과" });
    await results.getByRole("tab", { name: "유저 2" }).click();
    return page.getByRole("button", { name: new RegExp(`^빠른${run}.* (팔로우|팔로잉)$`) });
  };
  const buttons = await both();
  await expect(buttons).toHaveCount(2);
  await buttons.nth(0).click();
  await buttons.nth(1).click();
  await expect(buttons.nth(0)).toHaveText("팔로잉");
  await expect(buttons.nth(1)).toHaveText("팔로잉");
  await page.waitForLoadState("networkidle");
  const again = await both();
  await expect(again.nth(0)).toHaveText("팔로잉");
  await expect(again.nth(1)).toHaveText("팔로잉");
});
