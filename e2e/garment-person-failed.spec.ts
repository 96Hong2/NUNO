import { expect, test, type Page } from "@playwright/test";

// 사람이 든 사진도 배경을 지우지 못하면, 자르기 다음에 「배경을 지우지 못했어요」 와 「다시 시도」 를 보인다.
// 자르기 화면이 늘 자르기 영역을 정해 넘기므로, 실패 화면을 건너뛸지는 손본 값이 아니라
// 실패 화면에서 원본 손보기를 골랐는지로 정한다.
// person-yuna-nocut 은 웹 견본에서 얼굴은 찾았지만 누끼가 없는 사진이다(아이폰 Vision 실패와 같은 꼴).

const PHOTO = "e2e/fixtures/garments/person-yuna-nocut.jpg";
const EVIDENCE = "docs/plans/evidence/T12";
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });

test.use({ viewport: { width: 390, height: 844 } });

test("사람이 든 사진의 배경을 지우지 못하면 자르기 다음에 실패 화면과 「다시 시도」 가 보이고, 「직접 다듬기」 를 고른 뒤에는 다시 와도 실패 화면을 건너뛴다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가" }).last().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(PHOTO);

  await expect(page.getByRole("heading", { name: "옷만 보이도록 잘라 주세요" })).toBeVisible();
  await page.getByRole("button", { name: "이대로 자르기" }).click();

  await expect(page.getByRole("heading", { name: "배경을 지우지 못했어요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await shot(page, "c-web-person-failed");

  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(page.getByText("이번에도 배경을 지우지 못했어요. 직접 다듬어 주세요")).toBeVisible();
  await expect(page.getByRole("heading", { name: "배경을 지우지 못했어요" })).toBeVisible();

  await page.getByRole("button", { name: "직접 다듬기" }).click();
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "다음" })).toBeVisible();

  // 자르기 화면으로 돌아갔다 다시 넘어와도 고른 원본 손보기가 남는다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("heading", { name: "옷만 보이도록 잘라 주세요" })).toBeVisible();
  await page.getByRole("button", { name: "이대로 자르기" }).click();
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 시도" })).toHaveCount(0);
  await shot(page, "c-web-person-original-chosen");
});
