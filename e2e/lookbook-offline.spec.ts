import { expect, test, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { lookbookWith, saveLooks, signInWithGold } from "./server-looks";
import { passSignup } from "./signup";

// 서버에 닿지 않을 때의 룩북, 마이, 게시물 올리기. 기대값은 docs/plans/plan_UX22.md 의 DoD P1~P5 문장이다.
// 서버 룩은 API 로 만들고, 룩과 룩북 목록 요청만 끊어 닿지 않는 상태를 만든다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX22";
const WAIT_EVIDENCE = "docs/plans/evidence/UX23";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const MUSTANG = { key: "w06", name: "블랙 시어링 무스탕 자켓", category: "outer" };

const LOOKS = "**/v1/looks**";
const BOOKS = "**/v1/lookbooks**";

async function disconnect(page: Page) {
  await page.route(LOOKS, (route) => route.abort("internetdisconnected"));
  await page.route(BOOKS, (route) => route.abort("internetdisconnected"));
}

async function reconnect(page: Page) {
  await page.unroute(LOOKS);
  await page.unroute(BOOKS);
}

async function openShelf(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("heading", { name: "룩북", exact: true })).toBeVisible();
}

const failed = (page: Page) => page.getByText("룩북을 불러오지 못했어요", { exact: true });
const again = (page: Page) => page.getByRole("button", { name: "다시 불러오기", exact: true });
/** 「마이」 의 「내 룩북」 줄. 뒤에 남은 홈과 룩북 칸에도 같은 이름의 버튼이 있다 */
const myBooks = (page: Page) =>
  page.getByRole("button", { name: /^내 룩북( \d+권)?$/ }).and(page.locator(":not([inert] *)"));
const allLooks = (page: Page) => page.getByRole("button", { name: /^모든 룩 룩북 보기/ });

test("P1, P3: 서버에 닿지 않으면 「룩북」 은 불러오지 못했다고 알리고, 「마이」 는 권수를 비운다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 10);
  const [coat = ""] = await saveLooks(page, token, [COAT]);
  await lookbookWith(page, token, "겨울 여행", [coat]);
  await disconnect(page);
  await page.reload();

  await openShelf(page);
  await expect(failed(page)).toBeVisible();
  await expect(page.getByText("아직 저장한 룩이 없어요")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/P1-shelf-failed.png` });

  await page.getByRole("tab", { name: "마이" }).click();
  await expect(myBooks(page)).toBeVisible();
  await expect(myBooks(page)).not.toContainText("권");
  await page.screenshot({ path: `${EVIDENCE}/P3-my-no-count.png` });

  await openShelf(page);
  await expect(failed(page)).toBeVisible();
  await reconnect(page);
  await again(page).click();
  await expect(allLooks(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /^겨울 여행 룩북 보기/ })).toBeVisible();
  await expect(failed(page)).toHaveCount(0);

  await page.getByRole("tab", { name: "마이" }).click();
  await expect(myBooks(page)).toContainText("1권");
});

test("P4: 크게 보기와 「목록 보기」 는 닿지 않은 것과 없는 룩북을 다르게 알린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 10);
  const [coat = ""] = await saveLooks(page, token, [COAT]);
  const bookId = await lookbookWith(page, token, "겨울 여행", [coat]);
  const missing = page.getByText("이 룩북을 찾지 못했어요", { exact: true });

  for (const path of ["lookbook", "lookbook-grid"]) {
    await disconnect(page);
    await page.goto(`/${path}/${bookId}`);
    await expect(failed(page)).toBeVisible();
    await expect(missing).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/P4-${path}-failed.png` });
    await reconnect(page);
    await again(page).click();
    await expect(failed(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^겨울 여행/ })).toBeVisible();

    await page.goto(`/${path}/${crypto.randomUUID()}`);
    await expect(missing).toBeVisible();
    await expect(failed(page)).toHaveCount(0);
  }
});

test("P5: 「게시물 올리기」 는 룩 목록을 읽지 못하면 완성 룩이 없다고 하지 않는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  const token = await signInWithGold(page, 10);
  await saveLooks(page, token, [COAT]);
  await disconnect(page);
  await page.goto("/post/new");
  await expect(failed(page)).toBeVisible();
  await expect(page.getByText("룩북에 저장한 완성 룩이 없어요")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/P5-compose-failed.png` });
  await reconnect(page);
  await again(page).click();
  await expect(page.getByRole("checkbox", { name: "완성 룩 1 고르기" })).toBeVisible();
});

// 아래 둘은 docs/plans/plan_UX23.md 의 DoD Q1~Q4 다. 서버가 요청을 받고 답하지 않는 상태를 만든다.
test("Q1~Q3: 서버가 답하지 않으면 진행 표시 뒤에 불러오지 못했다고 알리고, 다시 불러올 수 있다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const token = await signInWithGold(page, 10);
  const [coat = ""] = await saveLooks(page, token, [COAT]);
  const bookId = await lookbookWith(page, token, "겨울 여행", [coat]);
  const loading = page.getByRole("progressbar", { name: "룩북을 불러오는 중" });
  const hang = async () => {
    await page.route(LOOKS, () => undefined);
    await page.route(BOOKS, () => undefined);
  };

  await hang();
  await page.reload();
  await openShelf(page);
  await expect(loading).toBeVisible();
  await page.screenshot({ path: `${WAIT_EVIDENCE}/Q1-loading.png` });
  await expect(failed(page)).toBeVisible({ timeout: 15_000 });
  await reconnect(page);
  await again(page).click();
  await expect(allLooks(page)).toBeVisible();

  for (const path of ["lookbook", "lookbook-grid"]) {
    await hang();
    await page.goto(`/${path}/${bookId}`);
    await expect(loading).toBeVisible();
    await expect(failed(page)).toBeVisible({ timeout: 15_000 });
    await reconnect(page);
    await again(page).click();
    await expect(page.getByRole("heading", { name: /^겨울 여행/ })).toBeVisible();
  }
});

test("Q4: 10초 넘게 걸리는 쓰기 요청은 끊지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  const token = await signInWithGold(page, 10);
  await saveLooks(page, token, [COAT]);
  await page.reload();
  await openShelf(page);
  await page.route(BOOKS, async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 12_000));
    await route.continue();
  });
  await page.getByRole("button", { name: "새 룩북", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "새 룩북 만들기" });
  await sheet.getByRole("textbox").fill("느린 룩북");
  await sheet.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("「느린 룩북」 룩북을 만들었어요", {
    timeout: 20_000,
  });
});

test.describe("빈 저장소", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("P2: 기기에 저장한 룩은 보이고, 나머지를 불러오지 못했다고 알린 뒤 다시 시도할 수 있다", async ({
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
    // 만드는 동안에는 「룩북에 저장」 이 눌리지 않는다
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

    const token = await signInWithGold(page, 10);
    await saveLooks(page, token, [MUSTANG]);
    await disconnect(page);
    await page.reload();
    await openShelf(page);
    const partial = page.getByText("일부 룩을 불러오지 못했어요", { exact: true });
    await expect(partial).toBeVisible();
    await expect(allLooks(page)).toContainText("룩 1개");
    await page.screenshot({ path: `${EVIDENCE}/P2-partial.png` });

    await reconnect(page);
    await page.getByRole("button", { name: "다시 시도", exact: true }).click();
    await expect(allLooks(page)).toContainText("룩 2개");
    await expect(partial).toHaveCount(0);
  });
});
