import { expect, test } from "@playwright/test";
import { signInWithGold } from "./server-looks";

// 알림과 옷장이 서버를 기다리는 동안의 모습. 기대값은 docs/plans/plan_UX49.md 의 DoD V1, V2, V5 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

test("V1, V2: 홈에서 연 알림은 스위치를 다시 기다리지 않고, 읽는 동안에도 제목과 칩 줄이 제자리다", async ({
  page,
}) => {
  await signInWithGold(page, 1);
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "챌린지", exact: true })).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/social-notifications", async (route) => {
    await held;
    await route.continue();
  });
  // 스위치 답은 끝까지 오지 않는다
  await page.route("**/v1/feature-switches", () => undefined);
  await page.getByRole("button", { name: /^알림/ }).click();

  const title = page.getByRole("heading", { name: "알림", exact: true });
  const chip = page.getByRole("button", { name: "댓글", exact: true });
  await expect(page.getByRole("progressbar", { name: "알림을 불러오는 중" })).toBeVisible();
  const before = [await title.boundingBox(), await chip.boundingBox()];
  expect(before).not.toContain(null);
  release();
  await expect(page.getByText("새 알림이 오면 여기에 보여요")).toBeVisible();
  expect([await title.boundingBox(), await chip.boundingBox()]).toEqual(before);
});

test("V5: 옷장 카드는 룩 수를 읽는 동안과 읽은 뒤에 높이가 같다", async ({ page }) => {
  await signInWithGold(page, 1);
  await page.goto("/fitting/closet");
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles("e2e/fixtures/garments/knit-stripe.jpg");
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("textbox", { name: "이름" }).fill("줄무늬 니트");
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toHaveCount(0);

  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/looks*", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/fitting/closet");
  const card = page.getByRole("button", { name: "줄무늬 니트", exact: true });
  await expect(card).toBeVisible();
  const before = await card.boundingBox();
  await expect(page.getByText("아직 룩에 안 썼어요")).toHaveCount(0);
  release();
  await expect(page.getByText("아직 룩에 안 썼어요")).toBeVisible();
  expect(await card.boundingBox()).toEqual(before);
});
