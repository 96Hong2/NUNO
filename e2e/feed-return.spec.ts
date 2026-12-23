import { expect, test, type Locator, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 여러 쪽을 내려 게시물을 보고 돌아올 때 보던 자리. 기대값은 docs/plans/plan_UX29.md 의 DoD W1, W2, W4, W5 문장이다. W3 은 feed-posts.spec.ts 가 본다.
// 하루에 한 사람이 올릴 수 있는 게시물이 20개라 두 사람이 20개씩 올린다. 내 게시물 둘을 먼저 올려 셋째 쪽에 둔다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const EACH = 20;
const run = crypto.randomUUID().slice(0, 4);
const OPENED = `보고 돌아올 글 ${run}`;
const DELETED = `삭제할 글 ${run}`;

async function send<T>(
  page: Page,
  token: string,
  method: "PUT" | "POST",
  path: string,
  data?: object,
): Promise<T> {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** 새 계정으로 로그인해 룩 하나를 저장한다. 돌려주는 함수로 그 룩의 게시물을 올린다 */
async function poster(page: Page, prefix: string) {
  const token = await signInWithGold(page, 20);
  await send(page, token, "PUT", "/v1/me/nickname", { nickname: uniqueNickname(prefix) });
  await send(page, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const jobId = await makeResult(page, token, COAT);
  const lookId = await keepResult(page, token, jobId, COAT);
  const post = async (body: string): Promise<string> => {
    const { postId } = await send<{ postId: string }>(page, token, "POST", "/v1/posts", {
      lookId,
      body,
      tags: [],
      sponsored: false,
      visibility: "public",
      clientRequestId: crypto.randomUUID(),
    });
    return postId;
  };
  return { token, post };
}

/** 다른 두 사람이 20개씩 올린다. 올린 순서대로의 게시물 ID */
async function othersPost(page: Page): Promise<string[]> {
  const ids: string[] = [];
  for (const who of ["가", "나"]) {
    const context = await page.context().browser()!.newContext();
    const other = await context.newPage();
    const { post } = await poster(other, `올린이${who}`);
    for (let i = 1; i <= EACH; i += 1) ids.push(await post(`${who} ${i}번째 글 ${run}`));
    await context.close();
  }
  return ids;
}

const card = (page: Page, title: string) =>
  page.getByRole("button", { name: `${title} 게시물 보기` }).and(page.locator(":not([inert] *)"));

/** 다음 쪽이 붙도록 아래로 내리며 target 이 그려질 때까지 간다 */
async function scrollTo(page: Page, target: Locator) {
  await page.mouse.move(195, 500);
  await expect(async () => {
    await page.mouse.wheel(0, 2_500);
    await expect(target).toBeVisible({ timeout: 400 });
  }).toPass({ timeout: 40_000 });
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
}

/** 목록을 끝까지 다시 받을 때까지 기다린다 */
const settled = (page: Page) => page.waitForLoadState("networkidle");

test("W1, W2: 홈 피드 셋째 쪽의 게시물을 보고 돌아와도 그 자리이고, 삭제한 것만 빠진다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { post } = await poster(page, "보는이");
  await post(DELETED);
  await post(OPENED);
  await othersPost(page);

  await page.goto("/home");
  await expect(card(page, `나 ${EACH}번째 글 ${run}`).first()).toBeVisible();
  const opened = card(page, OPENED);
  await scrollTo(page, opened);
  const before = await opened.boundingBox();
  const reread = page.waitForRequest(
    (request) => request.url().includes("/v1/feed?") && request.url().includes("cursor="),
  );
  await opened.click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await reread;
  await settled(page);
  await expect(opened).toBeVisible();
  expect(await opened.boundingBox()).toEqual(before);

  await card(page, DELETED).click();
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "게시물 삭제" }).click();
  await page
    .getByRole("dialog", { name: "게시물을 삭제할까요?" })
    .getByRole("button", { name: "삭제" })
    .click();
  await settled(page);
  await expect(card(page, DELETED)).toHaveCount(0);
  await expect(opened).toBeVisible();
});

test("W4, W5: 「게시물 저장」 둘째 쪽의 게시물을 보고 돌아와도 그 자리이고, 다시 읽지 못해도 남는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { token, post } = await poster(page, "보는이");
  const first = await post(OPENED);
  for (const id of [first, ...(await othersPost(page))])
    await send(page, token, "PUT", `/v1/posts/${id}/like`);

  await page.goto("/saved-posts");
  const opened = card(page, OPENED);
  await expect(page.getByTestId("saved-post-cell").first()).toBeVisible();
  await scrollTo(page, opened);
  const before = await opened.boundingBox();
  await opened.click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await settled(page);
  await expect(opened).toBeVisible();
  expect(await opened.boundingBox()).toEqual(before);

  // 첫 쪽은 받고 둘째 쪽만 끊긴 경우와, 모두 끊긴 경우를 차례로 본다.
  for (const url of ["**/v1/me/liked-posts?cursor=**", "**/v1/me/liked-posts**"]) {
    await opened.click();
    await expect(page.getByTestId("post-detail")).toBeVisible();
    const refused = page.waitForEvent("requestfailed", (request) =>
      request.url().includes("/v1/me/liked-posts"),
    );
    await page.route(url, (route) => route.abort("internetdisconnected"));
    await page.getByRole("button", { name: "뒤로" }).click();
    await refused;
    await expect(opened).toBeVisible();
    await expect(page.getByRole("button", { name: "다시 불러오기" })).toHaveCount(0);
    await page.unroute(url);
  }
});
