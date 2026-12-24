import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { poster } from "./server-posts";

// 화면 하나를 열 때 같은 것을 여러 번 읽지 않는지. 기대값은 docs/plans/plan_UX48.md 의 DoD S1~S4 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

/** 부른 뒤로 앱이 보낸 읽기 요청의 경로 */
function reads(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "GET" && pathname.startsWith("/v1/")) paths.push(pathname);
  });
  return paths;
}
const count = (paths: string[], path: string) => paths.filter((one) => one === path).length;

test("S1, S2: 홈을 다시 켜면 답을 기다리는 동안 스위치를 한 번만 묻고, 피드가 그 답 하나만 기다린다", async ({
  page,
}) => {
  const { post } = await poster(page, "올린이");
  await post("한 번만 읽을 글");
  await page.goto("/home");
  await expect(page.getByTestId("feed-hero")).toBeVisible();

  const switches = "**/v1/feature-switches";
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route(switches, async (route) => {
    await held;
    await route.continue();
  });
  const paths = reads(page);
  await page.goto("/home");
  await expect(page.getByRole("progressbar", { name: "목록을 불러오는 중" })).toBeVisible();
  expect(count(paths, "/v1/feature-switches")).toBe(1);
  release();
  await expect(page.getByTestId("feed-hero")).toBeVisible();
  expect(count(paths, "/v1/challenges/current")).toBe(1);
});

test("S3, S4: 탐색을 처음 열면 목록을 한 번씩만 읽고, 다른 탭에 다녀오면 다시 읽는다", async ({
  page,
}) => {
  await signInWithGold(page, 1);
  await page.goto("/home");
  await expect(page.getByTestId("feed-hero").or(page.getByText("내 룩북")).first()).toBeVisible();
  const paths = reads(page);
  await page.getByRole("tab", { name: "탐색", exact: true }).click();
  await expect(page.getByTestId("explore-recommended")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(count(paths, "/v1/explore/recommended")).toBe(1);
  expect(count(paths, "/v1/explore/creators")).toBe(1);

  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page.getByRole("tab", { name: "탐색", exact: true }).click();
  await expect.poll(() => count(paths, "/v1/explore/recommended")).toBe(2);
  await expect.poll(() => count(paths, "/v1/explore/creators")).toBe(2);
});

test("S7, S8: 남의 프로필은 프로필과 게시물을 함께 읽고, 게시물이 늦어도 「전체」 탭이 먼저 있다", async ({
  page,
  browser,
}) => {
  const context = await browser.newContext();
  const author = await poster(await context.newPage(), "올린이");
  await author.post("프로필에서 볼 글");
  await context.close();
  await signInWithGold(page, 1);
  await page.goto("/explore");
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/users/*/profile", async (route) => {
    await held;
    await route.continue();
  });
  const paths = reads(page);
  await page
    .getByTestId("explore-screen")
    .getByRole("button", { name: /^올린이.* 프로필 보기$/ })
    .first()
    .click();
  // 프로필 답을 붙들어 둔 동안에도 게시물 요청이 나간다
  await expect
    .poll(() => paths.filter((path) => /\/users\/[^/]+\/posts$/.test(path)).length)
    .toBe(1);

  await page.route("**/v1/users/*/posts*", () => undefined);
  await page.reload();
  release();
  await expect(page.getByRole("tab", { name: "전체", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("progressbar", { name: "목록을 불러오는 중" })).toBeVisible();
});
