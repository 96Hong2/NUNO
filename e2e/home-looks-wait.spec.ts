import { expect, test, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { saveLooks, signInWithGold } from "./server-looks";

// 1차 출시 홈 「최근 저장한 룩」 이 서버를 기다리는 동안과 읽지 못했을 때. 기대값은 docs/plans/plan_UX52.md 의 DoD 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

/** 서버에 룩 하나를 저장한 1차 출시 홈 */
async function homeWithOneLook(page: Page) {
  await pinReleaseScope(page, "first");
  const token = await signInWithGold(page, 4);
  await saveLooks(page, token, [COAT]);
}

const savedLook = (page: Page) =>
  page.getByRole("button", { name: `${COAT.name} 룩 보기`, exact: true });

test("H1, H2: 읽는 동안 진행 표시가 보이고, 홈에 쓰지 않는 대표 룩 답은 기다리지 않는다", async ({
  page,
}) => {
  await homeWithOneLook(page);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/looks?*", async (route) => {
    await held;
    await route.continue();
  });
  // 대표 룩 답은 끝까지 오지 않는다
  await page.route("**/v1/featured-looks", () => undefined);
  await page.goto("/home");
  await page.getByRole("button", { name: "최근 저장한 룩", exact: true }).click();
  await expect(page.getByRole("progressbar", { name: "목록을 불러오는 중" })).toBeVisible();
  release();
  await expect(page.getByText("저장한 룩 1개", { exact: true })).toBeVisible();
  await expect(savedLook(page)).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "목록을 불러오는 중" })).toHaveCount(0);
});

test("H3, H4: 읽지 못하면 룩이 없다고 하지 않고 까닭과 「다시 불러오기」 를 보이고, 보던 룩은 지우지 않는다", async ({
  page,
}) => {
  await homeWithOneLook(page);
  await page.route("**/v1/looks?*", (route) => route.abort("internetdisconnected"));
  await page.goto("/home");
  await page.getByRole("button", { name: "최근 저장한 룩", exact: true }).click();
  await expect(page.getByText("룩북을 불러오지 못했어요", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "코디하러 가기", exact: true })).toHaveCount(0);

  await page.unroute("**/v1/looks?*");
  await page.getByRole("button", { name: "다시 불러오기", exact: true }).click();
  await expect(savedLook(page)).toBeVisible();

  // 룩을 보던 중에 끊긴 채 다른 탭을 다녀온다
  const failed = page.waitForEvent("requestfailed", (request) => request.url().includes("/v1/looks?"));
  await page.route("**/v1/looks?*", (route) => route.abort("internetdisconnected"));
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page).toHaveURL(/\/my$/);
  await failed;
  const again = page.waitForEvent("requestfailed", (request) => request.url().includes("/v1/looks?"));
  await page.getByRole("tab", { name: "홈" }).click();
  await again;
  await expect(savedLook(page)).toBeVisible();
  await expect(page.getByText("룩북을 불러오지 못했어요", { exact: true })).toHaveCount(0);
});
