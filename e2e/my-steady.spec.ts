import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";

// 마이, 설정, 「내 골드」 가 서버를 기다리는 동안의 모습. 기대값은 docs/plans/plan_UX47.md 의 DoD M1~M4 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const live = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).and(page.locator(":not([inert] *)"));

/** 서버 응답을 붙들어 둔다. 돌려준 함수를 부르면 붙들린 요청을 모두 보낸다 */
async function hold(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/**", async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("M1, M2: 다시 켜면 골드를 읽기 전에도 마이의 줄이 제자리이고, 누르고 있던 줄이 눌린다", async ({
  page,
}) => {
  await signInWithGold(page, 10);
  await page.goto("/my");
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  await expect(live(page, /^내 공유 링크/)).toBeVisible();
  await expect(live(page, /^게시물 저장/)).toBeVisible();
  const book = live(page, /^내 룩북/);
  const before = await book.boundingBox();
  expect(before).not.toBeNull();
  if (!before) return;

  const release = await hold(page);
  await page.goto("/my");
  await expect(live(page, "내 골드")).toBeVisible();
  await expect(live(page, "충전")).toBeVisible();
  expect(await book.boundingBox()).toEqual(before);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  release();
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  expect(await book.boundingBox()).toEqual(before);
  await page.mouse.up();
  await expect(page).toHaveURL(/\/fitting\/lookbook$/);
});

test("M3: 마이에서 「설정」 과 「내 골드」 를 열면 서버를 기다리지 않고 바로 보인다", async ({
  page,
}) => {
  await signInWithGold(page, 10);
  await page.goto("/my");
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  const release = await hold(page);
  await live(page, "설정").click();
  const signOut = live(page, "로그아웃");
  await expect(signOut).toBeVisible();
  const before = await signOut.boundingBox();
  release();
  await expect(page.getByText("링크 0개 열려 있어요")).toBeVisible();
  expect(await signOut.boundingBox()).toEqual(before);
  await page.unrouteAll({ behavior: "wait" });

  await live(page, "뒤로").click();
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  await hold(page);
  await live(page, "내 골드 10골드").click();
  await expect(page.getByTestId("gold-screen").getByText("10골드", { exact: true })).toBeVisible();
});

test("M4: 읽은 적이 없으면 「설정」 과 「내 골드」 가 진행 표시를 보인다", async ({ page }) => {
  await signInWithGold(page, 10);
  const release = await hold(page);
  await page.goto("/settings");
  await expect(page.getByRole("progressbar", { name: "설정을 불러오는 중" })).toBeVisible();
  await page.goto("/gold");
  await expect(page.getByRole("progressbar", { name: "골드를 불러오는 중" })).toBeVisible();
  release();
  await expect(page.getByTestId("gold-screen").getByText("10골드", { exact: true })).toBeVisible();
});
