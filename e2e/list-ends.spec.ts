import { expect, test, type Page } from "@playwright/test";
import { sql } from "./e2e-db";
import { poster, send } from "./server-posts";

// 목록을 끝까지 내리기와, 내리다 다음 쪽을 받지 못했을 때. 기대값은 docs/plans/plan_UX30.md 의 DoD E2~E6 문장이다.
test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

const run = crypto.randomUUID().slice(0, 4);
const WORD = `끝까지${run}`;
const title = (n: number) => `${WORD} ${n}번째 글`;
const TOTAL = 31;
const MORE_FAILED = "게시물을 더 불러오지 못했어요";

let owner: { userId: string; ids: string[] };

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const { userId, post } = await poster(page, "많이올린이");
  const ids: string[] = [];
  for (let n = 1; n <= TOTAL; n += 1) {
    // 하루에 20개까지 올린다. 앞의 것을 하루 전으로 옮기고 이어 올린다.
    if (n === 21)
      sql(
        `UPDATE posts SET created_at = created_at - interval '1 day' WHERE user_id = '${userId}'`,
      );
    ids.push(await post(title(n)));
  }
  // 앞의 20개도 다른 시험의 게시물보다 뒤로 밀리지 않게 되돌린다. 올린 순서는 그대로다.
  sql(
    `UPDATE posts SET created_at = created_at + interval '1 day' WHERE user_id = '${userId}' AND created_at < now() - interval '12 hours'`,
  );
  owner = { userId, ids };
  await context.close();
});

const card = (page: Page, n: number) =>
  page
    .getByRole("button", { name: `${title(n)} 게시물 보기` })
    .and(page.locator(":not([inert] *)"))
    .first();

const wheelDown = async (page: Page) => {
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 2_500);
};

/** 다음 쪽 요청(cursor 가 붙은 요청)을 끊고 잇는다 */
async function cutNextPages(page: Page) {
  const state = { cut: true, asked: 0 };
  await page.route(/[?&]cursor=/, async (route) => {
    if (!state.cut) return route.continue();
    state.asked += 1;
    await route.abort("internetdisconnected");
  });
  return state;
}

/** 끊긴 채 끝까지 내리면 안내 줄이 보이고 더 부르지 않는다. 이어진 뒤 「다시 시도」 를 누르면 마지막 게시물까지 보인다 */
async function expectRetryAtEnd(page: Page, next: { cut: boolean; asked: number }, where: string) {
  next.cut = true;
  const notice = page
    .getByRole("alert")
    .filter({ hasText: MORE_FAILED })
    .and(page.locator(":not([inert] *)"));
  await expect(async () => {
    await wheelDown(page);
    await expect(notice).toBeVisible({ timeout: 400 });
  }, where).toPass({ timeout: 20_000 });
  const asked = next.asked;
  for (let i = 0; i < 3; i += 1) {
    await wheelDown(page);
    await page.waitForTimeout(200);
  }
  expect(next.asked, where).toBe(asked);

  next.cut = false;
  await notice.getByRole("button", { name: "다시 시도" }).click();
  await expect(notice, where).toHaveCount(0);
  await expect(async () => {
    await wheelDown(page);
    await expect(card(page, 1)).toBeVisible({ timeout: 400 });
  }, where).toPass({ timeout: 40_000 });
}

test("E2, E6: 게시물 31개인 프로필을 끝까지 내려 첫 게시물을 보고 돌아온다. 받지 못한 목록은 다시 불러온다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await poster(page, "보는이");
  const posts = new RegExp(`/v1/users/${owner.userId}/posts`);
  await page.route(posts, (route) => route.abort("internetdisconnected"));
  await page.goto(`/user/${owner.userId}`);
  await expect(page.getByText("게시물을 불러오지 못했어요")).toBeVisible();
  await expect(page.getByRole("tab", { name: "전체" })).toHaveAttribute("aria-selected", "true");
  await page.unroute(posts);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByLabel(`게시물 ${TOTAL}`, { exact: true })).toBeVisible();
  await expect(card(page, TOTAL)).toBeVisible();
  await expect(card(page, 1)).toHaveCount(0);

  const next = await cutNextPages(page);
  await expectRetryAtEnd(page, next, "프로필");
  await expect(page.getByTestId("user-posts").getByRole("button")).toHaveCount(TOTAL);
  await card(page, 1).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.route(posts, (route) => route.abort("internetdisconnected"));
  const refused = page.waitForEvent("requestfailed", (request) => posts.test(request.url()));
  await page.getByRole("button", { name: "뒤로" }).click();
  await refused;
  await expect(card(page, 1)).toBeVisible();
  await expect(page.getByLabel(`게시물 ${TOTAL}`, { exact: true })).toBeVisible();
});

test("E3: 「홈」, 「탐색」, 탐색 검색, 「저장」 은 다음 쪽을 받지 못하면 안내 줄을 두고 이어서 받는다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const { token } = await poster(page, "보는이");
  // 좋아요는 누르지 않는다. 「추천」 이 좋아요 순이라 다른 시험의 게시물이 첫 쪽에서 밀려난다.
  for (const id of owner.ids) await send(page, token, "PUT", `/v1/posts/${id}/save`);
  const next = await cutNextPages(page);

  await page.goto("/home");
  await expect(card(page, TOTAL)).toBeVisible();
  await expectRetryAtEnd(page, next, "홈");

  await page.goto("/explore");
  await expect(page.getByTestId("explore-recommended")).toBeVisible();
  await expectRetryAtEnd(page, next, "탐색 추천");

  await page.goto("/explore");
  await page.getByRole("tab", { name: "코디" }).click();
  await expect(card(page, TOTAL)).toBeVisible();
  await expectRetryAtEnd(page, next, "탐색 코디");

  await page.goto("/explore-search");
  await page.getByRole("textbox", { name: "검색어" }).fill(WORD);
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(card(page, TOTAL)).toBeVisible();
  await expectRetryAtEnd(page, next, "탐색 검색");

  await page.goto("/saved-posts");
  await page.getByRole("tab", { name: `저장 ${TOTAL}` }).click();
  await expect(page.getByTestId("saved-post-cell").first()).toBeVisible();
  await expectRetryAtEnd(page, next, "저장");
});

test("E4: 댓글 다음 쪽을 받지 못하면 안내 줄을 두고 이어서 받는다", async ({ page }) => {
  test.setTimeout(120_000);
  const { token } = await poster(page, "댓글이");
  const post = `/v1/posts/${owner.ids[TOTAL - 1]}`;
  for (let n = 1; n <= 101; n += 1)
    await send(page, token, "POST", `${post}/comments`, { body: `${n}번째 댓글` });
  const next = await cutNextPages(page);
  await page.goto(`/post/${owner.ids[TOTAL - 1]}`);
  await page.getByRole("button", { name: "댓글 101", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "댓글 101" });
  await expect(sheet.getByText("101번째 댓글", { exact: true })).toBeVisible();
  const notice = sheet.getByRole("alert").filter({ hasText: "댓글을 더 불러오지 못했어요" });
  await sheet.getByText("50번째 댓글", { exact: true }).scrollIntoViewIfNeeded();
  await sheet.getByText("2번째 댓글", { exact: true }).scrollIntoViewIfNeeded();
  await expect(notice).toBeVisible();
  next.cut = false;
  await notice.getByRole("button", { name: "다시 시도" }).click();
  await expect(sheet.getByText("1번째 댓글", { exact: true })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("E5: 서버에 닿지 못한 검색은 결과가 없다고 하지 않고, 「다시 불러오기」 로 다시 찾는다", async ({
  page,
}) => {
  await poster(page, "보는이");
  await page.goto("/explore-search");
  const input = page.getByRole("textbox", { name: "검색어" });
  const search = page.getByRole("button", { name: "검색", exact: true });
  await expect(input).toBeVisible();
  const explore = "**/v1/explore/**";
  await page.route(explore, (route) => route.abort("internetdisconnected"));
  await input.fill(WORD);
  await search.click();
  await expect(page.getByText("목록을 불러오지 못했어요")).toBeVisible();
  await expect(page.getByText(/결과가 없어요/)).toHaveCount(0);
  await page.unroute(explore);
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(card(page, TOTAL)).toBeVisible();

  await input.fill(`없는말${run}`);
  await search.click();
  await expect(
    page.getByText(`「없는말${run}」 결과가 없어요. 다른 말로 찾아 보세요`),
  ).toBeVisible();
});
