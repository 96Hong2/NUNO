import { expect, test } from "@playwright/test";
import { signInWithGold } from "./server-looks";

// 알림을 여는 동안의 모습. 기대값은 docs/plans/plan_UX49.md 의 DoD V1, V2 문장이다.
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
