import { expect, test, type Page } from "@playwright/test";
import { passSignup } from "./signup";
import { pinReleaseScope } from "./release-scope";

// 설정 「사용법 다시 보기」. 기대값은 PRD 「공유 링크와 설정」 의 「누르면 처음 둘러보기가 첫 장부터 다시 열린다」 와
// 로드맵 DoD(설정에서 다시 열면 홈에서 1 / 3 장부터, 닫으면 다시 뜨지 않음, 가입 전에도 같음)에서 가져온다.
const EVIDENCE = "docs/plans/evidence/T16";

const tourOf = (page: Page) => page.getByRole("dialog", { name: "처음 둘러보기" });

async function replayFromSettings(page: Page) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "사용법 다시 보기" }).click();
}

test.describe("가입한 사용자", () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

  test("D4, D5: 온보딩에서 룩을 저장한 사용자가 「사용법 다시 보기」 를 누르면 저장 안내 장 없이 1 / 3 부터 열리고, 닫으면 새로 고쳐도 다시 뜨지 않는다", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // 2차 출시 범위에서는 로그인한 홈 시트가 「추천」, 「팔로잉」 피드다(T19). 1차 출시 홈 시트를 보려고 범위를 고정한다.
    await pinReleaseScope(page, "first");
    await page.goto("/");
    await passSignup(page);
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("radio", { name: "하린" }).click();
    await page.getByRole("button", { name: "하린으로 시작" }).click();
    await page.getByRole("button", { name: "나중에 고를게요" }).click();
    await page.getByRole("radio", { name: "케이프 코트" }).click();
    await page.getByRole("radio", { name: "코튼 미니" }).click();
    await page.getByRole("button", { name: "이대로 입히기" }).click();
    await expect(page.getByRole("heading", { name: "완성 룩이에요" })).toBeVisible();
    await expect(page.getByText("AI 가 만든 예시예요")).toBeInViewport();
    await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
    const save = page.getByRole("dialog", { name: "룩북 저장" });
    await expect(save.getByRole("textbox", { name: "제목" })).toHaveValue("첫 코디");
    await save.getByRole("button", { name: "룩북에 저장", exact: true }).click();

    const tour = tourOf(page);
    await expect(tour).toContainText("첫 코디를 룩북에 저장했어요");
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);

    await replayFromSettings(page);
    await expect(tour).toBeVisible();
    await expect(tour).toContainText("1 / 3");
    await expect(tour).not.toContainText("첫 코디를 룩북에 저장했어요");
    await expect(tour.getByRole("button", { name: "코디" })).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/D4-replay-1of3.png`, animations: "disabled" });

    // 「건너뛰기」 로 닫고 새로 고치면 다시 뜨지 않는다.
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "첫 코디 룩 보기" })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(tour).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/D5-after-skip-reload.png`, animations: "disabled" });

    // 마지막 장 「시작하기」 까지 넘긴 뒤 다시 누르면 또 1 / 3 부터다.
    await replayFromSettings(page);
    await expect(tour).toContainText("1 / 3");
    await tour.getByRole("button", { name: "다음" }).click();
    await expect(tour).toContainText("2 / 3");
    await tour.getByRole("button", { name: "다음" }).click();
    await expect(tour).toContainText("3 / 3");
    await tour.getByRole("button", { name: "시작하기" }).click();
    await expect(tour).toHaveCount(0);
    await replayFromSettings(page);
    await expect(tour).toContainText("1 / 3");
    await page.screenshot({ path: `${EVIDENCE}/D5-replay-again-1of3.png`, animations: "disabled" });
  });
});

test.describe("가입 전 사용자", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("D5: 로그인하지 않은 설정에도 「사용법 다시 보기」 가 있고, 누르면 홈에서 1 / 3 부터 열린다", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
    await page.getByRole("tab", { name: "마이" }).click();
    await page.getByRole("button", { name: "설정" }).click();
    await expect(page.getByText("약관과 사업자 정보")).toBeVisible();
    await expect(page.getByText("개인정보와 안전")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/D5-signed-out-settings.png` });
    await page.getByRole("button", { name: "사용법 다시 보기" }).click();
    const tour = tourOf(page);
    await expect(tour).toContainText("1 / 3");
    await page.screenshot({ path: `${EVIDENCE}/D5-signed-out-1of3.png`, animations: "disabled" });
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);
  });
});
