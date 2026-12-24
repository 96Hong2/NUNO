import { expect, test } from "@playwright/test";

// 기기가 바빠 화면 갱신이 늦을 때의 트윈 그림. 기대값은 docs/plans/plan_UX53.md 의 DoD 문장이다.
test.use({ viewport: { width: 402, height: 874 } });

test("L1, L2: 화면 갱신이 2.5초씩 늦어도 「처음과 비교」 를 눌렀다 떼면 그리기 오류 없이 고른 모습으로 돌아온다", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  // 부하가 큰 기기 대신, 시험이 켠 뒤부터 화면 갱신 차례를 2.5초 미룬다
  await page.addInitScript({
    content: `const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      window.lateFrames ? window.setTimeout(() => frame(callback), 2500) : frame(callback);`,
  });

  await page.goto("/twin/edit?twin=yuna");
  const figure = page.getByTestId("twin-edit-figure-ready");
  await expect(figure.locator("canvas")).toBeVisible({ timeout: 30_000 });
  const tab = (name: string) =>
    page.getByRole("tablist", { name: "꾸미기 항목" }).getByRole("tab", { name, exact: true });
  await tab("메이크업").click();
  await page
    .getByRole("radiogroup", { name: "메이크업" })
    .getByRole("radio", { name: "핑크 블러셔" })
    .click();
  await expect(figure).toHaveAttribute("aria-label", /메이크업 핑크 블러셔/);
  await page.waitForTimeout(1_500);
  const styled = await figure.locator("canvas").screenshot();

  await page.evaluate("window.lateFrames = true");
  await page.getByRole("button", { name: "처음과 비교" }).hover();
  await page.mouse.down();
  await expect(page.getByText("처음 모습", { exact: true })).toBeVisible();
  await page.waitForTimeout(3_500);
  await page.mouse.up();
  await expect(figure).toHaveAttribute("aria-label", /메이크업 핑크 블러셔/);
  await page.waitForTimeout(6_000);
  await page.evaluate("window.lateFrames = false");
  await expect
    .poll(async () => (await figure.locator("canvas").screenshot()).equals(styled))
    .toBe(true);
  expect(errors).toEqual([]);
});
