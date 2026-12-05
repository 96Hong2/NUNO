import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { pinReleaseScope, pinSwitch } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 게시물 저장(북마크)과 마이 「게시물 저장」 에서 여는 「저장」 화면(「좋아요」, 「저장」, 「입혀 본 코디」).
// 기대값은 plan_W4E DoD D8~D17(리뷰 반영 포함)과 와이어프레임 v34 「S08 저장」, 카드 틀 북마크,
// 「S30 게시물 상세」 하트, 댓글, 북마크 줄에서 가져온다. 남의 계정과 게시물은 앱과 같은 API 로 만든다.
// e2e DB 는 feed_posts 가 켜져 있다.

const EVIDENCE = "docs/plans/evidence/W4E";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");

const SAVED = "게시물을 저장했어요. 마이의 「게시물 저장」에서 볼 수 있어요";
const UNSAVED = "게시물 저장을 취소했어요";

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

interface Person {
  token: string;
  userId: string;
  name: string;
}

const sample = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category, closet: null });
const SUEDE = [
  sample("w25", "베이지 스웨이드 무스탕 자켓", "outer"),
  sample("w26", "크림 라운드넥 니트", "top"),
  sample("w28", "크림 티어드 시폰 롱스커트", "bottom"),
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

async function person(request: APIRequestContext, prefix: string, visibility: "public" | "only_me"): Promise<Person> {
  const { token, userId } = await call<{ token: string; userId: string }>(request, null, "POST", "/v1/dev/login", {
    subject: `e2e-${crypto.randomUUID()}`,
  });
  const name = uniqueNickname(prefix);
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility });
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

/** 가짜 공급사로 결과를 만들고 「모든 룩」 에 저장한 뒤 게시물로 올린다 */
async function postOf(request: APIRequestContext, who: Person, title: string): Promise<string> {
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
    wornItems: SUEDE,
  });
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body: `${title}. 크림 니트에 시폰 스커트`,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return postId;
}

interface Post {
  postId: string;
  title: string;
}

interface World {
  b: Person;
  c: Person;
  g: Person;
  e: Person;
  bPosts: Post[];
  cPost: Post;
  gPost: Post;
  ePost: Post;
}
let world: World;
const tag = crypto.randomUUID().slice(0, 4);

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "리아", "public");
  const c = await person(request, "채원", "public");
  const g = await person(request, "가은", "public");
  const e = await person(request, "열여덟", "only_me");
  const make = async (who: Person, title: string): Promise<Post> => ({ postId: await postOf(request, who, title), title });
  const bPosts: Post[] = [];
  for (let i = 1; i <= 3; i += 1) bPosts.push(await make(b, `저장 시험 코디 ${tag} ${i}`));
  const cPost = await make(c, `신고할 코디 ${tag}`);
  const gPost = await make(g, `공개 바꿀 코디 ${tag}`);
  const ePost = await make(e, `열여덟 코디 ${tag}`);
  await request.dispose();
  world = { b, c, g, e, bPosts, cPost, gPost, ePost };
});

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

/** A 로 로그인하고 닉네임과 「전체 공개」 를 붙인 뒤 B 를 팔로우한다. 시험마다 새 A 다 */
async function signInAsA(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 4);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  await call(page.request, token, "PUT", `/v1/users/${world.b.userId}/follow`);
  return { token, userId: me.user.id, name };
}

const bookmarkOf = (scope: Page | ReturnType<Page["getByTestId"]>, title: string) =>
  scope.getByRole("button", { name: `${title} 게시물 저장`, exact: true });
/** 지나간 탭 화면은 inert 로 뒤에 남는다. 지금 화면의 것만 고른다 */
const liveScreen = (page: Page) => page.locator(":not([inert] *)");
const savedTabs = (page: Page) => page.getByRole("tablist", { name: "저장 칸" });
const savedCells = (page: Page) => page.getByTestId("saved-post-cell");

/** 홈 「추천」 에서 그 제목의 카드가 보일 때까지 기다린다 */
async function recommendedCard(page: Page, title: string) {
  await page.goto("/home");
  await page.getByRole("button", { name: "추천", exact: true }).click();
  const card = page.getByTestId("home-feed-recommended").getByTestId("feed-card").filter({ hasText: title });
  await expect(card.getByRole("button", { name: `${title} 게시물 보기` })).toBeVisible();
  return card;
}

/** 홈 「팔로잉」 에서 그 제목의 카드가 보일 때까지 기다린다 */
async function followingCard(page: Page, title: string) {
  await page.goto("/home");
  await page.getByRole("button", { name: "팔로잉", exact: true }).click();
  const card = page.getByTestId("home-feed-following").getByTestId("feed-card").filter({ hasText: title });
  await expect(card.getByRole("button", { name: `${title} 게시물 보기` })).toBeVisible();
  return card;
}

async function openPost(page: Page, postId: string) {
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
}

/** 마이 「설정」 의 「공개 범위」 시트에서 계정 공개 범위를 바꾼다 */
async function setAccountVisibility(page: Page, from: "전체 공개" | "나만 보기", to: "전체 공개" | "나만 보기") {
  await page.goto("/home");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: `공개 범위 ${from}` }).click();
  await page.getByRole("dialog", { name: "공개 범위" }).getByRole("radio", { name: to }).click();
  await expect(page.getByRole("button", { name: `공개 범위 ${to}` })).toBeVisible();
}

/** 마이 「게시물 저장」 줄을 눌러 「저장」 화면을 연다 */
async function openSavedFromMy(page: Page) {
  await page.goto("/home");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: /^게시물 저장/ }).click();
  await expect(page.getByRole("heading", { name: "저장", level: 1 })).toBeVisible();
}

async function openSaved(page: Page, tab: "좋아요" | "저장" | "입혀 본 코디") {
  await page.goto("/saved-posts");
  await expect(page.getByRole("heading", { name: "저장", level: 1 })).toBeVisible();
  await savedTabs(page).getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
}

/** 보이는 순서대로 접근 이름들 */
const labelsOf = async (locator: Locator) =>
  Promise.all((await locator.all()).map(async (item) => (await item.getAttribute("aria-label")) ?? ""));
const cellTitles = async (page: Page) =>
  (await labelsOf(savedCells(page))).map((label) => label.replace(/ 게시물 보기$/, ""));

const MENU_NAMES = ["내 트윈", "내 룩북", "게시물 저장", "내 공유 링크"];
/** 마이 메뉴 행 이름(값을 뺀 것)을 위에서부터 */
const menuLabels = async (page: Page) => {
  // 홈의 「내 룩북」 같은 글자 단추와 가르려고 값(「6명」, 「2권」, 「3개」)이 붙은 행만 센다.
  const rows = page.getByRole("button", { name: /^(내 트윈 \d+명|내 룩북 \d+권|게시물 저장 [\d,]+개|내 공유 링크 \d+개)$/ });
  return (await labelsOf(rows)).map((label) => MENU_NAMES.find((name) => label.startsWith(name)) ?? label);
};

test("D8: 1차 출시 범위와 feed_posts 꺼짐에서는 마이에 「게시물 저장」 줄이 없고 「저장」 화면이 닫혀 있다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "first");
  await signInAsA(page);
  await page.goto("/home");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: /^내 공유 링크/ })).toBeVisible();
  await expect.poll(() => menuLabels(page)).toEqual(["내 트윈", "내 룩북", "내 공유 링크"]);
  await expect(page.getByRole("button", { name: /^게시물 저장/ })).toHaveCount(0);
  await shot(page, "D8-1-first-scope-my");
  await page.goto("/saved-posts");
  await expect(page.getByText("지금은 게시물 저장을 볼 수 없어요")).toBeVisible();
  await expect(savedTabs(page)).toHaveCount(0);
  await shot(page, "D8-2-first-scope-closed");

  await pinSwitch(page, "feed_posts", false);
  await page.goto("/home");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: /^내 공유 링크/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^게시물 저장/ })).toHaveCount(0);
  await page.goto("/saved-posts");
  await expect(page.getByText("지금은 게시물 저장을 볼 수 없어요")).toBeVisible();
  await shot(page, "D8-3-feed-off-closed");
});

test("D9: 홈 피드 카드 북마크로 저장하고 새로고침 뒤에도 남으며 다시 누르면 취소한다. 탐색 카드에도 같은 북마크가 있다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  const { title } = world.bPosts[0] as Post;
  let card = await recommendedCard(page, title);
  // 하트 오른쪽에 북마크가 있다.
  const heart = await card.getByRole("button", { name: new RegExp(`^${title} 좋아요 \\d+$`) }).boundingBox();
  const mark = await bookmarkOf(card, title).boundingBox();
  expect(heart && mark && mark.x > heart.x + heart.width - 1).toBe(true);
  await expect(bookmarkOf(card, title)).toHaveAttribute("aria-pressed", "false");
  await shot(page, "D9-1-card-bookmark");
  await bookmarkOf(card, title).click();
  await expect(bookmarkOf(card, title)).toHaveAttribute("aria-pressed", "true");
  await expect(toast(page)).toHaveText(SAVED);
  await shot(page, "D9-2-card-saved");
  await page.reload();
  card = await recommendedCard(page, title);
  await expect(bookmarkOf(card, title)).toHaveAttribute("aria-pressed", "true");
  await bookmarkOf(card, title).click();
  await expect(bookmarkOf(card, title)).toHaveAttribute("aria-pressed", "false");
  await expect(toast(page)).toHaveText(UNSAVED);
  await shot(page, "D9-3-card-unsaved");

  // 탐색 「추천」 게시물 카드
  await page.goto("/home");
  await page.getByRole("tab", { name: "탐색" }).click();
  await expect(page.getByRole("heading", { name: "이번 주 주목받는 유저" })).toBeVisible();
  const board = page.getByTestId("explore-recommended");
  await expect(board.getByTestId("feed-card").first().getByRole("button", { name: /게시물 저장$/ })).toBeVisible();
  await shot(page, "D9-4-explore-rec");
  // 탐색 「코디」: 격자 보기에는 북마크가 없고 크게 보기 카드에는 있다.
  await page.getByRole("tablist", { name: "탐색 칸" }).getByRole("tab", { name: "코디", exact: true }).click();
  const coordi = page.getByTestId("explore-coordi");
  await expect(coordi.getByRole("button", { name: /게시물 보기$/ }).first()).toBeVisible();
  await expect(coordi.getByRole("button", { name: /게시물 저장$/ })).toHaveCount(0);
  await page.getByRole("button", { name: "크게 보기" }).click();
  await expect(coordi.getByTestId("feed-card").first().getByRole("button", { name: /게시물 저장$/ })).toBeVisible();
  await shot(page, "D9-5-explore-big");
  // 탐색 검색 「코디」 결과
  await page.goto("/explore-search");
  const input = page.getByRole("textbox", { name: "검색어" });
  await input.fill(title);
  await input.press("Enter");
  const found = page.getByTestId("feed-card").filter({ hasText: title });
  await expect(bookmarkOf(found, title)).toHaveAttribute("aria-pressed", "false");
  await shot(page, "D9-6-search-card");
});

test("D10: 게시물 상세 북마크와 저장 수, 저장과 취소 알림, 홈 카드도 채워진다", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const post = world.bPosts[1] as Post;
  await openPost(page, post.postId);
  const mark = page.getByTestId("post-save");
  const count = async () => Number(((await mark.getAttribute("aria-label")) ?? "").split(" ").at(-1));
  await expect(mark).toHaveAttribute("aria-pressed", "false");
  const start = await count();
  // 댓글 수 오른쪽에 있다.
  const comments = await page.getByRole("button", { name: /^댓글 \d+개 보기$/ }).boundingBox();
  const box = await mark.boundingBox();
  expect(comments && box && box.x > comments.x + comments.width - 1).toBe(true);
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await expect.poll(count).toBe(start + 1);
  await expect(toast(page)).toHaveText(SAVED);
  await shot(page, "D10-1-detail-saved");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "false");
  await expect.poll(count).toBe(start);
  await expect(toast(page)).toHaveText(UNSAVED);
  await shot(page, "D10-2-detail-unsaved");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  // 서버가 받은 뒤(알림)에 홈을 새로 연다. 페이지를 새로 열면 도는 요청이 끊긴다.
  await expect(toast(page)).toHaveText(SAVED);
  const card = await followingCard(page, post.title);
  await expect(bookmarkOf(card, post.title)).toHaveAttribute("aria-pressed", "true");
  await shot(page, "D10-3-home-card-filled");
});

test("D11: 저장 주소가 실패하면 북마크가 되돌아가고 실패 알림만 뜬다", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const { title } = world.bPosts[2] as Post;
  const card = await followingCard(page, title);
  await page.route("**/v1/posts/*/save", (route) => route.fulfill({ status: 500, json: {} }));
  await bookmarkOf(card, title).click();
  await expect(toast(page)).toHaveText("게시물을 저장하지 못했어요. 다시 시도해 주세요");
  await expect(bookmarkOf(card, title)).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(SAVED)).toHaveCount(0);
  await shot(page, "D11-1-save-failed");
  await page.unroute("**/v1/posts/*/save");
});

test("D12, D13: 마이 「게시물 저장 N개」 로 연 「저장」 화면의 「좋아요」, 「저장」 탭 순서와 상세에서 끈 뒤 빠지기", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const a = await signInAsA(page);
  const [p1, p2, p3] = world.bPosts as [Post, Post, Post];
  // 좋아요는 p2, p1 순서, 저장은 p1, p3, p2 순서로 누른다.
  for (const post of [p2, p1]) await call(page.request, a.token, "PUT", `/v1/posts/${post.postId}/like`);
  for (const post of [p1, p3, p2]) {
    await call(page.request, a.token, "PUT", `/v1/posts/${post.postId}/save`);
    await page.waitForTimeout(20);
  }

  await page.goto("/home");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "게시물 저장 3개" })).toBeVisible();
  await expect.poll(() => menuLabels(page)).toEqual(["내 트윈", "내 룩북", "게시물 저장", "내 공유 링크"]);
  // 미루기로 한 수와 게시물 격자는 없다.
  await expect(page.getByText("팔로워", { exact: true }).and(liveScreen(page))).toHaveCount(0);
  await expect(page.getByText("팔로잉", { exact: true }).and(liveScreen(page))).toHaveCount(0);
  await shot(page, "D12-1-my-row");
  await openSavedFromMy(page);
  await expect(savedTabs(page).getByRole("tab")).toHaveText(["좋아요 2", "저장 3", /^입혀 본 코디 \d+$/]);
  await expect(savedTabs(page).getByRole("tab", { name: "좋아요 2" })).toHaveAttribute("aria-selected", "true");
  await expect(savedCells(page)).toHaveCount(2);
  expect(await cellTitles(page)).toEqual([p1.title, p2.title]);
  await shot(page, "D12-2-saved-liked");

  await savedTabs(page).getByRole("tab", { name: "저장 3" }).click();
  await expect(savedCells(page)).toHaveCount(3);
  expect(await cellTitles(page)).toEqual([p2.title, p3.title, p1.title]);
  await shot(page, "D13-1-saved-saved");
  await savedCells(page).first().click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await expect(page.getByRole("heading", { name: p2.title, level: 2 })).toBeVisible();
  await page.getByTestId("post-save").click();
  await expect(page.getByTestId("post-save")).toHaveAttribute("aria-pressed", "false");
  await expect(toast(page)).toHaveText(UNSAVED);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "저장", level: 1 })).toBeVisible();
  await savedTabs(page).getByRole("tab", { name: /^저장/ }).click();
  await expect(savedTabs(page).getByRole("tab", { name: "저장 2" })).toBeVisible();
  await expect(savedCells(page)).toHaveCount(2);
  expect(await cellTitles(page)).toEqual([p3.title, p1.title]);
  await shot(page, "D13-2-saved-after-unsave");
});

test("D14: 저장, 좋아요, 최근 코디가 없는 계정의 세 탭 빈 글", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  await openSaved(page, "좋아요");
  await expect(savedTabs(page).getByRole("tab", { name: "좋아요 0" })).toBeVisible();
  await expect(page.getByText("아직 없어요")).toBeVisible();
  await shot(page, "D14-1-liked-empty");
  await savedTabs(page).getByRole("tab", { name: "저장 0" }).click();
  await expect(page.getByText("아직 없어요")).toBeVisible();
  await shot(page, "D14-2-saved-empty");
  await savedTabs(page).getByRole("tab", { name: "입혀 본 코디 0" }).click();
  await expect(page.getByText("「입혀 보기」로 입힌 코디가 여기에 모여요")).toBeVisible();
  await shot(page, "D14-3-tried-empty");
});

test("D15: 「코디」 에서 두 번 바꿔 입은 코디가 「입혀 본 코디」 탭에 같은 순서로 보이고, 둘째 칸을 누르면 다시 입고 되돌린다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  await page.getByRole("button", { name: "추천 코디", exact: true }).click();
  const reco = page.getByRole("list", { name: "추천 코디" }).getByRole("button");
  await reco.nth(1).click();
  await expect(toast(page)).toContainText("코디로 바꿨어요");
  await reco.nth(2).click();
  await expect(toast(page).last()).toContainText("코디로 바꿨어요");
  await page.getByRole("button", { name: "최근 입혀 본 코디", exact: true }).click();
  const strip = page.getByRole("list", { name: "최근 입혀 본 코디" }).getByRole("button");
  await expect(strip.nth(1)).toBeVisible();
  const stripNames = (await labelsOf(strip)).map((label) => label.replace(/ 코디$/, ""));
  expect(stripNames.length).toBeGreaterThanOrEqual(2);

  await openSaved(page, "입혀 본 코디");
  const cells = page.getByTestId("tried-outfit-cell");
  await expect(cells).toHaveCount(stripNames.length);
  await expect(savedTabs(page).getByRole("tab", { name: `입혀 본 코디 ${stripNames.length}` })).toBeVisible();
  const names = (await labelsOf(cells)).map((label) => label.replace(/ 코디 입히기$/, ""));
  expect(names).toEqual(stripNames);
  await expect(cells.first()).toContainText(stripNames[0] ?? "");
  await shot(page, "D15-1-tried-tab");
  await cells.nth(1).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  const notice = toast(page).filter({ hasText: "입혀 본 코디를 다시 담았어요" });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("button", { name: "되돌리기" })).toBeVisible();
  await shot(page, "D15-2-reworn-notice");
  // 무대 코디가 둘째 칸 코디가 되었으니 최근 줄 맨 앞이 그 코디다.
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  await page.getByRole("button", { name: "최근 입혀 본 코디", exact: true }).click();
  await expect(strip.first()).toHaveAccessibleName(`${stripNames[1]} 코디`);
  await expect(strip.first()).toHaveAttribute("aria-pressed", "true");
  await notice.getByRole("button", { name: "되돌리기" }).click();
  await expect(strip.filter({ hasText: stripNames[0] ?? "" }).first()).toHaveAttribute("aria-pressed", "true");
  await shot(page, "D15-3-undone");
});

test("D16: 저장한 게시물은 작성자 「나만 보기」, 프로필 차단, 바로 숨기는 신고 뒤 「저장」 탭에서 빠지고 차단을 풀어도 돌아오지 않는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const a = await signInAsA(page);
  const { g, gPost, cPost } = world;
  await openPost(page, gPost.postId);
  await page.getByTestId("post-save").click();
  await expect(toast(page)).toHaveText(SAVED);
  await openPost(page, cPost.postId);
  await page.getByTestId("post-save").click();
  await expect(toast(page)).toHaveText(SAVED);
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(2);
  expect(await cellTitles(page)).toEqual([cPost.title, gPost.title]);

  // G 가 이 휴대폰에서 설정 「공개 범위」 를 「나만 보기」 로 바꾸면 빠지고, 「전체 공개」 로 돌리면 돌아온다.
  await setSession(page, g.token);
  await setAccountVisibility(page, "전체 공개", "나만 보기");
  await setSession(page, a.token);
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(1);
  expect(await cellTitles(page)).toEqual([cPost.title]);
  await shot(page, "D16-1-author-private");
  await setSession(page, g.token);
  await setAccountVisibility(page, "나만 보기", "전체 공개");
  await setSession(page, a.token);
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(2);

  // A 가 G 프로필 「⋯」 에서 차단하면 빠지고 풀어도 돌아오지 않는다.
  await page.goto(`/user/${g.userId}`);
  await expect(page.getByTestId("user-profile")).toBeVisible();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toContainText("차단했어요");
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(1);
  await call(page.request, a.token, "POST", `/v1/blocks/${g.userId}/remove`);
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(1);
  expect(await cellTitles(page)).toEqual([cPost.title]);
  await shot(page, "D16-2-blocked-gone");

  // C 게시물을 바로 숨기는 사유로 신고하면 빠진다.
  await openPost(page, cPost.postId);
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 게시물 신고하기" }).click();
  const report = page.getByRole("dialog", { name: "신고하기" });
  await report.getByRole("radio", { name: "아동 안전이 걱정돼요" }).click();
  await report.getByRole("button", { name: "신고 보내기" }).click();
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await openSaved(page, "저장");
  await expect(page.getByText("아직 없어요")).toBeVisible();
  await expect(savedTabs(page).getByRole("tab", { name: "저장 0" })).toBeVisible();
  await shot(page, "D16-3-reported-gone");
});

test("D17: 19세 미만(나만 보기) 계정 E 의 게시물은 남에게 닫혀 북마크가 없고, E 는 자기 게시물과 남의 게시물을 저장한다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  const { e, ePost, bPosts } = world;
  const bPost = bPosts[0] as Post;
  await page.goto(`/post/${ePost.postId}`);
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await expect(page.getByTestId("post-save")).toHaveCount(0);
  await shot(page, "D17-1-minor-closed");

  await setSession(page, e.token);
  await openPost(page, ePost.postId);
  await page.getByTestId("post-save").click();
  await expect(toast(page)).toHaveText(SAVED);
  await openPost(page, bPost.postId);
  await page.getByTestId("post-save").click();
  await expect(toast(page)).toHaveText(SAVED);
  await openSaved(page, "저장");
  await expect(savedCells(page)).toHaveCount(2);
  expect(await cellTitles(page)).toEqual([bPost.title, ePost.title]);
  await shot(page, "D17-2-minor-saved");
});
