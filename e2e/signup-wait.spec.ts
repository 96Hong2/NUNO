import { expect, test, type Page } from "@playwright/test";
import { uniqueNickname } from "./signup";

// 가입 단계에서 서버 답을 기다리는 동안의 버튼. 기대값은 docs/plans/plan_UX34.md 의 DoD S1~S3 문장이다.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 402, height: 874 } });

/** url 의 답을 release 를 부를 때까지 붙잡는다. 부른 횟수를 asked 로 센다 */
async function hold(page: Page, url: RegExp) {
  const state = { asked: 0, release: () => {} };
  const released = new Promise<void>((resolve) => {
    state.release = resolve;
  });
  await page.route(url, async (route) => {
    state.asked += 1;
    await released;
    await route.continue();
  });
  return state;
}

test("S1, S2, S3: 가입 버튼, 「중복 확인」, 「다음」 은 서버 답을 기다리는 동안 진행 표시를 보인다", async ({
  page,
}) => {
  const login = await hold(page, /\/v1\/(dev\/login|auth\/kakao)$/);
  await page.goto("/");
  const kakao = page.getByRole("button", { name: "카카오로 시작하기" });
  const google = page.getByRole("button", { name: "Google로 시작하기" });
  await kakao.click();
  await expect.poll(() => login.asked).toBe(1);
  await page.screenshot({ path: "docs/plans/evidence/UX34/signup.png" });
  await expect(kakao).toHaveAttribute("aria-busy", "true");
  await expect(kakao.getByRole("progressbar")).toBeVisible();
  await expect(google.getByRole("progressbar")).toHaveCount(0);
  await google.click({ force: true });
  expect(login.asked).toBe(1);
  login.release();

  const nickname = await hold(page, /\/v1\/.*nickname/);
  await page.getByLabel("닉네임").fill(uniqueNickname());
  const check = page.getByRole("button", { name: "중복 확인" });
  await check.click();
  await expect.poll(() => nickname.asked).toBe(1);
  await page.screenshot({ path: "docs/plans/evidence/UX34/nickname-check.png" });
  await expect(check).toHaveAttribute("aria-busy", "true");
  await expect(check.getByRole("progressbar")).toBeVisible();
  nickname.release();
  await expect(page.getByText("사용할 수 있는 닉네임이에요", { exact: true })).toBeVisible();
  await expect(check.getByRole("progressbar")).toHaveCount(0);

  await page.unroute(/\/v1\/.*nickname/);
  const save = await hold(page, /\/v1\/me\/nickname$/);
  const next = page.getByRole("button", { name: "다음" });
  await next.click();
  await expect.poll(() => save.asked).toBe(1);
  await expect(next).toHaveAttribute("aria-busy", "true");
  await expect(next.getByRole("progressbar")).toBeVisible();
  save.release();
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
});
