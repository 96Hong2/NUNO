import { expect, test, type Page } from "@playwright/test";

// 설정 「시험 도구」 의 「생성 공급사」 와 완성 룩 화면의 공급사 표시(시험 빌드).
// e2e 서버에는 공급사 키가 없다. 실제 공급사 줄은 「키 없음」 으로 보이고 눌리지 않으며, 가짜 공급사만 고를 수 있다.
// 기대값은 plan_T6 「실제 공급사 연결」 의 완료 기준 문장이다.
test.use({ viewport: { width: 390, height: 844 } });

const sheet = (page: Page) => page.getByRole("dialog", { name: "생성 공급사" });

test("P1, P2: 「생성 공급사」 시트는 공급사마다 한 장 값과 키 상태를 보이고, 키 없는 공급사는 고를 수 없다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  const row = page.getByRole("button", { name: /^생성 공급사/ });
  await expect(row).toContainText("가짜 공급사");
  await row.click();

  await expect(sheet(page)).toContainText("고른 공급사는 다음 「이대로 입히기」부터 써요");
  const fake = sheet(page).getByRole("radio", { name: "가짜 공급사" });
  await expect(fake).toHaveAttribute("aria-checked", "true");

  const seedream = sheet(page).getByRole("radio", { name: "Seedream 5.5" });
  await expect(seedream).toContainText("한 장 약 63원, 키 없음");
  await expect(seedream).toHaveAttribute("aria-disabled", "true");
  await expect(sheet(page).getByRole("radio", { name: "GPT Image 2.6 Sunburst" })).toContainText(
    "키 없음",
  );
  await expect(sheet(page).getByRole("radio", { name: "FASHN Try-On Max" })).toContainText(
    "키 없음",
  );
  await expect(sheet(page).getByRole("radio", { name: "Gemini 3.1 Flash Image" })).toContainText(
    "개발 시험 전용",
  );

  // 키 없는 줄을 눌러도 고른 것이 바뀌지 않고 시트가 남는다.
  await seedream.click({ force: true });
  await expect(sheet(page)).toBeVisible();
  await expect(fake).toHaveAttribute("aria-checked", "true");

  await fake.click();
  await expect(page.getByText("생성 공급사를 바꿨어요")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(row).toContainText("가짜 공급사");
});

test("P3: 시험 빌드의 완성 룩 사진 아래에 만든 공급사가 작게 보인다", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("만든 공급사: 가짜 공급사", { exact: true })).toBeVisible();
});
