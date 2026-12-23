import { expect, test, type Page } from "@playwright/test";

// 저장하지 않은 체형, 치수, 옷 조정을 잃지 않는지. 기대값은 docs/plans/plan_UX36.md 의 DoD C1~C3 문장이다.
test.use({ viewport: { width: 402, height: 874 } });

const GARMENT = "비즈 비니";
const PHOTO = "e2e/fixtures/garments/beads-beanie.jpg";

const leaveSheet = (page: Page) => page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).and(page.locator(":not([inert] *)")).click();
const fittingCell = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name, exact: true }).click();

async function openFitting(page: Page, cell: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await fittingCell(page, cell);
}

test("C1: 체형 편집에서 바꾼 것이 있으면 나가기 전에 묻고, 「저장」 은 묻지 않고 돌아간다", async ({
  page,
}) => {
  await openFitting(page, "트윈");
  const height = page.getByRole("textbox", { name: "키" });
  const title = page.getByRole("heading", { level: 1, name: "하린 체형" });

  // 바꾸지 않았으면 묻지 않는다.
  await press(page, "체형");
  await expect(height).toHaveValue("162");
  await press(page, "뒤로");
  await expect(page).toHaveURL(/\/fitting\/twin/);
  await expect(leaveSheet(page)).toHaveCount(0);

  await press(page, "체형");
  await expect(height).toHaveValue("162");
  await press(page, "키 늘리기");
  await expect(height).toHaveValue("163");
  await press(page, "뒤로");
  await expect(leaveSheet(page)).toContainText("바꾼 체형은 사라져요");
  await press(page, "계속 수정");
  await expect(leaveSheet(page)).toHaveCount(0);
  await expect(title).toBeVisible();
  await expect(height).toHaveValue("163");

  // 브라우저 뒤로 가기도 같다.
  await page.goBack();
  await expect(leaveSheet(page)).toBeVisible();
  await press(page, "나가기");
  await expect(page).toHaveURL(/\/fitting\/twin/);

  await press(page, "체형");
  await expect(height).toHaveValue("162");
  await press(page, "키 늘리기");
  await press(page, "저장");
  await expect(page).toHaveURL(/\/fitting\/twin/);
  await expect(leaveSheet(page)).toHaveCount(0);
  await press(page, "체형");
  await expect(height).toHaveValue("163");
});

test("C2: 「치수 수정」 에서 바꾼 것이 있으면 나가기 전에 묻고, 되돌려 놓았으면 묻지 않는다", async ({
  page,
}) => {
  await openFitting(page, "옷장");
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(PHOTO);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await press(page, "다음");
  await page.getByRole("textbox", { name: "이름" }).fill(GARMENT);
  await press(page, "다음");
  // 새로 넣는 옷은 초안이 남아 4 / 4 에서 바꾸고 뒤로 가도 묻지 않는다.
  await press(page, "크게");
  await press(page, "뒤로");
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await expect(leaveSheet(page)).toHaveCount(0);
  await page.waitForTimeout(700);
  await press(page, "다음");
  await expect(page.getByText("105%", { exact: true })).toBeVisible();
  await press(page, "내 옷에 추가");
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();

  await openFitting(page, "옷장");
  await press(page, GARMENT);
  const title = page.getByRole("heading", { name: "치수 수정" });
  const percent = (text: string) => page.getByText(text, { exact: true });
  await press(page, "수정");
  await expect(percent("105%")).toBeVisible();
  await press(page, "크게");
  await expect(percent("110%")).toBeVisible();
  await press(page, "뒤로");
  await expect(leaveSheet(page)).toContainText("바꾼 치수와 위치는 사라져요");
  await press(page, "계속 수정");
  await expect(title).toBeVisible();
  await expect(percent("110%")).toBeVisible();

  // 처음 값으로 되돌리면 묻지 않는다.
  await press(page, "작게");
  await expect(percent("105%")).toBeVisible();
  await press(page, "뒤로");
  await expect(title).toHaveCount(0);
  await expect(leaveSheet(page)).toHaveCount(0);

  await press(page, "수정");
  await press(page, "M");
  await press(page, "뒤로");
  await leaveSheet(page).getByRole("button", { name: "나가기" }).click();
  await expect(title).toHaveCount(0);

  await press(page, "수정");
  await expect(page.getByRole("button", { name: "M", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await press(page, "M");
  await press(page, "저장");
  await expect(page.getByRole("alert")).toContainText("치수를 수정했어요");
  await expect(title).toHaveCount(0);
  await expect(leaveSheet(page)).toHaveCount(0);
});

test("C3: 「옷 조정」 에서 조정한 뒤 뒤로 가기를 하면 묻고, 「취소」 와 「완료」 는 묻지 않는다", async ({
  page,
}) => {
  await openFitting(page, "코디");
  const title = page.getByRole("heading", { name: "옷 조정" });
  const size = page.getByRole("slider", { name: "크기" });
  const grow = async () => {
    await size.focus();
    await page.keyboard.press("ArrowRight");
    await expect(size).not.toHaveAttribute("aria-valuenow", "100");
  };

  await press(page, "조정하기");
  await expect(size).toHaveAttribute("aria-valuenow", "100");
  await grow();
  const grown = await size.getAttribute("aria-valuenow");
  await page.goBack();
  await expect(leaveSheet(page)).toContainText("조정한 내용은 사라져요");
  await press(page, "계속 조정");
  await expect(title).toBeVisible();
  await expect(size).toHaveAttribute("aria-valuenow", grown!);
  await page.goBack();
  await leaveSheet(page).getByRole("button", { name: "나가기" }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);

  await press(page, "조정하기");
  await expect(size).toHaveAttribute("aria-valuenow", "100");
  await grow();
  await press(page, "취소");
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await expect(leaveSheet(page)).toHaveCount(0);

  await press(page, "조정하기");
  await expect(size).toHaveAttribute("aria-valuenow", "100");
  await grow();
  await press(page, "완료");
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await expect(leaveSheet(page)).toHaveCount(0);
  await press(page, "조정하기");
  await expect(size).toHaveAttribute("aria-valuenow", grown!);
});
