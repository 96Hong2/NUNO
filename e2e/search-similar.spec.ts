import { expect, test, type Page } from "@playwright/test";

// 기대값은 로드맵 T9 DoD D28, D31 문장과 plan_T9 「화면 테스트 시나리오」, 결정 44~46 이다.
// 준비 옷은 옷 추가 화면에서 앨범 사진으로 넣고 종류, 색, 이름을 정한다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const FIXTURES = "e2e/fixtures/garments";

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });

async function openCloset(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
}

/** 「옷 추가」 → 「앨범에서 고르기」 로 상의, 블랙, 「이미 가진 옷」 옷을 그 이름으로 넣는다 */
async function addBlackTop(page: Page, name: string) {
  await page.getByRole("button", { name: "옷 추가" }).last().click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "앨범에서 고르기" }).click();
  await (await chooser).setFiles(`${FIXTURES}/knit-stripe.jpg`);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  // 종류는 사진을 보고 미리 채워질 수 있다. 켜진 칩을 다시 누르면 꺼지므로 꺼져 있을 때만 누른다.
  const top = page.getByRole("button", { name: "상의", exact: true });
  if ((await top.getAttribute("aria-pressed")) !== "true") await top.click();
  await expect(top).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("radio", { name: /이미 가진 옷/ }).click();
  await page.getByRole("radio", { name: "블랙" }).click();
  await page.getByRole("textbox", { name: "이름" }).fill(name);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
}

test("D31: 옷장 머리 줄 「검색」 으로 「검색」 화면을 열고, 내 옷 이름 일부로 「상품」 탭에서 그 옷을 찾고, 없는 검색어는 결과가 없다고 안내한다", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  await openCloset(page);
  await addBlackTop(page, "검정 니트 A");

  await expect(page.getByRole("button", { name: "옷 추가", exact: true })).toBeVisible();
  await shot(page, "d31-closet-search-button");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page.getByRole("heading", { name: "검색", exact: true })).toBeVisible();
  const field = page.getByRole("textbox", { name: "검색어" });
  await expect(field).toHaveAttribute("placeholder", "숏패딩 코디, 롱코트");

  await field.fill("니트 a");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "검색 결과" });
  await expect(tabs.getByRole("tab")).toHaveText([/^코디 \d+$/, /^상품 \d+$/]);
  await tabs.getByRole("tab", { name: /^상품 / }).click();
  await expect(tabs.getByRole("tab", { name: /^상품 / })).toHaveAttribute("aria-selected", "true");
  const found = page.getByRole("button", { name: "검정 니트 A", exact: true });
  await expect(found).toBeVisible();
  await expect(found).toContainText("내 옷");
  await shot(page, "d31-search-result");

  await field.fill("없는검색어zz");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(tabs.getByRole("tab")).toHaveText(["코디 0", "상품 0"]);
  await expect(page.getByText("「없는검색어zz」 결과가 없어요.", { exact: true })).toBeVisible();
  await shot(page, "d31-search-none");

  // 검색 결과의 옷 카드를 누르면 그 옷 상세가 열린다.
  await field.fill("검정 니트");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByRole("button", { name: "검정 니트 A", exact: true }).click();
  await expect(page.getByRole("heading", { name: "검정 니트 A" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("D28: 옷 상세 「유사 상품 비교」 를 누르면 「유사 상품」 시트가 열리고 같은 분류, 같은 색 옷장 옷이 보인다", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto("/");
  await openCloset(page);
  await addBlackTop(page, "검정 니트 A");
  await addBlackTop(page, "검정 니트 B");

  await page.getByRole("button", { name: "검정 니트 A", exact: true }).click();
  await expect(page.getByRole("heading", { name: "검정 니트 A" })).toBeVisible();
  await page.getByRole("button", { name: /^유사 상품 비교/ }).click();

  const sheet = page.getByRole("dialog", { name: "유사 상품" });
  await expect(sheet).toBeVisible();
  const similar = sheet.getByRole("button", { name: "검정 니트 B", exact: true });
  await expect(similar).toBeVisible();
  await expect(similar).toContainText("내 옷");
  // 고른 옷 자신은 후보 카드로 다시 나오지 않는다.
  await expect(sheet.getByRole("button", { name: "검정 니트 A", exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "코디에 담기" })).toBeVisible();
  await shot(page, "d28-similar-sheet");

  // 옷장 옷 후보를 누르면 그 옷 상세가 열린다.
  await similar.click();
  await expect(page.getByRole("heading", { name: "검정 니트 B" })).toBeVisible();

  expect(errors).toEqual([]);
});
