import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope, pinSwitch } from "./release-scope";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 하단 탭 「찜」(옷, 꾸미기), 입은 옷 시트 「찜 N」, 기본 제공 옷 상세와 트윈 마켓 하트, 게시물과 댓글 좋아요.
// 기대값은 plan_T21 DoD D7~D17(리뷰 반영 문장 포함)과 와이어프레임 v34 「S48 찜 목록」, 하단 메뉴, 트윈 마켓 하트,
// 상품 상세 하트, 옷 정보 시트 「찜 N」, 게시물 하트에서 가져온다. e2e DB 는 wishlist, feed_posts, twin_market 이 켜져 있다.

const EVIDENCE = "docs/plans/evidence/T21";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");

test.use({ viewport: { width: 390, height: 844 } });

interface Person {
  token: string;
  userId: string;
  name: string;
}

const sample = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category, closet: null });
const DIRECT = { id: `g:${crypto.randomUUID()}`, name: "직접 넣은 가죽 가방", category: "bag", closet: "mine" };
const KNIT = "크림 라운드넥 니트";
const WORN = [
  sample("w25", "베이지 스웨이드 무스탕 자켓", "outer"),
  sample("w26", KNIT, "top"),
  sample("w28", "크림 티어드 시폰 롱스커트", "bottom"),
  DIRECT,
];

async function call<T>(
  request: APIRequestContext,
  token: string | null,
  method: "GET" | "POST" | "PUT" | "DELETE",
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

async function person(request: APIRequestContext, prefix: string): Promise<Person> {
  const { token, userId } = await call<{ token: string; userId: string }>(request, null, "POST", "/v1/dev/login", {
    subject: `e2e-${crypto.randomUUID()}`,
  });
  const name = uniqueNickname(prefix);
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
  return { token, userId, name };
}

/** 가짜 공급사로 결과를 만들고 그 입은 옷으로 저장한 뒤 게시물로 올린다 */
async function postWith(request: APIRequestContext, who: Person, worn: object[], body: string): Promise<string> {
  const { currentVersion } = await call<{ currentVersion: number }>(
    request,
    who.token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  const { jobId } = await call<{ jobId: string }>(request, who.token, "POST", "/v1/generation-jobs", {
    requestId: `e2e-${crypto.randomUUID()}`,
    manifest: {
      twin: { preset: "harin", version: 1 },
      items: [{ ...sample("w05", "아이보리 니트", "top"), imageHash: "" }],
      promptVersion: 1,
    },
    consentVersion: currentVersion,
    payWith: "gold",
  });
  await expect
    .poll(
      async () =>
        (await call<{ status: string }>(request, who.token, "GET", `/v1/generation-jobs/${jobId}`)).status,
      { timeout: 20_000 },
    )
    .toBe("succeeded");
  const { lookId } = await call<{ lookId: string }>(request, who.token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: worn,
  });
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return postId;
}

interface World {
  b: Person;
  c: Person;
  postId: string;
  title: string;
  commentId: string;
}
let world: World;
const tag = crypto.randomUUID().slice(0, 4);

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(180_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "리아");
  const c = await person(request, "채원");
  const title = `찜 시험 코디 ${tag}`;
  const postId = await postWith(request, b, WORN, `${title}. 크림 니트에 시폰 스커트`);
  const { commentId } = await call<{ commentId: string }>(request, b.token, "POST", `/v1/posts/${postId}/comments`, {
    body: "정보는 입은 옷에 적어 뒀어요",
  });
  await request.dispose();
  world = { b, c, postId, title, commentId };
});

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

/** A 로 로그인하고 닉네임과 「전체 공개」 를 붙인다. B 를 팔로우한다. 시험마다 새 A 다 */
async function signInAsA(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 4);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  await call(page.request, token, "PUT", `/v1/users/${world.b.userId}/follow`);
  return { token, userId: me.user.id, name };
}

const bottomTabs = (page: Page) => page.getByRole("tablist").last().getByRole("tab");
const wishTab = (page: Page) => page.getByRole("tab", { name: "찜", exact: true });
const wishCells = (page: Page) => page.getByRole("tablist", { name: "찜 칸" });
const sheetOf = (page: Page) => page.getByRole("dialog", { name: /^이 사진의 옷/ });

async function openPost(page: Page) {
  await page.goto(`/post/${world.postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
}

async function openWornSheet(page: Page) {
  await openPost(page);
  await page.getByRole("button", { name: /^옷 정보 \d+ 보기$/ }).click();
  await expect(sheetOf(page)).toBeVisible();
}

/** 옷장 「담은 옷」 칸 단추가 「담은 옷 N」 인지 본다 */
async function expectWanted(page: Page, count: number) {
  await page.goto("/fitting/closet");
  await expect(page.getByRole("button", { name: `담은 옷 ${count}`, exact: true })).toBeVisible();
}

test("D7: 1차 출시 범위, wishlist 꺼짐, 로그인 전에는 「찜」 탭, 「찜 N」, 하트가 없다", async ({ page }) => {
  test.setTimeout(150_000);
  // 로그인 전
  await page.goto("/home");
  await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
  await expect(wishTab(page)).toHaveCount(0);
  await page.goto("/wish");
  await expect(page).toHaveURL(/\/home/);
  await shot(page, "D7-0-signed-out");

  // 1차 출시 범위
  await pinReleaseScope(page, "first");
  await signInAsA(page);
  await page.goto("/home");
  await expect(page.getByRole("tab", { name: "마이" })).toBeVisible();
  await expect(wishTab(page)).toHaveCount(0);
  await page.goto("/garment/sample/w05");
  await expect(page.getByTestId("sample-garment")).toBeVisible();
  await expect(page.getByRole("button", { name: "옷장에 담기" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^찜/ })).toHaveCount(0);
  await page.goto("/wish");
  await expect(page).toHaveURL(/\/home/);
  await shot(page, "D7-1-first-scope");

  // 2차 범위, wishlist 꺼짐: 게시물 시트 단추가 둘이다.
  await pinSwitch(page, "wishlist", false);
  await page.goto("/home");
  await expect(page.getByRole("tab", { name: "마이" })).toBeVisible();
  await expect(wishTab(page)).toHaveCount(0);
  await openWornSheet(page);
  await expect(sheetOf(page).getByRole("button", { name: /^옷장에 담기/ })).toBeVisible();
  await expect(sheetOf(page).getByRole("button", { name: /^찜 \d+$/ })).toHaveCount(0);
  await shot(page, "D7-2-wishlist-off-sheet");
  await page.goto("/garment/sample/w05");
  await expect(page.getByRole("button", { name: "옷장에 담기" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^찜/ })).toHaveCount(0);
  await page.goto("/twin-market");
  await expect(page.getByRole("button", { name: /입어 보기$/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "찜 목록" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /찜하기$/ })).toHaveCount(0);

  // twin_market 꺼짐: 찜 탭은 있지만 「꾸미기」 칸이 없다.
  await pinSwitch(page, "twin_market", false);
  await page.goto("/home");
  await wishTab(page).click();
  await expect(wishCells(page).getByRole("tab")).toHaveText(["옷 0"]);
  await shot(page, "D7-3-market-off-wish");
});

test("D8: 2차 범위로 로그인하면 하단 탭이 홈, 탐색, 피팅룸, 찜, 마이 다섯이고 「찜」 빈 상태 두 칸과 「마켓 보러 가기」 가 있다", async ({ page }) => {
  await signInAsA(page);
  await page.goto("/home");
  await expect(wishTab(page)).toBeVisible();
  await expect(bottomTabs(page)).toHaveText(["홈", "탐색", "피팅룸", "찜", "마이"]);
  await expect(wishTab(page).getByTestId("찜 아이콘").first()).toBeVisible();
  await wishTab(page).click();
  await expect(page.getByRole("heading", { name: "찜", level: 1 })).toBeVisible();
  await expect(wishCells(page).getByRole("tab")).toHaveText(["옷 0", "꾸미기 0"]);
  await expect(wishCells(page).getByRole("tab", { name: "옷 0" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("찜한 옷이 아직 없어요")).toBeVisible();
  await expect(page.getByText("게시물 옷 정보의 「찜」을 누르면 여기에 모여요")).toBeVisible();
  await shot(page, "D8-1-wish-empty");
  await wishCells(page).getByRole("tab", { name: "꾸미기 0" }).click();
  await expect(page.getByText("찜한 꾸미기가 아직 없어요")).toBeVisible();
  await expect(page.getByText("마켓 칸의 하트를 누르면 여기에 모여요")).toBeVisible();
  await shot(page, "D8-2-wish-styles-empty");
  await page.getByRole("button", { name: "마켓 보러 가기" }).click();
  await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
});

test("D9, D10: 게시물 시트 「찜 N」 으로 찜하고, 찜 탭 「옷」 에서 보고 해제한다. 옷장 「담은 옷」 은 그대로다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  // 니트를 옷장 「담은 옷」 에 미리 담아 둔다.
  await page.goto("/garment/sample/w26");
  await page.getByRole("button", { name: "옷장에 담기", exact: true }).click();
  await expect(toast(page)).toContainText("담은 옷에 추가했어요");
  await expectWanted(page, 1);

  await openWornSheet(page);
  const sheet = sheetOf(page);
  // 직접 등록 옷은 고를 수 없어 N 에 들지 않는다.
  await expect(sheet.getByRole("button", { name: "찜 3" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^옷장에 담기/ })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^트윈에 입혀 보기/ })).toBeVisible();
  await shot(page, "D9-1-sheet-three-buttons");
  await sheet.getByRole("button", { name: "찜 3" }).click();
  await expect(toast(page)).toContainText("3벌을 찜했어요");
  await expect(sheet.getByText("찜함, 옷장에 있음")).toHaveCount(1);
  await expect(sheet.getByText("찜함", { exact: true })).toHaveCount(2);
  await shot(page, "D9-2-sheet-wished");
  await sheet.getByRole("button", { name: "찜 3" }).click();
  await expect(toast(page).last()).toContainText("고른 옷은 이미 찜했어요");
  await sheet.getByRole("button", { name: "전체 선택 해제" }).click();
  await sheet.getByRole("button", { name: "찜 0" }).click();
  await expect(toast(page).last()).toContainText("찜할 옷을 골라 주세요");

  // D10
  await page.goto("/home");
  await wishTab(page).click();
  await expect(wishCells(page).getByRole("tab", { name: "옷 3" })).toBeVisible();
  await expect(page.getByText("기본 제공 옷")).toBeVisible();
  await expect(page.getByTestId("wish-item-card")).toHaveCount(3);
  await shot(page, "D10-1-wish-items");
  await page.getByRole("button", { name: `${KNIT} 상세 보기` }).click();
  await expect(page.getByRole("heading", { name: KNIT, level: 1 })).toBeVisible();
  await page.goBack();
  await page.getByRole("button", { name: `${KNIT} 찜 해제` }).click();
  await expect(toast(page)).toContainText("찜을 해제했어요");
  await expect(wishCells(page).getByRole("tab", { name: "옷 2" })).toBeVisible();
  await expect(page.getByTestId("wish-item-card")).toHaveCount(2);
  await shot(page, "D10-2-wish-unwished");
  // 찜하고 해제해도 옷장 「담은 옷」 은 미리 담은 니트 한 벌 그대로다.
  await expectWanted(page, 1);
});

test("D11: 기본 제공 옷 상세 하트와 찜한 사람 수, 다른 계정 찜, 실패 되돌리기", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const key = "w31";
  const read = async () => Number(await page.getByTestId("wish-count").innerText());
  await page.goto(`/garment/sample/${key}`);
  const heart = page.getByRole("button", { name: /^찜(하기| 해제)$/ });
  await expect(heart).toHaveAccessibleName("찜하기");
  const start = await read();
  await heart.click();
  await expect(toast(page)).toContainText("찜했어요");
  await expect(heart).toHaveAccessibleName("찜 해제");
  await expect.poll(read).toBe(start + 1);
  await shot(page, "D11-1-detail-wished");
  await page.reload();
  await expect(page.getByRole("button", { name: "찜 해제" })).toBeVisible();
  await expect.poll(read).toBe(start + 1);
  await page.goto("/wish");
  await expect(page.getByTestId("wish-item-card")).toHaveCount(1);
  await page.goto(`/garment/sample/${key}`);
  await page.getByRole("button", { name: "찜 해제" }).click();
  await expect(toast(page)).toContainText("찜을 해제했어요");
  await expect.poll(read).toBe(start);

  // 다시 찜하고 C 가 같은 옷을 찜한 뒤 A 로 상세를 다시 열면 둘이 늘어 있다.
  await page.getByRole("button", { name: "찜하기" }).click();
  await expect.poll(read).toBe(start + 1);
  await call(page.request, world.c.token, "PUT", `/v1/me/wishlist/sample/${key}`);
  await page.goto("/home");
  await page.goto(`/garment/sample/${key}`);
  await expect.poll(read).toBe(start + 2);
  await shot(page, "D11-2-detail-two");

  // 해제한 뒤 찜 주소가 500 이면 하트가 돌아오고 알린다.
  await page.getByRole("button", { name: "찜 해제" }).click();
  await expect(toast(page).last()).toContainText("찜을 해제했어요");
  await expect.poll(read).toBe(start + 1);
  await page.route(`**/v1/me/wishlist/sample/${key}`, (route) => route.fulfill({ status: 500, json: {} }));
  await page.getByRole("button", { name: "찜하기" }).click();
  await expect(toast(page).last()).toContainText("찜하지 못했어요. 다시 시도해 주세요");
  await expect(page.getByRole("button", { name: "찜하기" })).toBeVisible();
  await expect.poll(read).toBe(start + 1);
  await shot(page, "D11-3-detail-failed");
  await call(page.request, world.c.token, "DELETE", `/v1/me/wishlist/sample/${key}`);
});

test("찜 목록을 읽는 동안에는 「옷 0」 을 보이지 않고, 읽은 뒤 칸이 나온다", async ({ page }) => {
  await signInAsA(page);
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/v1/me/wishlist", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/wish");
  await expect(page.getByRole("progressbar", { name: "찜 목록을 불러오는 중" })).toBeVisible();
  await expect(wishCells(page).getByRole("tab")).toHaveCount(0);
  release();
  await expect(wishCells(page).getByRole("tab", { name: /^옷 \d+$/ })).toBeVisible();
});

test("D12: 트윈 마켓 카드 하트, 「찜 목록」, 찜 탭 「꾸미기」 의 「담기」 와 해제, 카드로 칩 켜진 마켓 열기", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const name = "물결 웨이브";
  await page.goto("/twin-market");
  await expect(page.getByRole("button", { name: `${name} 입어 보기` })).toBeVisible();
  await page.getByRole("button", { name: `${name} 찜하기` }).click();
  await expect(toast(page)).toContainText("찜했어요. 찜 탭의 「꾸미기」에서 볼 수 있어요");
  await expect(page.getByRole("button", { name: `${name} 찜 해제` })).toBeVisible();
  await expect(page.getByRole("button", { name: "찜 목록" })).toBeVisible();
  await shot(page, "D12-1-market-hearts");
  await page.getByRole("button", { name: "찜 목록" }).click();
  await expect(page.getByRole("heading", { name: "찜", level: 1 })).toBeVisible();
  await expect(wishCells(page).getByRole("tab", { name: "꾸미기 1" })).toHaveAttribute("aria-selected", "true");
  const card = page.getByTestId("wish-style-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByText("헤어")).toBeVisible();
  await expect(card.getByText(name)).toBeVisible();
  await expect(card.getByText("20골드")).toBeVisible();
  await shot(page, "D12-2-wish-styles");
  await card.getByRole("button", { name: `${name} 담기` }).click();
  await expect(toast(page)).toContainText("장바구니에 담았어요");
  await expect(card.getByRole("button", { name: `${name} 담았어요` })).toBeVisible();
  await page.goto("/twin-market");
  await expect(page.getByRole("button", { name: "장바구니, 1개" })).toBeVisible();
  // 하단 탭이 마운트된 채로 찜 탭 「옷」 칸을 고른 뒤, 피팅룸 「트윈」 의 「둘러보기」 로 마켓을 다시 열어
  // 「찜 목록」 을 누르면 「꾸미기」 칸이 열린다.
  await page.getByRole("button", { name: "찜 목록" }).click();
  await wishCells(page).getByRole("tab", { name: /^옷 / }).click();
  await expect(wishCells(page).getByRole("tab", { name: /^옷 / })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "피팅룸", exact: true }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "트윈", exact: true }).click();
  await page.getByRole("button", { name: "둘러보기" }).click();
  await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "찜 목록" }).click();
  await expect(wishCells(page).getByRole("tab", { name: "꾸미기 1" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: `${name} 찜 해제` }).click();
  await expect(toast(page).last()).toContainText("찜을 해제했어요");
  await expect(page.getByText("찜한 꾸미기가 아직 없어요")).toBeVisible();

  await page.goto("/twin-market");
  await page.getByRole("tab", { name: "메이크업" }).click();
  const makeupHeart = page.getByRole("button", { name: /찜하기$/ }).first();
  const makeupName = ((await makeupHeart.getAttribute("aria-label")) ?? "").replace(/ 찜하기$/, "");
  expect(makeupName.length).toBeGreaterThan(0);
  await makeupHeart.click();
  // 찜 넣기 응답이 오기 전에 화면을 옮기면 요청이 끊긴다. 하트는 누른 즉시 바뀌므로 응답 뒤에 뜨는 알림을 기다린다.
  await expect(page.getByRole("button", { name: `${makeupName} 찜 해제` })).toBeVisible();
  await expect(toast(page)).toContainText("찜했어요");
  await page.goto("/wish?tab=market");
  await page.getByRole("button", { name: `${makeupName} 트윈 마켓에서 보기` }).click();
  await expect(page.getByRole("heading", { name: "트윈 마켓", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "메이크업" })).toHaveAttribute("aria-selected", "true");
});

/** 홈 「팔로잉」 에서 B 게시물 카드 */
async function followingCard(page: Page) {
  await page.goto("/home");
  await page.getByRole("button", { name: "팔로잉", exact: true }).click();
  const feed = page.getByTestId("home-feed-following").getByTestId("feed-card").filter({ hasText: world.title });
  await expect(feed.getByRole("button", { name: `${world.title} 게시물 보기` })).toBeVisible();
  return feed;
}

test("D13: 홈 피드 카드 하트와 사진 두 번 누르기", async ({ page }) => {
  test.setTimeout(120_000);
  const a = await signInAsA(page);
  let feed = await followingCard(page);
  const like = () => feed.getByRole("button", { name: new RegExp(`^${world.title} 좋아요 \\d+$`) });
  const count = async () => Number(((await like().getAttribute("aria-label")) ?? "").split(" ").at(-1));
  const start = await count();
  await expect(like()).toHaveAttribute("aria-pressed", "false");
  await like().click();
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await shot(page, "D13-1-card-liked");
  // 카드에서 켠 뒤 상세에서 끄고 홈으로 돌아오면, 카드도 꺼진 하트와 처음 수다. 다시 누르면 켜진다.
  await feed.getByRole("button", { name: `${world.title} 게시물 보기` }).click();
  await expect(page.getByTestId("post-like")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("post-like").click();
  await expect(page.getByTestId("post-like")).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(page.getByTestId("post-detail")).toHaveCount(0);
  await expect(like()).toHaveAttribute("aria-pressed", "false");
  await expect.poll(count).toBe(start);
  await like().click();
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await page.reload();
  feed = await followingCard(page);
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await like().click();
  await expect(like()).toHaveAttribute("aria-pressed", "false");
  await expect.poll(count).toBe(start);

  // 두 번 누르면 상세로 가지 않고 켜기만 한다.
  const photo = feed.getByRole("button", { name: `${world.title} 게시물 보기` });
  await photo.dblclick();
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600);
  await expect(page.getByTestId("post-detail")).toHaveCount(0);
  await photo.dblclick();
  await page.waitForTimeout(600);
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await shot(page, "D13-2-card-double-tap");
  await photo.click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await call(page.request, a.token, "DELETE", `/v1/posts/${world.postId}/like`);
});

test("D13: 탐색 검색 「코디」 카드에도 피드 카드와 같은 하트가 있고, 상세에서 끈 값이 돌아오면 카드에 맞춰진다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const a = await signInAsA(page);
  await page.goto("/explore-search");
  const input = page.getByRole("textbox", { name: "검색어" });
  await input.fill(world.title);
  await input.press("Enter");
  const card = page.getByTestId("feed-card").filter({ hasText: world.title });
  const like = () => card.getByRole("button", { name: new RegExp(`^${world.title} 좋아요 \\d+$`) });
  const count = async () => Number(((await like().getAttribute("aria-label")) ?? "").split(" ").at(-1));
  await expect(like()).toHaveAttribute("aria-pressed", "false");
  const start = await count();
  await like().click();
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await shot(page, "D13-3-explore-card-liked");
  await card.getByRole("button", { name: `${world.title} 게시물 보기` }).click();
  await expect(page.getByTestId("post-like")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("post-like").click();
  await expect(page.getByTestId("post-like")).toHaveAttribute("aria-pressed", "false");
  await page.goBack();
  await expect(page.getByTestId("post-detail")).toHaveCount(0);
  await expect(like()).toHaveAttribute("aria-pressed", "false");
  await expect.poll(count).toBe(start);
  // 두 번 누르면 상세로 가지 않고 켜기만 한다.
  await card.getByRole("button", { name: `${world.title} 게시물 보기` }).dblclick();
  await expect(like()).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600);
  await expect(page.getByTestId("post-detail")).toHaveCount(0);
  await expect.poll(count).toBe(start + 1);
  await call(page.request, a.token, "DELETE", `/v1/posts/${world.postId}/like`);
});

test("D14: 게시물 상세의 두 하트, 두 번 누르기와 가운데 하트, 한 번 누르기 시트, 실패 되돌리기", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  await openPost(page);
  const photoLike = page.getByTestId("post-photo-like");
  const rowLike = page.getByTestId("post-like");
  const count = async (target: typeof photoLike) =>
    Number(((await target.getAttribute("aria-label")) ?? "").split(" ").at(-1));
  const start = await count(rowLike);
  expect(await count(photoLike)).toBe(start);
  await photoLike.click();
  await expect(photoLike).toHaveAttribute("aria-pressed", "true");
  await expect(rowLike).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => count(rowLike)).toBe(start + 1);
  await expect.poll(() => count(photoLike)).toBe(start + 1);
  await shot(page, "D14-1-detail-liked");
  await rowLike.click();
  await expect(photoLike).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => count(photoLike)).toBe(start);

  const photo = page.getByRole("button", { name: "이 사진의 옷 보기" });
  await photo.dblclick();
  await expect(page.getByTestId("like-burst")).toBeVisible();
  await shot(page, "D14-2-detail-burst");
  await expect(rowLike).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(700);
  await expect(sheetOf(page)).toHaveCount(0);
  await expect(page.getByTestId("like-burst")).toHaveCount(0);
  await photo.click();
  await expect(sheetOf(page)).toBeVisible();
  await sheetOf(page).getByRole("button", { name: "닫기" }).click();

  await page.route(`**/v1/posts/${world.postId}/like`, (route) => route.fulfill({ status: 500, json: {} }));
  await rowLike.click();
  await expect(toast(page).last()).toContainText("좋아요를 누르지 못했어요. 다시 시도해 주세요");
  await expect(rowLike).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => count(rowLike)).toBe(start + 1);
  await shot(page, "D14-3-detail-failed");
  await page.unroute(`**/v1/posts/${world.postId}/like`);
  await rowLike.click();
  await expect(rowLike).toHaveAttribute("aria-pressed", "false");
});

test("D15: 댓글 줄 하트, 다른 계정으로 같은 수, 신고와 답글은 그대로", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  await openPost(page);
  await page.getByRole("button", { name: /^댓글 \d+개 보기$/ }).click();
  const row = page.getByTestId("comment-row").first();
  const like = row.getByRole("button", { name: new RegExp(`^${world.b.name}의 댓글 좋아요 \\d+$`) });
  await expect(like).toHaveAccessibleName(`${world.b.name}의 댓글 좋아요 0`);
  await expect(row.getByRole("button", { name: `${world.b.name}에게 답글` })).toBeVisible();
  await expect(row.getByRole("button", { name: `${world.b.name}의 댓글 신고` })).toBeVisible();
  await like.click();
  await expect(like).toHaveAccessibleName(`${world.b.name}의 댓글 좋아요 1`);
  await shot(page, "D15-1-comment-liked");

  await setSession(page, world.b.token);
  await openPost(page);
  await page.getByRole("button", { name: /^댓글 \d+개 보기$/ }).click();
  const mine = page.getByTestId("comment-row").first();
  await expect(mine.getByRole("button", { name: `${world.b.name}의 댓글 좋아요 1` })).toBeVisible();
  await expect(mine.getByRole("button", { name: "내 댓글 삭제" })).toBeVisible();
  await shot(page, "D15-2-comment-as-author");
});

test("D16: A 가 B 게시물에 좋아요를 누른 뒤 B 가 A 를 차단하면 B 의 상세 수가 하나 준다", async ({ page }) => {
  test.setTimeout(120_000);
  const a = await signInAsA(page);
  await setSession(page, world.b.token);
  await openPost(page);
  const rowLike = page.getByTestId("post-like");
  const count = async () => Number(((await rowLike.getAttribute("aria-label")) ?? "").split(" ").at(-1));
  const before = await count();
  await call(page.request, a.token, "PUT", `/v1/posts/${world.postId}/like`);
  await page.reload();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await expect.poll(count).toBe(before + 1);
  await shot(page, "D16-1-before-block");

  await page.goto(`/user/${a.userId}`);
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page).last()).toContainText("차단했어요");
  await openPost(page);
  await expect.poll(count).toBe(before);
  await shot(page, "D16-2-after-block");
});

test("D17: 내 룩북 크게 보기의 입은 옷 시트에도 「찜 N」 이 있고 N 은 기본 제공 옷 수다", async ({ page }) => {
  test.setTimeout(150_000);
  const token = await signInWithGold(page, 4);
  const wear = { key: "w30", name: "오트밀 울 후드 더플코트", category: "outer" };
  await keepResult(page, token, await makeResult(page, token, wear), wear);
  await page.goto("/lookbook/all");
  await page.getByRole("button", { name: /^입은 옷 \d+벌/ }).first().click();
  const sheet = page.getByRole("dialog", { name: /^입은 옷/ });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "찜 0" })).toBeVisible();
  await sheet.getByRole("button", { name: "전체 선택" }).click();
  await expect(sheet.getByRole("button", { name: "찜 1" })).toBeVisible();
  await shot(page, "D17-1-lookbook-sheet");
  await sheet.getByRole("button", { name: "찜 1" }).click();
  await expect(toast(page).last()).toContainText("1벌을 찜했어요");
  await expect(sheet.getByText("찜함", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "전체 선택 해제" }).click();
  await sheet.getByRole("button", { name: "찜 0" }).click();
  await expect(toast(page).last()).toContainText("찜할 옷을 골라 주세요");
});
