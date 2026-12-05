import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 2차 출시 홈의 머리글 장바구니, 무대 「마켓」, 「추천」 의 「트윈 마켓 새 상품」 줄, 빈 「팔로잉」 의 「유저 찾아보기」,
// 「트윈 바꾸기」 시트의 키 글자. 기대값은 plan_W4A DoD D2~D8 과 와이어프레임 v34 「S02 홈」, 「트윈 바꾸기」 시트에서 가져온다.
// 온보딩 준비 단계가 하린을 대표 트윈으로 두므로 하린의 기본 머리 「리본 묶음」 은 마켓 줄에서 빠진다.
// e2e DB 에는 release_scope_2, 피드, twin_market 스위치가 켜져 있고 이번 주 「가을 레이어드」 견본 챌린지가 있다.

const EVIDENCE = "docs/plans/evidence/W4A";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

interface Person {
  token: string;
  userId: string;
  name: string;
}

interface MarketRow {
  id: string;
  kind: "hair" | "makeup";
  code: string;
  priceGold: number;
  owned: boolean;
}

async function call<T>(
  request: APIRequestContext,
  token: string | null,
  method: "GET" | "POST" | "PUT",
  path: string,
  data?: object,
): Promise<T> {
  const response = await request.fetch(`${API_URL}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    data,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

const sample = { id: "s:w05", name: "아이보리 니트", category: "top", closet: null };

/** 게시물을 올릴 다른 계정. 가짜 공급사로 룩 하나를 만들어 둔다 */
async function author(request: APIRequestContext): Promise<Person & { lookId: string }> {
  const { token, userId } = await call<{ token: string; userId: string }>(request, null, "POST", "/v1/dev/login", {
    subject: `e2e-${crypto.randomUUID()}`,
  });
  const name = uniqueNickname("새상품");
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const { currentVersion } = await call<{ currentVersion: number }>(
    request,
    token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  await call(request, token, "POST", "/v1/consents", { kind: "generation_transfer", textVersion: currentVersion });
  await call(request, token, "POST", "/v1/dev/gold", { amount: 20 });
  const { jobId } = await call<{ jobId: string }>(request, token, "POST", "/v1/generation-jobs", {
    requestId: `e2e-${crypto.randomUUID()}`,
    manifest: { twin: { preset: "harin", version: 1 }, items: [{ ...sample, imageHash: "" }], promptVersion: 1 },
    consentVersion: currentVersion,
    payWith: "gold",
  });
  await expect
    .poll(async () => (await call<{ status: string }>(request, token, "GET", `/v1/generation-jobs/${jobId}`)).status, {
      timeout: 20_000,
    })
    .toBe("succeeded");
  const { lookId } = await call<{ lookId: string }>(request, token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: [sample],
  });
  return { token, userId, name, lookId };
}

/** 앱 화면으로 보는 새 계정. 닉네임과 「전체 공개」 를 넣는다 */
async function signIn(page: Page, gold = 4): Promise<Person> {
  const token = await signInWithGold(page, gold);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

/** 출시 범위와 twin_market 값을 함께 바꾼 스위치 응답을 준다 */
async function pinScopeAndMarket(page: Page, scope: "first" | "second", market: boolean) {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    const others = body.switches.filter((row) => row.key !== "release_scope_2" && row.key !== "twin_market");
    await route.fulfill({
      response,
      json: {
        switches: [
          ...others,
          { key: "release_scope_2", enabled: scope === "second" },
          { key: "twin_market", enabled: market },
        ],
      },
    });
  });
}

// 판 0031 견본 진열 순서를 본뜬 고정 목록. 다른 시험이 값과 판매를 바꿔도 줄의 꼴은 이 목록으로 본다.
const FIXED_ITEMS: MarketRow[] = [
  { id: "hair:side-braid", kind: "hair", code: "side-braid", priceGold: 20, owned: false },
  { id: "hair:ribbon-bun", kind: "hair", code: "ribbon-bun", priceGold: 20, owned: false },
  { id: "hair:wave-bang", kind: "hair", code: "wave-bang", priceGold: 20, owned: false },
  { id: "makeup:natural", kind: "makeup", code: "natural", priceGold: 10, owned: false },
  { id: "makeup:pink-blush", kind: "makeup", code: "pink-blush", priceGold: 10, owned: false },
  { id: "makeup:glossy-rose", kind: "makeup", code: "glossy-rose", priceGold: 10, owned: false },
];
// 헤어부터 번갈아 넷, 하린 기본 머리(리본 묶음) 뺌. 이름은 @nuno/twin 헤어, 메이크업 이름표의 글자다.
const FIXED_ROW = ["옆 땋은 머리", "청순 내추럴", "물결 웨이브", "핑크 블러셔"];

async function fixMarketItems(page: Page) {
  await page.route("**/v1/market/items", (route) => route.fulfill({ json: { signedIn: true, items: FIXED_ITEMS } }));
}

const feedTab = (page: Page, name: "추천" | "팔로잉") => page.getByRole("button", { name, exact: true });
const stage = (page: Page) => page.getByTestId("home-stage");
const stageButton = (page: Page, name: string) => stage(page).getByRole("button", { name, exact: true });
const cartButton = (page: Page) => page.getByRole("button", { name: /^장바구니(, \d+개)?$/ });
const bell = (page: Page) => page.getByRole("button", { name: "알림", exact: true });
const marketRow = (page: Page) => page.getByTestId("home-market-row");
const rowCells = (page: Page) => marketRow(page).getByRole("button", { name: / 마켓에서 보기$/ });
const twinRadios = (page: Page) => page.getByRole("radiogroup", { name: "트윈" }).getByRole("radio");

async function openHome(page: Page) {
  await page.goto("/home");
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(page.getByTestId("home-feed-recommended")).toBeVisible();
}

/** 무대 오른쪽 열 단추 이름을 위에서 아래 차례로 */
async function stageRightLabels(page: Page): Promise<string[]> {
  const rows: { name: string; y: number }[] = [];
  for (const name of ["트윈 꾸미기", "코디", "마켓"]) {
    const button = stageButton(page, name);
    if ((await button.count()) === 0) continue;
    const box = await button.boundingBox();
    if (box) rows.push({ name, y: box.y });
  }
  return rows.sort((a, b) => a.y - b.y).map((row) => row.name);
}

async function expectMarketChip(page: Page, chip: "헤어" | "메이크업") {
  await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: chip, exact: true })).toHaveAttribute("aria-selected", "true");
}

// 시험이 끝날 때 아직 처리 중인 스위치 응답 바꾸기가 닫힌 응답을 읽지 않게 지운다.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  // 「추천」 에 카드가 다섯 이상이 되도록 다른 계정이 게시물을 다섯 올린다.
  const request = await playwright.request.newContext();
  const b = await author(request);
  const tag = crypto.randomUUID().slice(0, 4);
  for (let i = 0; i < 5; i += 1) {
    await call(request, b.token, "POST", "/v1/posts", {
      lookId: b.lookId,
      body: `새 상품 줄 시험 ${tag} ${i + 1}`,
      tags: [],
      sponsored: false,
      visibility: "public",
      clientRequestId: crypto.randomUUID(),
      challengeId: null,
    });
  }
  await request.dispose();
});

test("D2: 2차 홈 무대 오른쪽 열은 「트윈 꾸미기」, 「코디」, 「마켓」 이고 「마켓」 은 「헤어」 칩의 트윈 마켓을 연다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  await signIn(page);
  await openHome(page);
  await expect(stageButton(page, "마켓")).toBeVisible();
  expect(await stageRightLabels(page)).toEqual(["트윈 꾸미기", "코디", "마켓"]);
  const [market, coordi, challenge] = await Promise.all([
    stageButton(page, "마켓").boundingBox(),
    stageButton(page, "코디").boundingBox(),
    stageButton(page, "챌린지").boundingBox(),
  ]);
  expect(market && coordi && challenge).toBeTruthy();
  if (market && coordi && challenge) {
    expect(Math.abs(market.x + market.width / 2 - (coordi.x + coordi.width / 2))).toBeLessThan(1);
    expect(Math.abs(market.y - challenge.y)).toBeLessThan(1);
  }
  await shot(page, "D2-1-stage");
  await stageButton(page, "마켓").click();
  await expect(page).toHaveURL("/twin-market");
  await expectMarketChip(page, "헤어");
  await shot(page, "D2-2-market");
});

test("D3: 머리글은 장바구니, 종 차례이고 배지는 담은 수를 따라간다", async ({ page }) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  await signIn(page);
  await openHome(page);
  await expect(cartButton(page)).toHaveAccessibleName("장바구니");
  await expect(page.getByTestId("cart-count")).toHaveCount(0);
  const [cart, bellBox] = await Promise.all([cartButton(page).boundingBox(), bell(page).boundingBox()]);
  expect(cart && bellBox).toBeTruthy();
  if (cart && bellBox) {
    expect(cart.x + cart.width).toBeLessThanOrEqual(bellBox.x + 1);
    expect(Math.abs(cart.y - bellBox.y)).toBeLessThan(2);
  }
  await shot(page, "D3-1-header-empty");

  await stageButton(page, "마켓").click();
  await expectMarketChip(page, "헤어");
  const adds = page.getByRole("button", { name: / 담기$/ });
  for (let i = 0; i < 2; i += 1) {
    await adds.first().click();
    await expect(toast(page)).toHaveText("장바구니에 담았어요");
  }
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(cartButton(page)).toHaveAccessibleName("장바구니, 2개");
  await expect(page.getByTestId("cart-count")).toHaveText("2");
  await shot(page, "D3-2-header-two");

  await cartButton(page).click();
  await expect(page).toHaveURL("/twin-market/cart");
  await expect(page.getByRole("heading", { name: "장바구니", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: /^(?!선택 ).+ 삭제$/ }).first().click();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(cartButton(page)).toHaveAccessibleName("장바구니, 1개");
  await expect(page.getByTestId("cart-count")).toHaveText("1");

  // 시트를 올려 머리글이 트윈 얼굴, 이름, 코디 이름으로 바뀌어도 오른쪽 둘과 겹치지 않는다(좁은 375 폭).
  await page.setViewportSize({ width: 375, height: 812 });
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 700);
  await expect(page.getByText(/코트|니트|코디/).first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(cartButton(page)).toBeVisible();
  await shot(page, "D3-3-header-raised-375");
  await page.setViewportSize({ width: 390, height: 844 });

  await bell(page).click();
  await expect(page).toHaveURL("/notifications");
});

test("D4: 「추천」 챌린지 카드 아래 「트윈 마켓 새 상품」 줄, 칸은 그 칩의 마켓, 「팔로잉」 에는 없다", async ({ page }) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  await fixMarketItems(page);
  await signIn(page);
  await openHome(page);
  const feed = page.getByTestId("home-feed-recommended");
  await expect(marketRow(page)).toHaveCount(1);
  await marketRow(page).scrollIntoViewIfNeeded();
  await expect(marketRow(page).getByRole("heading", { name: "트윈 마켓 새 상품" })).toBeVisible();
  await expect(marketRow(page).getByRole("button", { name: "마켓 가기" })).toHaveText("마켓 가기 ›");
  await expect(rowCells(page)).toHaveText(FIXED_ROW);

  const cards = feed.getByTestId("feed-card");
  expect(await cards.count()).toBeGreaterThanOrEqual(5);
  const [fourth, fifth, challenge, row] = await Promise.all([
    cards.nth(3).boundingBox(),
    cards.nth(4).boundingBox(),
    page.getByTestId("challenge-card").boundingBox(),
    marketRow(page).boundingBox(),
  ]);
  expect(fourth && fifth && challenge && row).toBeTruthy();
  if (fourth && fifth && challenge && row) {
    expect(challenge.y).toBeGreaterThan(fourth.y + fourth.height - 1);
    expect(row.y).toBeGreaterThan(challenge.y + challenge.height - 1);
    expect(row.y + row.height).toBeLessThan(fifth.y + 1);
  }
  await page.mouse.wheel(0, -200);
  await shot(page, "D4-1-market-row");

  await marketRow(page).getByRole("button", { name: "핑크 블러셔 마켓에서 보기" }).click();
  await expect(page).toHaveURL("/twin-market?kind=makeup");
  await expectMarketChip(page, "메이크업");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(marketRow(page)).toBeVisible();
  await marketRow(page).getByRole("button", { name: "마켓 가기" }).click();
  await expect(page).toHaveURL("/twin-market");
  await expectMarketChip(page, "헤어");
  await page.getByRole("button", { name: "뒤로" }).click();

  await feedTab(page, "팔로잉").click();
  await expect(page.getByTestId("home-feed-following")).toBeVisible();
  await expect(marketRow(page)).toHaveCount(0);
});

test("D5: 산 상품은 줄에서 빠지고, 목록 오류면 줄과 알림이 없으며, 게시물 0건이면 빈 상태 글 위에 있다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page, 40);
  // 판 0031 진열 첫 헤어 「옆 땋은 머리」 를 실제로 산다. 사기 전에는 줄 첫 칸이다.
  await openHome(page);
  await expect(marketRow(page)).toHaveCount(1);
  await expect(rowCells(page).first()).toHaveAccessibleName("옆 땋은 머리 마켓에서 보기");
  const { items } = await call<{ items: MarketRow[] }>(page.request, a.token, "GET", "/v1/market/items");
  const bought = items.find((item) => item.id === "hair:side-braid" && !item.owned);
  expect(bought).toBeTruthy();
  if (!bought) return;
  await call(page.request, a.token, "POST", "/v1/market/purchases", {
    requestId: crypto.randomUUID(),
    itemIds: [bought.id],
    expectedTotal: bought.priceGold,
  });
  await openHome(page);
  await expect(marketRow(page)).toHaveCount(1);
  await marketRow(page).scrollIntoViewIfNeeded();
  await expect(rowCells(page).first()).toBeVisible();
  expect(await rowCells(page).count()).toBeGreaterThan(0);
  await expect(marketRow(page).getByRole("button", { name: "옆 땋은 머리 마켓에서 보기" })).toHaveCount(0);
  await shot(page, "D5-1-bought-gone");

  // 상품 목록 500: 줄도 알림도 없고 피드 카드는 그대로다.
  await page.route("**/v1/market/items", (route) => route.fulfill({ status: 500, json: { error: "boom" } }));
  await openHome(page);
  await expect(page.getByTestId("home-feed-recommended").getByTestId("feed-card").first()).toBeVisible();
  await expect(page.getByTestId("challenge-card")).toHaveCount(1);
  await expect(marketRow(page)).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  await shot(page, "D5-2-list-failed");

  // 게시물 0건 「추천」: 챌린지 카드 아래 줄, 그 아래 빈 상태 글.
  await page.unroute("**/v1/market/items");
  await fixMarketItems(page);
  await page.route("**/v1/feed?*", (route) => route.fulfill({ json: { posts: [], nextCursor: null } }));
  await openHome(page);
  const empty = page.getByText("아직 올라온 게시물이 없어요");
  await expect(empty).toBeVisible();
  await expect(marketRow(page)).toBeVisible();
  const [row, emptyBox] = await Promise.all([marketRow(page).boundingBox(), empty.boundingBox()]);
  expect(row && emptyBox).toBeTruthy();
  if (row && emptyBox) expect(row.y + row.height).toBeLessThanOrEqual(emptyBox.y + 1);
  await marketRow(page).scrollIntoViewIfNeeded();
  await shot(page, "D5-3-empty-feed");
});

test("D6: 빈 「팔로잉」 에 「팔로우한 유저의 글이 아직 없어요」 와 「유저 찾아보기」, 누르면 탐색 「유저」 칸", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  await signIn(page);
  await openHome(page);
  await feedTab(page, "팔로잉").click();
  const following = page.getByTestId("home-feed-following");
  await expect(following.getByText("팔로우한 유저의 글이 아직 없어요")).toBeVisible();
  await expect(following.getByRole("button", { name: "유저 찾아보기" })).toBeVisible();
  await following.getByRole("button", { name: "유저 찾아보기" }).scrollIntoViewIfNeeded();
  await shot(page, "D6-1-following-empty");
  await following.getByRole("button", { name: "유저 찾아보기" }).click();
  await expect(page).toHaveURL(/\/explore/);
  await expect(
    page.getByRole("tablist", { name: "탐색 칸" }).getByRole("tab", { name: "유저", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await shot(page, "D6-2-explore-users");
});

test("D7: 2차 「트윈 바꾸기」 시트 이름 아래 키, 하린 키를 165 로 저장하면 하린만 「165cm」", async ({ page }) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "second");
  await signIn(page);
  await openHome(page);
  await stageButton(page, "트윈 바꾸기").click();
  await expect(page.getByRole("heading", { name: "트윈 바꾸기" })).toBeVisible();
  await expect(twinRadios(page)).toHaveCount(6);
  for (const radio of await twinRadios(page).all()) await expect(radio).toContainText("162cm");
  // 시트가 아래에서 다 올라온 뒤에 찍는다.
  await expect(twinRadios(page).last()).toBeInViewport({ ratio: 1 });
  await shot(page, "D7-1-sheet-162");
  await page.getByRole("button", { name: "닫기" }).last().click();

  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "트윈", exact: true }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await page.getByRole("button", { name: "체형", exact: true }).click();
  await expect(page).toHaveURL("/twin/body?twin=harin");
  await expect(page.getByTestId("twin-body-figure-ready")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("textbox", { name: "키", exact: true }).fill("165");
  await expect(page.getByText("키 165cm", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(toast(page)).toContainText("체형을 저장했어요");
  await expect(page).toHaveURL("/fitting/twin");

  await page.getByRole("tab", { name: "홈" }).click();
  await stageButton(page, "트윈 바꾸기").click();
  // 피팅룸 「트윈」 칸의 트윈 줄도 뒤에 남아 있어, 맨 나중에 열린 시트의 라디오만 본다.
  const sheet = page.getByRole("radiogroup", { name: "트윈" }).last();
  await expect(sheet.getByRole("radio", { name: "하린", exact: true })).toContainText("165cm");
  for (const name of ["유나", "세린", "모아", "루루", "노엘"]) {
    await expect(sheet.getByRole("radio", { name, exact: true })).toContainText("162cm");
  }
  await expect(sheet.getByRole("radio", { name: "노엘", exact: true })).toBeInViewport({ ratio: 1 });
  await shot(page, "D7-2-sheet-165");
});

test("D8: 1차 범위는 종 하나, 오른쪽 열 둘, 키 없음. 2차에 twin_market 꺼짐은 장바구니, 「마켓」, 줄이 없고 키는 있다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinScopeAndMarket(page, "first", true);
  await signIn(page);
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  await expect(bell(page)).toBeVisible();
  await expect(cartButton(page)).toHaveCount(0);
  expect(await stageRightLabels(page)).toEqual(["트윈 꾸미기", "코디"]);
  await stageButton(page, "트윈 바꾸기").click();
  await expect(twinRadios(page)).toHaveCount(6);
  await expect(page.getByRole("radiogroup", { name: "트윈" }).getByText(/cm$/)).toHaveCount(0);
  await expect(twinRadios(page).last()).toBeInViewport({ ratio: 1 });
  await shot(page, "D8-1-first-scope");
  await page.getByRole("button", { name: "닫기" }).last().click();

  await pinScopeAndMarket(page, "second", false);
  await openHome(page);
  await expect(bell(page)).toBeVisible();
  await expect(cartButton(page)).toHaveCount(0);
  expect(await stageRightLabels(page)).toEqual(["트윈 꾸미기", "코디"]);
  await expect(page.getByTestId("challenge-card")).toHaveCount(1);
  await expect(marketRow(page)).toHaveCount(0);
  await stageButton(page, "트윈 바꾸기").click();
  await expect(twinRadios(page).filter({ hasText: "하린" })).toContainText("162cm");
  await expect(twinRadios(page).last()).toBeInViewport({ ratio: 1 });
  await shot(page, "D8-2-market-off");
});
