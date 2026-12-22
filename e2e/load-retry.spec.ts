import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { API_URL, keepResult, lookbookWith, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 피드와 탐색, 게시물, 프로필, 골드, 댓글을 읽지 못했을 때와 늦게 읽힐 때.
// 기대값은 docs/plans/plan_UX26.md 의 DoD U1~U5 문장이다. 내용은 진짜 서버에서 만들고 그 읽기 요청만 끊거나 붙잡는다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX26";
const SWITCHES = "**/v1/feature-switches";
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

async function call<T>(
  request: APIRequestContext,
  token: string,
  method: "GET" | "POST" | "PUT",
  path: string,
  data?: object,
): Promise<T> {
  const response = await request.fetch(`${API_URL}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `${method} ${path} ${response.status()}`).toBe(true);
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

interface Author {
  token: string;
  userId: string;
  name: string;
  postId: string;
  title: string;
}
let author: Author;

/** 닉네임과 「전체 공개」 를 붙인 새 계정으로 로그인한다 */
async function signIn(
  page: Page,
  prefix: string,
): Promise<{ token: string; userId: string; name: string }> {
  const token = await signInWithGold(page, 20);
  const name = uniqueNickname(prefix);
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext();
  const page = await context.newPage();
  const who = await signIn(page, "올린이");
  const jobId = await makeResult(page, who.token, COAT);
  const lookId = await keepResult(page, who.token, jobId, COAT);
  const title = `끊긴 망 코디 ${crypto.randomUUID().slice(0, 4)}`;
  const { postId } = await call<{ postId: string }>(page.request, who.token, "POST", "/v1/posts", {
    lookId,
    body: `${title}. 회색 코트`,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  const { resultId } = await call<{ resultId: string }>(
    page.request,
    who.token,
    "GET",
    `/v1/generation-jobs/${jobId}`,
  );
  // 대표 룩은 공개한 룩북의 룩만 고를 수 있다.
  const bookId = await lookbookWith(page, who.token, "겨울 출근", [lookId]);
  await call(page.request, who.token, "PUT", `/v1/lookbooks/${bookId}/visibility`, {
    visibility: "public",
  });
  await call(page.request, who.token, "PUT", "/v1/featured-looks", { resultIds: [resultId] });
  await call(page.request, who.token, "POST", `/v1/posts/${postId}/comments`, {
    body: "첫 댓글이에요",
  });
  author = { ...who, postId, title };
  await context.close();
});

const again = (page: Page) =>
  page
    .getByRole("button", { name: "다시 불러오기", exact: true })
    .and(page.locator(":not([inert] *)"));
const loadingMark = (page: Page) =>
  page
    .getByRole("progressbar", { name: "목록을 불러오는 중" })
    .and(page.locator(":not([inert] *)"));
const shown = (page: Page, text: string) =>
  page.getByText(text).and(page.locator(":not([inert] *)")).first();
const exploreTab = (page: Page, name: string) =>
  page.getByRole("tablist", { name: "탐색 칸" }).getByRole("tab", { name, exact: true });
const authorPost = (page: Page) =>
  page
    .getByRole("button", { name: `${author.title} 게시물 보기` })
    .and(page.locator(":not([inert] *)"));

const cut = (page: Page, url: string) =>
  page.route(url, (route) => route.abort("internetdisconnected"));

/** url 을 끊고 화면을 열면 message 와 「다시 불러오기」 가 보이고, 되살린 뒤 누르면 그 자리에서 content 가 보인다 */
async function failsThenReloads(
  page: Page,
  url: string,
  open: () => Promise<unknown>,
  message: string,
  content: () => ReturnType<Page["getByText"]>,
) {
  await cut(page, url);
  await open();
  await expect(shown(page, message)).toBeVisible();
  await expect(again(page)).toBeVisible();
  await expect(content()).toHaveCount(0);
  const before = page.url();
  await page.unroute(url);
  await again(page).click();
  await expect(content()).toBeVisible();
  await expect(again(page)).toHaveCount(0);
  expect(page.url()).toBe(before);
}

test("U1: 홈 피드와 탐색 세 칸은 읽지 못하면 다시 불러올 수 있다", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "보는이");
  const FAILED = "목록을 불러오지 못했어요";
  await failsThenReloads(
    page,
    "**/v1/feed?**",
    () => page.goto("/home"),
    FAILED,
    () => authorPost(page).first(),
  );

  await failsThenReloads(
    page,
    "**/v1/explore/recommended**",
    () => page.getByRole("tab", { name: "탐색", exact: true }).click(),
    FAILED,
    () => authorPost(page),
  );
  await failsThenReloads(
    page,
    "**/v1/explore/posts?**",
    () => exploreTab(page, "코디").click(),
    FAILED,
    () => authorPost(page),
  );
  await cut(page, "**/v1/explore/users?**");
  await exploreTab(page, "유저").click();
  await expect(again(page)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/U1-explore-users.png` });
  await page.unroute("**/v1/explore/users?**");
  await again(page).click();
  await page.getByRole("textbox", { name: "유저 찾기" }).fill(author.name);
  await expect(
    page.getByRole("button", { name: `${author.name} 프로필 보기` }).last(),
  ).toBeVisible();
});

test("U1: 게시물, 댓글, 프로필, 대표 룩, 팔로워 목록, 골드도 읽지 못하면 다시 불러올 수 있다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const me = await signIn(page, "보는이");
  await call(page.request, me.token, "PUT", `/v1/users/${author.userId}/follow`);

  await failsThenReloads(
    page,
    `**/v1/posts/${author.postId}`,
    () => page.goto(`/post/${author.postId}`),
    "게시물을 불러오지 못했어요",
    () => page.getByTestId("post-detail"),
  );
  await failsThenReloads(
    page,
    `**/v1/posts/${author.postId}/comments**`,
    () => page.getByRole("button", { name: "댓글 1", exact: true }).click(),
    "댓글을 불러오지 못했어요",
    () => page.getByText("첫 댓글이에요"),
  );
  const profile = `**/v1/users/${author.userId}/profile`;
  await failsThenReloads(
    page,
    profile,
    () => page.goto(`/user/${author.userId}`),
    "프로필을 불러오지 못했어요",
    () => page.getByTestId("user-profile"),
  );
  await failsThenReloads(
    page,
    profile,
    () => page.goto(`/user/${author.userId}/featured?i=0`),
    "대표 룩을 불러오지 못했어요",
    () => page.getByTestId("featured-viewer"),
  );
  await failsThenReloads(
    page,
    `**/v1/users/${author.userId}/followers**`,
    () => page.goto(`/user/${author.userId}/follows?kind=followers`),
    "목록을 불러오지 못했어요",
    () => page.getByRole("list", { name: "팔로워" }).getByText(me.name),
  );
  await failsThenReloads(
    page,
    "**/v1/gold",
    () => page.goto("/gold"),
    "골드를 불러오지 못했어요",
    () => page.getByText("20골드", { exact: true }).first(),
  );
});

test("U2: 다른 화면을 보고 돌아올 때 읽기가 실패해도 보던 내용이 남는다", async ({ page }) => {
  test.setTimeout(120_000);
  const me = await signIn(page, "보는이");
  await call(page.request, me.token, "PUT", `/v1/users/${author.userId}/follow`);
  await page.goto("/explore");

  for (const [name, url] of [
    ["추천", "**/v1/explore/recommended**"],
    ["코디", "**/v1/explore/posts?**"],
  ] as const) {
    await exploreTab(page, name).click();
    await expect(authorPost(page)).toBeVisible();
    await authorPost(page).click();
    await expect(page.getByTestId("post-detail")).toBeVisible();
    const refused = page.waitForEvent("requestfailed", (request) =>
      request.url().includes("/v1/explore/"),
    );
    await cut(page, url);
    await page.getByRole("button", { name: "뒤로" }).click();
    await refused;
    await expect(authorPost(page)).toBeVisible();
    await expect(again(page)).toHaveCount(0);
    await page.unroute(url);
  }

  await page.goto(`/user/${author.userId}`);
  await expect(page.getByTestId("user-profile")).toBeVisible();
  // 앞 시험의 계정도 이 사람을 팔로우해, 수는 시험을 도는 순서에 따라 다르다.
  await page.getByRole("button", { name: /^팔로워 \d+/ }).click();
  const row = page.getByRole("list", { name: "팔로워" }).getByText(me.name);
  await expect(row).toBeVisible();
  const refused = page.waitForEvent("requestfailed", (request) =>
    request.url().endsWith("/profile"),
  );
  await cut(page, `**/v1/users/${author.userId}/profile`);
  await page.getByRole("button", { name: "뒤로" }).click();
  await refused;
  await expect(page.getByTestId("user-profile")).toBeVisible();
  await expect(again(page)).toHaveCount(0);
});

test("U3, U4: 늦게 읽히면 진행 표시가 보이고, 피드가 열린 것을 읽은 뒤에는 스위치 응답을 기다리지 않는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, "보는이");
  /** url 의 응답을 붙잡아 둔다. 돌려준 함수를 부르면 붙잡은 것과 그 뒤의 요청이 모두 지나간다 */
  const hold = async (url: string) => {
    let open = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route(url, async (route) => {
      await gate;
      await route.continue();
    });
    return open;
  };

  const openFeed = await hold("**/v1/feed?**");
  await page.goto("/home");
  await expect(loadingMark(page)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/U3-home-loading.png` });
  openFeed();
  await expect(authorPost(page).first()).toBeVisible();
  await expect(loadingMark(page)).toHaveCount(0);

  // 여기부터 스위치 요청은 답하지 않는다.
  await page.route(SWITCHES, () => undefined);
  const openExplore = await hold("**/v1/explore/**");
  await page.getByRole("tab", { name: "탐색", exact: true }).click();
  for (const name of ["추천", "코디", "유저"]) {
    await exploreTab(page, name).click();
    await expect(loadingMark(page)).toBeVisible();
  }
  openExplore();
  await exploreTab(page, "코디").click();
  await expect(authorPost(page)).toBeVisible({ timeout: 3_000 });
});

test("U5: 피드 스위치가 꺼지면 다음에 여는 화면에서 탐색이 닫힌다", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "보는이");
  await page.goto("/explore");
  await expect(authorPost(page)).toBeVisible();
  await page.route(SWITCHES, async (route) => {
    const response = await fetch(route.request().url());
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      json: {
        switches: body.switches.map((row) =>
          row.key === "feed_posts" ? { ...row, enabled: false } : row,
        ),
      },
    });
  });
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await expect(page.getByRole("tab", { name: "탐색", exact: true })).toHaveCount(0);
  await page.goto("/explore");
  await expect(page.getByText("지금은 탐색을 볼 수 없어요")).toBeVisible();
});
