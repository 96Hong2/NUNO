import { expect, test } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { poster } from "./server-posts";

// 피드가 도착할 때 화면이 밀리지 않는지. 기대값은 docs/plans/plan_UX46.md 의 DoD N1, N2 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

test("N1, N2: 피드를 읽는 동안과 읽은 뒤 「내 룩북」 줄이 같은 자리이고, 누르고 있던 버튼이 눌린다", async ({
  page,
}) => {
  const { post } = await poster(page, "올린이");
  await post("자리 볼 글");
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/feed?*", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/home");
  const mine = page.getByRole("button", { name: "내 룩북" });
  await expect(page.getByRole("progressbar", { name: "목록을 불러오는 중" })).toBeVisible();
  await mine.scrollIntoViewIfNeeded();
  const before = await mine.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  release();
  await expect(page.getByTestId("feed-hero")).toBeVisible();
  expect(await mine.boundingBox()).toEqual(before);
  await page.mouse.up();
  await expect(page.getByRole("dialog", { name: "내 룩북" })).toBeVisible();
});

test("N3, N4: 다시 켜면 챌린지를 읽기 전에도 「챌린지」 버튼이 제자리에 있고, 읽지 못하면 누를 때 알린다", async ({
  page,
}) => {
  await signInWithGold(page, 1);
  await page.goto("/home");
  const challenge = page.getByRole("button", { name: "챌린지", exact: true });
  const lookbook = page.getByRole("button", { name: "룩북", exact: true });
  await expect(challenge).toBeVisible();
  const before = await lookbook.boundingBox();

  const current = "**/v1/challenges/current";
  await page.route(current, () => undefined);
  await page.goto("/home");
  await expect(challenge).toBeVisible();
  expect(await lookbook.boundingBox()).toEqual(before);

  await page.unroute(current);
  await page.route(current, (route) => route.abort("internetdisconnected"));
  await page.goto("/home");
  await challenge.click();
  await expect(page.getByRole("alert").last()).toContainText(
    "챌린지를 불러오지 못했어요. 다시 시도해 주세요",
  );

  await page.unroute(current);
  await challenge.click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
});

test("N7: 「이번 주 주목받는 유저」 를 읽는 동안과 읽은 뒤 탐색의 탭 줄이 같은 자리다", async ({
  page,
  browser,
}) => {
  const context = await browser.newContext();
  const author = await poster(await context.newPage(), "올린이");
  await author.post("주목받을 글");
  await context.close();
  await signInWithGold(page, 1);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/explore/creators", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/explore");
  const coordi = page.getByRole("tab", { name: "코디", exact: true });
  await expect(page.getByTestId("explore-recommended")).toBeVisible();
  const before = await coordi.boundingBox();
  release();
  await expect(
    page
      .getByTestId("explore-screen")
      .getByRole("button", { name: /^올린이.* 프로필 보기$/ })
      .first(),
  ).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await coordi.boundingBox()).toEqual(before);
});
