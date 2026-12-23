import { expect, test, type Page } from "@playwright/test";
import { pinReleaseScope, unpinSwitches } from "./release-scope";
import { signInWithGold } from "./server-looks";

// 앱을 다시 켤 때 하단 탭과 홈 검색창. 기대값은 docs/plans/plan_UX25.md 의 DoD S1~S4 문장이다.
// 응답이 없는 서버는 스위치 요청을 받고 답하지 않는 것으로, 닿지 않는 서버는 API 요청을 모두 끊어 만든다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX25";
const SWITCHES = "**/v1/feature-switches";
const FIVE = ["홈", "탐색", "피팅룸", "찜", "마이"];
const THREE = ["홈", "피팅룸", "마이"];

/** 하단 탭 이름. 홈 안의 칸 줄도 tab 이라 하단 탭 막대로 좁힌다 */
const bottomTabs = (page: Page) =>
  page
    .getByRole("tablist")
    .filter({ has: page.getByRole("tab", { name: "마이", exact: true }) })
    .getByRole("tab");
const searchBar = (page: Page) => page.getByRole("button", { name: "탐색 검색 열기" });

/** 스위치 응답을 붙잡아 둔 채 앱을 다시 켠다 */
async function relaunchWaiting(page: Page) {
  await page.route(SWITCHES, () => undefined);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "NUNO" })).toBeVisible();
  await expect(bottomTabs(page).first()).toBeVisible();
}

async function openedBefore(page: Page) {
  await signInWithGold(page, 10);
  await page.goto("/");
  await expect(bottomTabs(page)).toHaveText(FIVE);
}

test("S1: 다시 켜면 스위치 응답이 오기 전에도 탭 다섯과 검색창이 보인다", async ({ page }) => {
  await openedBefore(page);
  await relaunchWaiting(page);
  await expect(bottomTabs(page)).toHaveText(FIVE, { timeout: 1_000 });
  await expect(searchBar(page)).toBeVisible({ timeout: 1_000 });
  await page.screenshot({ path: `${EVIDENCE}/S1-before-answer.png` });
});

test("S2: 서버에 닿지 않는 채 다시 켜도 탭 다섯이 남고 「찜」 은 불러오지 못했다고 알린다", async ({
  page,
}) => {
  await openedBefore(page);
  await page.route("**/v1/**", (route) => route.abort("internetdisconnected"));
  await page.goto("/");
  await expect(bottomTabs(page)).toHaveText(FIVE);
  await page.getByRole("tab", { name: "찜", exact: true }).click();
  await expect(page.getByText("찜 목록을 불러오지 못했어요")).toBeVisible();
  await expect(bottomTabs(page)).toHaveText(FIVE);
  await page.screenshot({ path: `${EVIDENCE}/S2-offline.png` });
});

test("S3: 2차 출시 범위가 꺼진 것을 읽으면 탭이 셋이 되고, 다음에 켤 때는 처음부터 셋이다", async ({
  page,
}) => {
  await openedBefore(page);
  await pinReleaseScope(page, "first");
  await page.goto("/");
  await expect(bottomTabs(page)).toHaveText(THREE);
  await expect(searchBar(page)).toHaveCount(0);

  await unpinSwitches(page);
  await relaunchWaiting(page);
  await expect(bottomTabs(page)).toHaveText(THREE, { timeout: 1_000 });
});

test("S4: 로그아웃한 뒤 다시 켜면 처음부터 탭이 셋이다", async ({ page }) => {
  await openedBefore(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page
    .getByRole("dialog", { name: "로그아웃할까요?" })
    .getByRole("button", { name: "로그아웃" })
    .click();
  await expect(page.getByRole("alert")).toContainText("로그아웃했어요");
  await relaunchWaiting(page);
  await expect(bottomTabs(page)).toHaveText(THREE, { timeout: 1_000 });
});
