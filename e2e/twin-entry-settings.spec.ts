import { expect, test, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";

// 기대값은 로드맵 T11 DoD D8, D9, D10 과 와이어프레임 v31 홈 무대, 「내 트윈」 시트, 설정 화면에서 가져온다.
// 온보딩 준비 단계는 트윈 고르기를 건너뛰어 하린이 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T11";
const PROFILE_NAME = "주말 코디러";

// 콘솔 오류와 페이지 오류가 하나라도 있으면 통과가 아니다.
let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
});
test.afterEach(() => {
  expect(errors).toEqual([]);
});

const imagesLoaded = (page: Page) =>
  page.waitForFunction("Array.from(document.images).every((image) => image.complete)");
const editHeading = (page: Page, name: string) =>
  page.locator("h1:not([inert] *)").filter({ hasText: `${name} 꾸미기` });
const twinFace = (page: Page) => page.getByRole("button", { name: /, 트윈 메뉴 열기$/ });
const myTwinSheet = (page: Page) => page.getByRole("dialog", { name: "내 트윈" });
const profileCard = (page: Page) =>
  page
    .getByRole("button", { name: "프로필 편집" })
    .filter({ has: page.getByTestId("settings-twin-face") });

/** 카드의 트윈 얼굴 그림이 실제로 받아져 그려졌는지 본다 */
async function expectTwinFaceDrawn(page: Page) {
  const face = profileCard(page).getByTestId("settings-twin-face-image");
  await expect(face).toBeVisible();
  const img = profileCard(page).locator("img");
  await expect(img).toHaveCount(1);
  await expect
    .poll(() =>
      img.evaluate((el) => {
        const image = el as unknown as { complete: boolean; naturalWidth: number };
        return image.complete && image.naturalWidth > 0;
      }),
    )
    .toBe(true);
}

async function openSettings(page: Page) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(profileCard(page)).toBeVisible();
}

test("D8: 홈 무대 오른쪽 첫 자리 「트윈 꾸미기」 를 누르면 「하린 꾸미기」 화면이 열린다", async ({
  page,
}) => {
  await page.goto("/");
  const edit = page.getByRole("button", { name: "트윈 꾸미기", exact: true });
  await expect(edit).toBeVisible();
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D8_홈무대_트윈꾸미기.png` });

  await edit.click();
  await expect(page).toHaveURL("/twin/edit");
  await expect(editHeading(page, "하린")).toBeVisible();
  await expect(page.getByTestId("twin-edit-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${EVIDENCE}/D8_트윈꾸미기_화면.png` });
});

test("D9: 「코디」 칸 트윈 얼굴이 「내 트윈」 시트를 열고, 「바꾸기」 로 트윈을 바꾸고, 「트윈 꾸미기」 줄이 편집기를 연다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page).toHaveURL("/fitting/coordi");
  await expect(twinFace(page)).toHaveAccessibleName("하린, 트윈 메뉴 열기");

  await twinFace(page).click();
  const sheet = myTwinSheet(page);
  await expect(sheet.getByRole("heading", { name: "내 트윈" })).toBeVisible();
  await expect(sheet.getByText("★ 대표 트윈", { exact: true })).toBeVisible();
  const faces = sheet.getByRole("group", { name: "트윈 목록" }).getByRole("button");
  await expect(faces).toHaveCount(6);
  const current = sheet.getByRole("button", { name: "하린, 지금 코디 중인 트윈" });
  await expect(current).toContainText("코디 중");
  for (const label of [
    "유나로 바꾸기",
    "세린으로 바꾸기",
    "모아로 바꾸기",
    "루루로 바꾸기",
    "노엘로 바꾸기",
  ])
    await expect(sheet.getByRole("button", { name: label })).toContainText("바꾸기");
  await expect(sheet.getByRole("button", { name: "트윈 꾸미기" })).toContainText(
    "하린의 얼굴과 헤어, 체형을 바꿔요",
  );
  await expect(sheet.getByRole("button", { name: "트윈 꾸미기" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D9_내트윈_시트.png` });

  await sheet.getByRole("button", { name: "유나로 바꾸기" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(twinFace(page)).toHaveAccessibleName("유나, 트윈 메뉴 열기");

  await twinFace(page).click();
  await expect(sheet.getByRole("button", { name: "유나, 지금 코디 중인 트윈" })).toContainText(
    "코디 중",
  );
  await expect(sheet.getByRole("button", { name: "하린으로 바꾸기" })).toBeVisible();
  const editRow = sheet.getByRole("button", { name: "트윈 꾸미기" });
  await expect(editRow).toContainText("유나의 얼굴과 헤어, 체형을 바꿔요");
  await expect(editRow).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D9_유나로_바꾼뒤_시트.png` });

  // 「트윈 꾸미기」 줄은 무대 트윈을 라우트 값으로 넘겨 연다(plan_UX3 리뷰 반영).
  await editRow.click();
  await expect(page).toHaveURL("/twin/edit?twin=yuna");
  await expect(editHeading(page, "유나")).toBeVisible();
});

test("D10: 설정 맨 위 프로필 카드는 가입 전후 모두 있고, 카드로 바꾼 이름이 카드와 마이에 보이며, 1차 출시 범위에서 가입 뒤에만 「비공개 베타 테스트 초대」 줄이 있다", async ({
  page,
}) => {
  // 「비공개 베타 테스트 초대」 줄은 1차 출시 범위에서만 보인다(plan_W4D 결정 8).
  await pinReleaseScope(page, "first");
  await page.goto("/");
  await openSettings(page);
  // 준비 저장소는 간편 가입 닉네임 「은홍2」 로 온보딩을 마쳐, 그 닉네임이 프로필 이름이다(UX3 Y27).
  await expect(profileCard(page)).toContainText("은홍2");
  await expectTwinFaceDrawn(page);
  await expect(page.getByText("비공개 베타 테스트 초대")).toHaveCount(0);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D10_가입전_설정.png` });

  await profileCard(page).click();
  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL("/settings");
  await sheet.getByRole("textbox", { name: "이름" }).fill(PROFILE_NAME);
  await page.screenshot({ path: `${EVIDENCE}/D10_설정위_프로필편집시트.png` });
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("alert")).toHaveText("프로필을 저장했어요");
  await expect(sheet).toHaveCount(0);
  await expect(profileCard(page)).toContainText(PROFILE_NAME);

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/my");
  await expect(page.getByText(PROFILE_NAME, { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D10_마이_바꾼이름.png` });

  // 시험 계정으로 가입한 뒤 설정을 다시 연다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(page.getByText("받은 자료는 30일 보관한 뒤 삭제해요")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  await openSettings(page);
  await expect(profileCard(page)).toContainText(PROFILE_NAME);
  await expectTwinFaceDrawn(page);
  await expect(page.getByText("비공개 베타 테스트 초대", { exact: true })).toBeVisible();
  await expect(page.getByText("초대 코드로 들어왔어요", { exact: true })).toBeVisible();
  await expect(page.getByText("참여 중", { exact: true })).toBeVisible();
  // 「계정」 묶음의 첫 줄이다.
  const beta = await page.getByText("비공개 베타 테스트 초대", { exact: true }).boundingBox();
  const restore = await page.getByText("구매 내역 복원", { exact: true }).boundingBox();
  expect(beta && restore && beta.y < restore.y).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 10_000 });
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D10_가입뒤_설정.png`, fullPage: true });
});
