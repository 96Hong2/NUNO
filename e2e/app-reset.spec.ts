import { expect, test, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { passSignup } from "./signup";

// 기대값은 docs/plans/plan_UX4.md 의 Z1~Z3 에서 가져온다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX4";

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function openReset(page: Page) {
  await page.goto("/settings");
  await expect(page.getByText("시험 도구", { exact: true })).toBeVisible();
  const row = page.getByRole("button", { name: "앱 초기화" });
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await expect(page.getByText("서버 계정은 그대로예요", { exact: false })).toBeVisible();
}

test("Z1~Z3: 가입 전 기기에서 「앱 초기화」 를 닫으면 그대로이고, 「초기화」 하면 첫 실행 간편 가입부터 다시 시작한다", async ({
  page,
}) => {
  const errors = collectErrors(page);

  await openReset(page);
  await page.screenshot({ path: `${EVIDENCE}/z2-confirm-sheet.png` });
  // 닫으면 아무것도 지우지 않는다.
  await page.getByRole("button", { name: "닫기" }).last().click();
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();

  await openReset(page);
  const confirm = page.getByRole("button", { name: "초기화", exact: true });
  await expect(confirm).toHaveCSS("background-color", "rgb(196, 49, 75)");
  await confirm.click();
  await expect(page.getByRole("button", { name: "카카오로 시작하기" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/z3-after-reset-signup.png` });

  // 다시 들어가면 새 기기처럼 닉네임부터 묻고 생년월일 단계로 간다.
  await passSignup(page);
  await page.reload();
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Z3: 로그인한 기기에서 「초기화」 하면 로그인도 지워지고 첫 실행 간편 가입으로 간다", async ({
  page,
}) => {
  await signInWithGold(page, 1);
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "로그아웃" })).toBeVisible();
  await openReset(page);
  await page.getByRole("button", { name: "초기화", exact: true }).click();
  await expect(page.getByRole("button", { name: "카카오로 시작하기" })).toBeVisible();
  const session = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.toLowerCase().includes("session")),
  );
  for (const key of session) {
    expect(await page.evaluate((name) => localStorage.getItem(name), key)).toBeNull();
  }
});
