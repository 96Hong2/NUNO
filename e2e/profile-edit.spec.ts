import { expect, test, type Page } from "@playwright/test";

// 기대값은 로드맵 T8 DoD(plan_T8 D29, D30)와 와이어프레임 v29 의 「프로필 편집」, 「내 해시태그」 시트에서 가져온다.
test.use({ viewport: { width: 390, height: 844 } });

const toast = (page: Page) => page.getByRole("alert");
const editSheet = (page: Page) => page.getByRole("dialog", { name: "프로필 편집" });
const tagsSheet = (page: Page) => page.getByRole("dialog", { name: "내 해시태그" });

async function openMy(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
}

test("D29: 「프로필 편집」 에서 이름, 소개, 링크를 바꾸면 다시 열었을 때 바뀐 값이 남아 있다", async ({
  page,
}) => {
  await openMy(page);
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const sheet = editSheet(page);
  await expect(sheet).toBeVisible();
  await sheet.getByRole("textbox", { name: "이름" }).fill("하린");
  await sheet.getByRole("textbox", { name: "소개" }).fill("출근룩 기록해요");

  const link = sheet.getByRole("textbox", { name: "프로필 링크 주소" });
  await link.fill("인스타");
  await sheet.getByRole("button", { name: "링크 추가" }).click();
  await expect(toast(page)).toHaveText("주소가 맞는지 확인해 주세요");
  await link.fill("https://www.instagram.com/nuno_harin/");
  await sheet.getByRole("button", { name: "링크 추가" }).click();
  await expect(sheet.getByText("instagram.com/nuno_harin", { exact: true })).toBeVisible();
  await expect(sheet.getByText("1 / 5")).toBeVisible();

  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("프로필을 저장했어요");
  await expect(sheet).toHaveCount(0);

  // 앱을 다시 열어도 기기에 남아 있다.
  await openMy(page);
  await expect(page.getByText("출근룩 기록해요")).toBeVisible();
  await page.getByRole("button", { name: "프로필 편집" }).click();
  await expect(sheet.getByRole("textbox", { name: "이름" })).toHaveValue("하린");
  await expect(sheet.getByRole("textbox", { name: "소개" })).toHaveValue("출근룩 기록해요");
  await expect(sheet.getByText("instagram.com/nuno_harin", { exact: true })).toBeVisible();
});

test("D30: 「내 해시태그 고르기」 로 고른 해시태그가 다시 열었을 때 켜져 있다", async ({
  page,
}) => {
  await openMy(page);
  await page.getByRole("button", { name: "내 해시태그 고르기" }).click();
  const sheet = tagsSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "저장" })).toBeDisabled();
  await sheet.getByRole("checkbox", { name: "#무채색" }).click();
  await sheet.getByRole("checkbox", { name: "#오피스룩" }).click();
  await expect(sheet.getByText("2/5")).toBeVisible();
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("내 해시태그를 저장했어요");

  await openMy(page);
  await page.getByRole("button", { name: "해시태그 바꾸기" }).click();
  await expect(sheet.getByRole("checkbox", { name: "#무채색" })).toBeChecked();
  await expect(sheet.getByRole("checkbox", { name: "#오피스룩" })).toBeChecked();
  await expect(sheet.getByRole("checkbox", { name: "#발레코어" })).not.toBeChecked();
});

test("「프로필 편집」 에서 「바꾸기」 로 「내 해시태그」 를 다녀와도 고치던 소개가 남는다", async ({
  page,
}) => {
  await openMy(page);
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const edit = editSheet(page);
  await expect(edit).toBeVisible();
  await edit.getByRole("textbox", { name: "소개" }).fill("출근룩");
  await edit.getByRole("textbox", { name: "프로필 링크 주소" }).fill("instagram.com/harin");

  await edit.getByRole("button", { name: "해시태그 바꾸기" }).click();
  const tags = tagsSheet(page);
  await expect(tags).toBeVisible();
  await tags.getByRole("checkbox", { name: "#무채색" }).click();
  await tags.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("내 해시태그를 저장했어요");
  await expect(edit).toBeVisible();
  await expect(edit.getByRole("textbox", { name: "소개" })).toHaveValue("출근룩");
  await expect(edit.getByText("#무채색", { exact: true })).toBeVisible();

  await edit.getByRole("button", { name: "해시태그 바꾸기" }).click();
  await tagsSheet(page).getByRole("button", { name: "닫기" }).last().click();
  await expect(edit).toBeVisible();
  await expect(edit.getByRole("textbox", { name: "소개" })).toHaveValue("출근룩");

  // 링크 칸에 적고 「링크 추가」 를 누르지 않은 주소도 「저장」 때 더한다.
  await edit.getByRole("textbox", { name: "이름" }).fill("하린");
  await edit.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("프로필을 저장했어요");
  await expect(page.getByText("instagram.com/harin", { exact: true })).toBeVisible();
});
