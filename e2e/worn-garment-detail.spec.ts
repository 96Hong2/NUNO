import { expect, test, type Page } from "@playwright/test";
import { API_URL, makeResult, signInWithGold } from "./server-looks";
import { passSignup } from "./signup";
import { pinReleaseScope } from "./release-scope";

// 기대값은 로드맵 T11 DoD D5, D6, D7 문장과 plan_T11 「화면 문구」 표(와이어프레임 v31)에서 가져온다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T11";
const FIXTURES = "e2e/fixtures/garments";
const CAPE = "아이보리 케이프 벨티드 코트";
const MINI = "화이트 코튼 미니스커트";

const toast = (page: Page) => page.getByRole("alert");
/** 기본 제공 옷 상세 안에서 찾는다. 뒤에 남은 룩 화면의 입은 옷 시트에도 「옷장에 담기」 가 있다 */
const detail = (page: Page) => page.getByTestId("sample-garment");
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${EVIDENCE}/${name}.jpg`, type: "jpeg", quality: 80 });
const segment = (page: Page, label: "내 옷" | "담은 옷") =>
  page.getByRole("button", { name: new RegExp(`^${label} \\d+$`) });

/** 빈 기기에서 케이프 코트와 코튼 미니로 「첫 코디」 를 저장하고 처음 둘러보기를 건너뛴다 */
async function onboardWithFirstLook(page: Page) {
  await page.goto("/");
  await passSignup(page);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("radio", { name: "하린" }).click();
  await page.getByRole("button", { name: "하린으로 시작" }).click();
  await page.getByRole("button", { name: "나중에 고를게요" }).click();
  await page.getByRole("radio", { name: "케이프 코트" }).click();
  await page.getByRole("radio", { name: "코튼 미니" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await expect(page.getByRole("img", { name: "트윈이 고른 옷을 입은 사진" }).first()).toBeVisible();
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await page
    .getByRole("dialog", { name: "룩북 저장" })
    .getByRole("button", { name: "룩북에 저장", exact: true })
    .click();
  const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
  await tour.getByRole("button", { name: "건너뛰기" }).click();
  await expect(tour).toHaveCount(0);
}

async function openWornSheet(page: Page) {
  await page.getByRole("button", { name: "첫 코디 룩 보기" }).click();
  await page.getByRole("button", { name: "첫 코디, 입은 옷 2벌 보기" }).click();
  const worn = page.getByRole("dialog", { name: "입은 옷 2벌" });
  await expect(worn).toBeVisible();
  return worn;
}

test.describe("빈 저장소", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  // 2차 출시 범위에서는 로그인한 홈 시트가 「추천」, 「팔로잉」 피드다(T19). 1차 출시 홈 시트를 보려고 범위를 고정한다.
  test.beforeEach(async ({ page }) => {
    await pinReleaseScope(page, "first");
  });

  test("D5, D6: 입은 옷 시트의 옷 줄로 기본 제공 옷 상세를 열고 「옷장에 담기」 와 알림 버튼 둘을 쓴다", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await onboardWithFirstLook(page);
    const worn = await openWornSheet(page);

    // 미니스커트를 고른 채 케이프 코트 줄(체크 상자 밖)을 누르면 상세가 열린다.
    await worn.getByRole("checkbox", { name: `${MINI} 고르기` }).click();
    await worn.getByRole("button", { name: `${CAPE} 상세 보기` }).click();
    await expect(page.getByRole("heading", { name: CAPE, level: 1 })).toBeVisible();
    await expect(detail(page).getByText("아우터", { exact: true })).toBeVisible();
    // 기본 제공 옷 상세에는 가격, 판매처 링크, 공유 버튼이 없다.
    await expect(page.getByRole("button", { name: "공유" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /상품 보기/ })).toHaveCount(0);
    await shot(page, "d5-sample-detail");

    // 「옷장에 담기」 → 「담은 옷에 추가했어요」 알림과 버튼 둘, 버튼 글자는 「옷장에 있어요」
    await detail(page).getByRole("button", { name: "옷장에 담기", exact: true }).click();
    await expect(toast(page)).toContainText(`${CAPE}를 담은 옷에 추가했어요`);
    await expect(toast(page).getByRole("button", { name: "이미 가진 옷" })).toBeVisible();
    await expect(toast(page).getByRole("button", { name: "옷장에서 보기" })).toBeVisible();
    await expect(
      detail(page).getByRole("button", { name: "옷장에 있어요", exact: true }),
    ).toBeVisible();
    await shot(page, "d6-kept-toast");

    // 「이미 가진 옷」 은 그 옷을 「내 옷」 칸으로 옮긴다.
    await toast(page).getByRole("button", { name: "이미 가진 옷" }).click();
    await expect(toast(page)).toContainText(`${CAPE}를 내 옷으로 옮겼어요`);
    await detail(page).getByRole("button", { name: "옷장에 있어요", exact: true }).click();
    await expect(toast(page)).toContainText("이미 내 옷에 있어요");

    // 뒤로 가면 입은 옷 시트가 고른 상태 그대로 보이고, 케이프 코트 줄은 「옷장에 있음」 이다.
    await detail(page).getByRole("button", { name: "뒤로" }).click();
    await expect(worn).toBeVisible();
    await expect(worn.getByRole("checkbox", { name: `${MINI} 고르기` })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(worn.getByRole("checkbox", { name: `${CAPE} 고르기` })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(worn.getByText("옷장에 있음")).toHaveCount(1);
    await shot(page, "d5-back-to-sheet");

    // 미니스커트 상세에서 담고 「옷장에서 보기」 를 누르면 옷장 「담은 옷」 칸이 열린다.
    await worn.getByRole("button", { name: `${MINI} 상세 보기` }).click();
    await expect(page.getByRole("heading", { name: MINI, level: 1 })).toBeVisible();
    await detail(page).getByRole("button", { name: "옷장에 담기", exact: true }).click();
    await expect(toast(page)).toContainText(`${MINI}를 담은 옷에 추가했어요`);
    await toast(page).getByRole("button", { name: "옷장에서 보기" }).click();
    await expect(segment(page, "담은 옷")).toHaveAttribute("aria-pressed", "true");
    await expect(segment(page, "담은 옷")).toHaveText(/담은 옷 1/);
    await expect(segment(page, "내 옷")).toHaveText(/내 옷 1/);
    await expect(page.getByRole("button", { name: MINI, exact: true })).toBeVisible();
    await shot(page, "d6-closet-wanted");
  });

  test("D6: 옷장 칸이 가득 차면 기본 제공 옷 상세의 「옷장에 담기」 가 「옷장 칸 추가」 시트를 연다", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await onboardWithFirstLook(page);
    await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
    await page.evaluate(async () => {
      const add = (
        globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> }
      ).nunoAddBuiltInGarments;
      await add(100);
    });
    const worn = await openWornSheet(page);
    await worn.getByRole("button", { name: `${CAPE} 상세 보기` }).click();
    await detail(page).getByRole("button", { name: "옷장에 담기", exact: true }).click();
    const full = page.getByRole("dialog", { name: "옷장 100칸이 다 찼어요" });
    await expect(full.getByRole("button", { name: "옷장 칸 추가" })).toBeVisible();
    await expect(full.getByText("내 옷장 100 / 100칸", { exact: true })).toBeVisible();
    await shot(page, "d6-closet-full");
    await full.getByRole("button", { name: "닫기" }).click();
    // 담지 않았으니 버튼은 그대로 「옷장에 담기」 다.
    await expect(
      detail(page).getByRole("button", { name: "옷장에 담기", exact: true }),
    ).toBeVisible();
  });
});

/** 앨범 사진으로 「내 옷」 에 옷을 추가한다. link 가 있으면 「판매처 링크」 칸에 넣는다 */
async function addGarment(page: Page, photo: string, name: string, link?: string) {
  await page.getByRole("button", { name: "옷 추가" }).last().click();
  const sheet = page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" });
  const chooser = page.waitForEvent("filechooser");
  await sheet.getByRole("button", { name: "앨범에서 고르기" }).click();
  await (await chooser).setFiles(`${FIXTURES}/${photo}`);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("radio", { name: "이미 가진 옷" }).click();
  await page.getByLabel("이름", { exact: true }).fill(name);
  if (link) {
    await page.getByRole("button", { name: "추가 정보 입력" }).click();
    await page.getByLabel("판매처 링크").fill(link);
  }
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();
  await page.getByRole("button", { name: "내 옷에 추가" }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).click();
}

test("D7: 판매처 링크가 있는 옷 상세의 공유 버튼은 링크를 복사하고, 링크 없는 옷 상세에는 공유 버튼이 없다", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();

  const link = "https://monowhale.kr/products/stripe-knit";
  await addGarment(page, "knit-stripe.jpg", "줄무늬 니트", link);
  await page.getByRole("button", { name: "줄무늬 니트", exact: true }).click();
  await expect(page.getByRole("heading", { name: "줄무늬 니트", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "공유", exact: true }).click();
  await expect(toast(page)).toContainText("상품 링크를 복사했어요");
  expect(await page.evaluate<string>("navigator.clipboard.readText()")).toBe(link);
  await shot(page, "d7-share-copied");

  await page.getByRole("button", { name: "뒤로" }).click();
  await addGarment(page, "hline-skirt.jpg", "H라인 스커트");
  await page.getByRole("button", { name: "H라인 스커트", exact: true }).click();
  await expect(page.getByRole("heading", { name: "H라인 스커트", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "공유", exact: true })).toHaveCount(0);
  await shot(page, "d7-no-link-no-share");
});

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const KNIT = "줄무늬 니트";
const GONE = "이 휴대폰 「내 옷」에 없어요";

test("D5: 룩북 크게 보기의 입은 옷 시트에서 옷장 옷은 옷 상세, 기본 제공 옷은 기본 제공 옷 상세를 열고, 지운 옷 줄은 눌리지 않는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const token = await signInWithGold(page, 12);

  // 「내 옷」 에 니트를 넣고, 옷 상세 주소에서 옷 ID 를 읽는다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await addGarment(page, "knit-stripe.jpg", KNIT);
  await page.getByRole("button", { name: KNIT, exact: true }).click();
  await expect(page.getByRole("heading", { name: KNIT, level: 1 })).toBeVisible();
  const garmentId = /\/garment\/([^/?#]+)/.exec(page.url())?.[1] ?? "";
  expect(garmentId).not.toBe("");
  await page.getByRole("button", { name: "뒤로" }).click();

  // 코트로 만든 완성 룩을 니트도 입은 룩으로 「모든 룩」 에 저장한다.
  const jobId = await makeResult(page, token, COAT);
  const kept = await page.request.post(`${API_URL}/v1/generation-jobs/${jobId}/keep`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      wornItems: [
        { id: `s:${COAT.key}`, name: COAT.name, category: COAT.category, closet: null },
        { id: `g:${garmentId}`, name: KNIT, category: "top", closet: "mine" },
      ],
    },
  });
  expect(kept.ok()).toBe(true);

  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  const book = page.getByTestId("lookbook-book");
  await book.getByRole("button", { name: "입은 옷 2벌 보기", exact: true }).click();
  const worn = page.getByRole("dialog", { name: "입은 옷 2벌" });
  await expect(worn).toBeVisible();
  const knitBox = worn.getByRole("checkbox", { name: `${KNIT} 고르기` });
  const coatBox = worn.getByRole("checkbox", { name: `${COAT.name} 고르기` });

  // 옷장 옷 줄은 옷 상세를 연다. 돌아오면 고른 체크가 남는다.
  await knitBox.click();
  await worn.getByRole("button", { name: `${KNIT} 상세 보기` }).click();
  await expect(page.getByRole("heading", { name: KNIT, level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "옷 삭제" })).toBeVisible();
  await shot(page, "d5-book-garment-detail");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(worn).toBeVisible();
  await expect(knitBox).toHaveAttribute("aria-checked", "true");

  // 기본 제공 옷 줄은 기본 제공 옷 상세를 연다. 담고 돌아오면 그 줄이 「옷장에 있음」 이 되고 고른 체크는 남는다.
  await expect(worn.getByText("옷장에 있음")).toHaveCount(1);
  await worn.getByRole("button", { name: `${COAT.name} 상세 보기` }).click();
  await expect(page.getByRole("heading", { name: COAT.name, level: 1 })).toBeVisible();
  await detail(page).getByRole("button", { name: "옷장에 담기", exact: true }).click();
  await expect(toast(page)).toContainText(`${COAT.name}를 담은 옷에 추가했어요`);
  await detail(page).getByRole("button", { name: "뒤로" }).click();
  await expect(worn).toBeVisible();
  await expect(worn.getByText("옷장에 있음")).toHaveCount(2);
  await expect(knitBox).toHaveAttribute("aria-checked", "true");

  // 둘 다 고른 채 니트 상세에서 「옷 삭제」 를 하고 돌아온다.
  await coatBox.click();
  await expect(worn.getByRole("button", { name: "트윈에 입혀 보기 2" })).toBeVisible();
  await worn.getByRole("button", { name: `${KNIT} 상세 보기` }).click();
  await page.getByRole("button", { name: "옷 삭제" }).click();
  await page
    .getByRole("dialog", { name: "이 옷을 삭제할까요?" })
    .getByRole("button", { name: "삭제", exact: true })
    .click();
  await expect(worn).toBeVisible();

  // 지운 옷 줄: 체크 상자와 상세 보기 버튼이 없고, 줄 글자를 눌러도 옷 상세가 뜨지 않는다.
  await expect(worn.getByText(GONE, { exact: true })).toBeVisible();
  await expect(knitBox).toHaveCount(0);
  await expect(worn.getByRole("button", { name: `${KNIT} 상세 보기` })).toHaveCount(0);
  await worn.getByText(KNIT, { exact: true }).click();
  await expect(page.getByRole("heading", { name: KNIT, level: 1 })).toHaveCount(0);
  await expect(worn).toBeVisible();

  // 고른 줄에서 지운 옷이 빠져 버튼 수가 남은 한 벌이다.
  await expect(coatBox).toHaveAttribute("aria-checked", "true");
  await expect(worn.getByRole("button", { name: "트윈에 입혀 보기 1" })).toBeVisible();
  await expect(worn.getByRole("button", { name: "전체 선택 해제" })).toBeVisible();
  await shot(page, "d5-book-gone-row");
});
