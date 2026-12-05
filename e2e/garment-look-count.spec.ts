import { expect, test, type Page } from "@playwright/test";
import { passSignup } from "./signup";
import { pinReleaseScope } from "./release-scope";

// plan_W27 기획 확인 답 12, 15, 17번. 기대값은 기획자가 정한 결정에서 가져온다.
// 12: 옷장에 넣은 기본 제공 옷은 그 옷이 든 룩(기기 견본 룩, 서버 완성 룩)도 「룩 N개에 썼어요」 에 센다.
// 15: 무대 단추 이름은 「완성된 룩 보기」 다.
// 17: 온보딩을 건너뛴 사용자에게도 홈에서 처음 둘러보기 「1 / 3」 이 뜬다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/W27/answers";
const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const CAPE = "아이보리 케이프 벨티드 코트";
const COAT = "그레이 더블 울 하프코트";

const toast = (page: Page) => page.getByRole("alert");
const segment = (page: Page, label: "내 옷" | "담은 옷") =>
  page.getByRole("button", { name: new RegExp(`^${label} \\d+$`) });
const closetCard = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const tokenOf = (page: Page) =>
  page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");

async function openCloset(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
}

/** 「담은 옷」 칸의 그 옷을 「여러 벌 옮기기」 로 「내 옷」 칸에 옮기고 「내 옷」 칸을 연다 */
async function moveWantedToMine(page: Page, name: string) {
  await openCloset(page);
  await segment(page, "담은 옷").click();
  await expect(closetCard(page, name)).toBeVisible();
  await page.getByRole("button", { name: "여러 벌 옮기기" }).click();
  await page.getByRole("checkbox", { name }).click();
  await page.getByRole("button", { name: "1벌 내 옷으로 옮기기" }).click();
  await expect(toast(page)).toContainText("1벌을 내 옷으로 옮겼어요");
  await segment(page, "내 옷").click();
  await expect(closetCard(page, name)).toBeVisible();
}

test.describe("빈 저장소", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  // 2차 출시 범위에서는 로그인한 홈 시트가 「추천」, 「팔로잉」 피드다(T19). 1차 출시 홈 시트를 보려고 범위를 고정한다.
  test.beforeEach(async ({ page }) => {
    await pinReleaseScope(page, "first");
  });

  test("온보딩 첫 코디의 기본 제공 옷을 옷장에 담아 내 옷으로 옮기면 그 카드에 「룩 1개에 썼어요」 가 보인다", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await passSignup(page);
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("radio", { name: "하린" }).click();
    await page.getByRole("button", { name: "하린으로 시작" }).click();
    await page.getByRole("button", { name: "나중에 고를게요" }).click();
    await page.getByRole("radio", { name: "케이프 코트" }).click();
    await page.getByRole("radio", { name: "코튼 미니" }).click();
    await page.getByRole("button", { name: "이대로 입히기" }).click();
    // 「트윈에 입히고 있어요」 동안은 저장 단추가 눌리지 않는다. 사진이 뜬 뒤 누른다.
    await expect(
      page.getByRole("img", { name: "트윈이 고른 옷을 입은 사진" }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
    await page
      .getByRole("dialog", { name: "룩북 저장" })
      .getByRole("button", { name: "룩북에 저장", exact: true })
      .click();
    const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);

    // 기기 견본 룩 「첫 코디」 의 입은 옷 시트에서 케이프 코트 하나만 옷장에 담는다.
    await page.getByRole("button", { name: "첫 코디 룩 보기" }).click();
    await page.getByRole("button", { name: "첫 코디, 입은 옷 2벌 보기" }).click();
    const worn = page.getByRole("dialog", { name: "입은 옷 2벌" });
    await worn.getByRole("checkbox", { name: `${CAPE} 고르기` }).click();
    await worn.getByRole("button", { name: "옷장에 담기 1" }).click();
    await expect(toast(page)).toContainText("1벌을 옷장에 담았어요");
    await page.goto("/");

    await moveWantedToMine(page, CAPE);
    await expect(closetCard(page, CAPE).getByText("룩 1개에 썼어요")).toBeVisible();
    await expect(page.getByText("아직 룩에 안 썼어요")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/12_기기견본룩_내옷카드_룩1개에썼어요.png` });
  });

  test("온보딩 트윈 고르기에서 「건너뛰기」 를 눌러도 홈에서 처음 둘러보기 「1 / 3」 이 뜬다", async ({
    page,
  }) => {
    await page.goto("/");
    await passSignup(page);
    await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("button", { name: "건너뛰기" }).click();
    await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
    const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
    await expect(tour).toBeVisible();
    await expect(tour).toContainText("1 / 3");
    await expect(tour).toContainText("「코디」\u2060를 누르면 옷을 골라 트윈에 입힐 수 있어요");
    await expect(tour).toContainText("겹쳐 입혀 보기는 언제나 무료예요");
    // 처음 둘러보기 창이 서서히 나타나는 움직임을 끝낸 모습으로 찍는다.
    await page.screenshot({
      path: `${EVIDENCE}/17_온보딩건너뛴사용자_홈_처음둘러보기_1of3.png`,
      animations: "disabled",
    });
  });
});

test("완성 룩을 만들면 무대 단추가 「완성된 룩 보기」 이고, 그 룩의 기본 제공 옷을 내 옷으로 옮기면 「룩 1개에 썼어요」 가 보인다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: COAT, exact: true })
    .click();
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  const provider = await page.request.post(`${API_URL}/v1/dev/provider`, {
    headers: { Authorization: `Bearer ${await tokenOf(page)}` },
    data: { mode: "succeed", delayMs: 3000 },
  });
  expect(provider.ok()).toBe(true);
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).click();

  // 15: 다 만든 결과를 보지 않고 무대에 머물면 단추 글이 「완성된 룩 보기」 다.
  await expect(toast(page)).toContainText("완성 룩이 나왔어요", { timeout: 20_000 });
  const chip = page.getByRole("button", { name: "완성된 룩 보기" });
  await expect(chip).toHaveText("완성된 룩 보기");
  await expect(page.getByText("다 된 완성 룩 보기")).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  await page.screenshot({ path: `${EVIDENCE}/15_무대단추_완성된룩보기.png` });

  await chip.click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  // 서버 완성 룩의 입은 옷 시트에서 기본 제공 옷 코트를 옷장에 담는다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  const book = page.getByTestId("lookbook-book");
  // 룩이 한 장이면 이전, 다음 화살표가 없다(UX3 Y16).
  await expect(book.getByRole("button", { name: "다음 룩", exact: true })).toHaveCount(0);
  await expect(book.getByRole("button", { name: "이전 룩", exact: true })).toHaveCount(0);
  await expect(book.getByRole("button", { name: "입은 옷 1벌 보기", exact: true })).toHaveText(
    "입은 옷 1벌",
  );
  await page.screenshot({ path: "docs/plans/evidence/UX3/C1/Y16-1-single-look-no-arrows.png" });
  await book.getByRole("button", { name: "입은 옷 1벌 보기", exact: true }).click();
  const worn = page.getByRole("dialog", { name: "입은 옷 1벌" });
  // 고르기 전 단추 위 안내 문장이 없다(UX3 Y16).
  await expect(worn.getByText("옷을 골라 한꺼번에 입혀 보거나 옷장에 담아요")).toHaveCount(0);
  await page.screenshot({ path: "docs/plans/evidence/UX3/C1/Y16-2-worn-sheet-no-hint.png" });
  await worn.getByRole("checkbox", { name: `${COAT} 고르기` }).click();
  await worn.getByRole("button", { name: "옷장에 담기 1" }).click();
  await expect(toast(page)).toContainText("1벌을 옷장에 담았어요");
  await page.goto("/");

  await moveWantedToMine(page, COAT);
  await expect(closetCard(page, COAT).getByText("룩 1개에 썼어요")).toBeVisible();
  await expect(page.getByText("아직 룩에 안 썼어요")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/12_서버완성룩_내옷카드_룩1개에썼어요.png` });
});
