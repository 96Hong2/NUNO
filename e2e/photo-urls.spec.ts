import { expect, test, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 같은 서버 사진을 다시 받지 않는지. 기대값은 docs/plans/plan_UX28.md 의 DoD P1~P3 문장이다.
// 서버는 초 단위로 서명하므로, 목록을 다시 읽기 전에 1초를 넘겨 새 주소가 오게 한다.
test.use({ viewport: { width: 390, height: 844 } });

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
let title = "";

async function send(page: Page, token: string, method: "PUT" | "POST", path: string, data: object) {
  const response = await page.request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
}

async function signIn(page: Page, prefix: string): Promise<string> {
  const token = await signInWithGold(page, 20);
  await send(page, token, "PUT", "/v1/me/nickname", { nickname: uniqueNickname(prefix) });
  await send(page, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  return token;
}

// 「추천」 은 내 게시물을 빼므로 올린 사람과 보는 사람이 다르다.
test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const token = await signIn(page, "올린이");
  const jobId = await makeResult(page, token, COAT);
  const lookId = await keepResult(page, token, jobId, COAT);
  title = `사진 주소 ${crypto.randomUUID().slice(0, 4)}`;
  await send(page, token, "POST", "/v1/posts", {
    lookId,
    body: title,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  await context.close();
});

test.beforeEach(async ({ page }) => {
  await signIn(page, "보는이");
});

const card = (page: Page) =>
  page.getByRole("button", { name: `${title} 게시물 보기` }).and(page.locator(":not([inert] *)"));

/** 하단 탭으로 옮겨 그 화면의 목록을 새로 읽을 때까지 기다린다 */
async function openTab(page: Page, name: "홈" | "탐색") {
  await page.waitForTimeout(1_100);
  const read = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === (name === "홈" ? "/v1/feed" : "/v1/explore/recommended"),
  );
  await page.getByRole("tab", { name, exact: true }).click();
  await (await read).finished();
  await page.waitForLoadState("networkidle");
  await expect(card(page).first()).toBeVisible();
}

/** 앱이 받으려 한 서버 사진. 주소에서 서명을 뺀 것이다 */
function photoRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/v1/files/")) seen.push(url.pathname);
  });
  return seen;
}

test("P1, P3: 탭을 다시 오가도 받은 사진을 다시 받지 않고, 5분이 지나면 새 주소로 받는다", async ({
  page,
}) => {
  const photos = photoRequests(page);
  await page.goto("/home");
  await expect(card(page).first()).toBeVisible();
  await openTab(page, "탐색");
  await openTab(page, "홈");
  const before = photos.length;
  expect(before).toBeGreaterThan(0);
  await openTab(page, "탐색");
  await openTab(page, "홈");
  expect(photos.slice(before)).toEqual([]);

  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 5 * 60_000;
  });
  await openTab(page, "탐색");
  await openTab(page, "홈");
  expect(photos.length).toBeGreaterThan(before);
});

/** 카드의 사진이 실제로 그려졌는지 */
const photoDrawn = (page: Page) =>
  card(page)
    .first()
    .locator("img")
    .evaluateAll((images) =>
      (images as unknown as { complete: boolean; naturalWidth: number }[]).some(
        (image) => image.complete && image.naturalWidth > 0,
      ),
    );

test("P2: 사진을 열지 못했으면 돌아올 때 다시 받는다", async ({ page }) => {
  const files = "**/v1/files/**";
  await page.route(files, (route) => route.fulfill({ status: 403, body: "" }));
  const photos = photoRequests(page);
  await page.goto("/explore");
  await expect(card(page).first()).toBeVisible();
  await expect.poll(() => photos.length).toBeGreaterThan(0);
  await page.waitForLoadState("networkidle");
  expect(await photoDrawn(page)).toBe(false);
  await page.unroute(files);

  await openTab(page, "홈");
  await openTab(page, "탐색");
  await expect.poll(() => photoDrawn(page)).toBe(true);
});
