import { expect, test, type Page } from "@playwright/test";
import { poster, send } from "./server-posts";

// 쓰던 게시물과 댓글을 잃지 않는지. 기대값은 docs/plans/plan_UX33.md 의 DoD K1~K5 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const run = crypto.randomUUID().slice(0, 4);
const LEAVE = "올리지 않고 나갈까요?";
const PRIVATE_NOTE = /계정 공개 범위가 「나만 보기」라/;

const step = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const bodyField = (page: Page) => page.getByRole("textbox", { name: "글", exact: true });
const tagField = (page: Page) => page.getByRole("textbox", { name: "태그", exact: true });
const header = (page: Page) =>
  page.getByRole("button", { name: "뒤로", exact: true }).and(page.locator(":not([inert] *)"));

/** 홈에서 「게시물 올리기」 를 열고 첫 룩을 골라 「글 쓰기」 로 간다 */
async function openWrite(page: Page) {
  await page.goto("/home");
  await page.getByRole("button", { name: "내 룩북" }).click();
  const menu = page.getByRole("dialog", { name: "내 룩북" });
  await menu.getByRole("button", { name: "게시물 올리기" }).click();
  await page.getByRole("checkbox", { name: "완성 룩 1 고르기" }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(step(page, "글 쓰기")).toBeVisible();
}

test("K1, K2: 「글 쓰기」 에서 뒤로 넘기면 앞 단계로 가고, 쓴 글이 있으면 나가기 전에 묻는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await poster(page, "쓰는이");
  await openWrite(page);
  await bodyField(page).fill(`쓰던 글 ${run}`);
  await tagField(page).fill("#겨울");
  await page.goBack();
  await expect(step(page, "사진 고르기")).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(bodyField(page)).toHaveValue(`쓰던 글 ${run}`);
  await expect(tagField(page)).toHaveValue("#겨울");

  await header(page).click();
  await expect(step(page, "사진 고르기")).toBeVisible();
  await header(page).click();
  const leave = page.getByRole("dialog", { name: LEAVE });
  await expect(leave).toContainText("쓰던 글은 사라져요");
  await leave.getByRole("button", { name: "닫기" }).click();
  await expect(leave).toHaveCount(0);
  await expect(step(page, "사진 고르기")).toBeVisible();
  await header(page).click();
  await leave.getByRole("button", { name: "나가기" }).click();
  await expect(page).toHaveURL(/\/home/);
  await expect(step(page, "사진 고르기")).toHaveCount(0);

  await openWrite(page);
  await expect(bodyField(page)).toHaveValue("");
  await header(page).click();
  await header(page).click();
  await expect(page).toHaveURL(/\/home/);
  await expect(page.getByRole("dialog", { name: LEAVE })).toHaveCount(0);
});

test("K3: 댓글을 쓰다 시트를 닫고 다시 열어도 쓰던 댓글이 있고, 보내면 빈다", async ({ page }) => {
  test.setTimeout(120_000);
  const { post } = await poster(page, "쓰는이");
  await page.goto(`/post/${await post(`댓글 달 글 ${run}`)}`);
  await page.getByRole("button", { name: "댓글 0", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: /^댓글 \d+$/ });
  const field = sheet.getByRole("textbox", { name: "댓글 달기" });
  await field.fill("쓰던 댓글");
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "댓글 0", exact: true }).click();
  await expect(field).toHaveValue("쓰던 댓글");
  await sheet.getByRole("button", { name: "보내기" }).click();
  await expect(sheet.getByText("쓰던 댓글", { exact: true })).toBeVisible();
  await expect(field).toHaveValue("");
});

test("K4: 「올리기」 는 올리는 중이라고 알리고, 답을 받지 못하면 글을 둔 채 알린 뒤 다시 올려도 하나만 생긴다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token, userId } = await poster(page, "쓰는이");
  await openWrite(page);
  await bodyField(page).fill(`한 번만 올릴 글 ${run}`);
  // 서버는 게시물을 받았지만 답이 오다 끊긴 망
  const posts = "**/v1/posts";
  let cut = () => {};
  const waiting = new Promise<void>((resolve) => {
    cut = resolve;
  });
  await page.route(posts, async (route) => {
    await route.fetch();
    await waiting;
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: "올리기", exact: true }).click();
  await expect(page.getByRole("button", { name: "올리는 중" })).toBeDisabled();
  cut();
  await expect(page.getByText("게시물을 올리지 못했어요. 다시 시도해 주세요")).toBeVisible();
  await expect(bodyField(page)).toHaveValue(`한 번만 올릴 글 ${run}`);
  await page.unroute(posts);
  await page.getByRole("button", { name: "올리기", exact: true }).click();
  await expect(page.getByText("올렸어요", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/home/);
  const mine = await send<{ posts: unknown[] }>(page, token, "GET", `/v1/users/${userId}/posts`);
  expect(mine.posts).toHaveLength(1);
});

test("K5: 계정 공개 범위를 읽지 못했으면 「나만 보기」 라고 안내하지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  const { token } = await poster(page, "쓰는이");
  const visibility = "**/v1/me/visibility";
  await page.route(visibility, (route) => route.abort("internetdisconnected"));
  const refused = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/v1/me/visibility"),
  );
  await openWrite(page);
  await refused;
  await expect(page.getByRole("button", { name: "올리기", exact: true })).toBeVisible();
  await expect(page.getByText(PRIVATE_NOTE)).toHaveCount(0);

  await page.unroute(visibility);
  await send(page, token, "PUT", "/v1/me/visibility", { visibility: "only_me" });
  await openWrite(page);
  await expect(page.getByText(PRIVATE_NOTE)).toBeVisible();
});
