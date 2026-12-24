import { expect, test, type Page } from "@playwright/test";
import { poster, send } from "./server-posts";

// 다른 앱에 다녀왔을 때 보던 화면. 기대값은 docs/plans/plan_UX31.md 의 DoD R1~R4 문장이다.
// 웹에서는 브라우저 탭이 가려졌다가 보이는 것이 앱이 뒤로 갔다가 앞으로 오는 것과 같다.
test.use({ viewport: { width: 390, height: 844 } });

const run = crypto.randomUUID().slice(0, 4);
const live = ":not([inert] *)";
const card = (page: Page, title: string) =>
  page
    .getByRole("button", { name: `${title} 게시물 보기` })
    .and(page.locator(live))
    .first();

const setVisibility = (state: "hidden" | "visible") => `
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "${state}" });
  document.dispatchEvent(new Event("visibilitychange"));
`;

/** 앱을 뒤로 보낸다 */
const leave = (page: Page) => page.evaluate(setVisibility("hidden"));

/** minutes 분이 지난 것으로 하고 앱을 앞으로 가져온다 */
const comeBack = (page: Page, minutes: number) =>
  page.evaluate(`{
    const now = Date.now.bind(Date);
    Date.now = () => now() + ${minutes * 60_000};
    ${setVisibility("visible")}
  }`);

const settled = (page: Page) => page.waitForLoadState("networkidle");

test("R1, R2, R3: 홈에 돌아왔을 때 5분이 지났으면 새 게시물이 보이고, 읽지 못하면 보던 피드가 남는다", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await poster(page, "보는이");
  const context = await browser.newContext();
  const author = await poster(await context.newPage(), "올린이");
  await author.post(`먼저 올린 글 ${run}`);
  await page.goto("/home");
  await expect(card(page, `먼저 올린 글 ${run}`)).toBeVisible();
  await settled(page);

  // 5분 안에 돌아오면 피드를 읽지 않는다.
  let feedReads = 0;
  page.on("request", (request) => {
    if (request.url().includes("/v1/feed?")) feedReads += 1;
  });
  await leave(page);
  await author.post(`나중 올린 글 ${run}`);
  await comeBack(page, 4);
  await page.waitForTimeout(1_000);
  await settled(page);
  expect(feedReads).toBe(0);
  await expect(card(page, `나중 올린 글 ${run}`)).toHaveCount(0);

  // 모두 6분이 지난 뒤 돌아오면 다시 읽는다.
  await leave(page);
  await comeBack(page, 2);
  await expect(card(page, `나중 올린 글 ${run}`)).toBeVisible();
  await expect(card(page, `먼저 올린 글 ${run}`)).toBeVisible();

  await settled(page);
  await leave(page);
  await page.route("**/v1/**", (route) => route.abort("internetdisconnected"));
  const refused = page.waitForEvent("requestfailed", (request) =>
    request.url().includes("/v1/feed?"),
  );
  await comeBack(page, 6);
  await refused;
  await settled(page);
  await expect(card(page, `나중 올린 글 ${run}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 불러오기" })).toHaveCount(0);
  await context.close();
});

test("R4: 알림, 찜, 「트윈 마켓」, 「내 공유 링크」 와 홈의 빨간 점은 돌아와 읽지 못해도 보던 대로 남는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, lookId } = await poster(page, "보는이");
  await send(page, token, "PUT", "/v1/me/wishlist/sample/w05");
  await send(page, token, "POST", "/v1/share-links", {
    lookId,
    clientRequestId: crypto.randomUUID(),
  });

  const screens = [
    { path: "/home", read: "/v1/notifications", shown: page.getByTestId("bell-unread") },
    {
      path: "/notifications",
      read: "/v1/notifications",
      shown: page.getByTestId("unread-dot").first(),
    },
    { path: "/wish", read: "/v1/me/wishlist", shown: page.getByTestId("wish-item-card") },
    {
      path: "/twin-market",
      read: "/v1/market/items",
      shown: page.getByRole("button", { name: "일자 앞머리 담기" }),
    },
    {
      path: "/share-links",
      read: "/v1/share-links",
      shown: page.getByRole("list", { name: "내 공유 링크" }).getByRole("listitem"),
    },
  ];
  for (const { path, read, shown } of screens) {
    await page.goto(path);
    await expect(shown, path).toBeVisible();
    await settled(page);
    await leave(page);
    await page.route("**/v1/**", (route) => route.abort("internetdisconnected"));
    const refused = page.waitForEvent("requestfailed", (request) => request.url().includes(read));
    await comeBack(page, 6);
    await refused;
    await settled(page);
    await expect(shown, path).toBeVisible();
    await expect(page.getByRole("button", { name: "다시 불러오기" }), path).toHaveCount(0);
    await page.unrouteAll({ behavior: "wait" });
  }
});
