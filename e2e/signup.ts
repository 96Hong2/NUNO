import { expect, type Page } from "@playwright/test";

/**
 * 새 기기 첫 화면 「간편 가입」 에서 「카카오로 시작하기」 를 누르고 닉네임을 확인해 생년월일 화면까지 온다.
 * 가짜 어댑터라 「은홍2」 는 쓸 수 있는 닉네임이다(plan_UX3 Y27).
 */
export async function passSignup(page: Page, nickname = "은홍2") {
  await page.getByRole("button", { name: "카카오로 시작하기" }).click();
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "중복 확인" }).click();
  await expect(page.getByText("사용할 수 있는 닉네임이에요", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
}
