import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 하단 탭 「탐색」(추천, 코디, 유저), 트윈 룩 한 장 보기, 탐색 검색, 다른 화면에서 탐색으로 잇는 길, 19세 미만 보호와 차단.
// 기대값은 plan_T20 DoD D7~D15(리뷰 반영의 고친 문장 포함)와 와이어프레임 v34 「S34 탐색」, 「탐색 추천」, 「S36 검색」 에서 가져온다.
// e2e DB 는 다른 시험의 게시물과 사용자를 함께 담고 있다. 그래서 이 파일의 사람과 게시물은 실행마다 다른 글자(tag)로 찾는다.

const EVIDENCE = "docs/plans/evidence/T20";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

interface Person {
  token: string;
  userId: string;
  name: string;
}

const sample = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category, closet: null });
const COAT = [sample("w21", "그레이 더블 울 하프코트", "outer"), sample("w24", "블랙 단추 스트랩 롱부츠", "shoes")];
const KNIT = [sample("w26", "크림 라운드넥 니트", "top")];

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

async function person(
  request: APIRequestContext,
  name: string,
  visibility: "public" | "only_me",
  styleTags: string[] = [],
): Promise<Person> {
  const { token, userId } = await call<{ token: string; userId: string }>(request, null, "POST", "/v1/dev/login", {
    subject: `e2e-${crypto.randomUUID()}`,
  });
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility });
  if (styleTags.length > 0) {
    await call(request, token, "PUT", "/v1/me/public-profile", { bio: "", links: [], styleTags });
  }
  const { currentVersion } = await call<{ currentVersion: number }>(request, token, "GET", "/v1/consents/generation-transfer");
  await call(request, token, "POST", "/v1/consents", { kind: "generation_transfer", textVersion: currentVersion });
  await call(request, token, "POST", "/v1/dev/gold", { amount: 20 });
  return { token, userId, name };
}

/** 가짜 공급사로 결과를 만들고 그 입은 옷으로 「모든 룩」 에 저장한다 */
async function look(request: APIRequestContext, who: Person, worn: object[]): Promise<{ lookId: string; resultId: string }> {
  const { currentVersion } = await call<{ currentVersion: number }>(request, who.token, "GET", "/v1/consents/generation-transfer");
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
    .poll(async () => (await call<{ status: string }>(request, who.token, "GET", `/v1/generation-jobs/${jobId}`)).status, {
      timeout: 20_000,
    })
    .toBe("succeeded");
  const { resultId } = await call<{ resultId: string }>(request, who.token, "GET", `/v1/generation-jobs/${jobId}`);
  const { lookId } = await call<{ lookId: string }>(request, who.token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: worn,
  });
  return { lookId, resultId };
}

async function post(request: APIRequestContext, who: Person, lookId: string, body: string, tags: string[] = []) {
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body,
    tags,
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return { postId, title: body.split(/[.\n]/)[0]?.trim() ?? body };
}

interface World {
  tag: string;
  b: Person;
  c: Person;
  e: Person;
  bLook: { lookId: string; resultId: string };
  bPost: { postId: string; title: string };
  cPost: { postId: string; title: string };
  ePost: { postId: string; title: string };
}
let world: World;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300_000);
  const request = await playwright.request.newContext();
  const tag = crypto.randomUUID().slice(0, 4);
  const b = await person(request, uniqueNickname(`탐색리아${tag}`), "public", ["오피스룩", "미니멀룩"]);
  const c = await person(request, uniqueNickname(`탐색채원${tag}`), "public", ["빈티지"]);
  const e = await person(request, uniqueNickname(`탐색열여덟${tag}`), "only_me", ["오피스룩"]);
  const bLook = await look(request, b, COAT);
  const cLook = await look(request, c, KNIT);
  const eLook = await look(request, e, KNIT);
  // B 의 공개 룩북 룩(트윈 룩). 견본 옷만 입어 「트윈에 입혀 보기」 가 코디 전체를 바꾼다.
  const { id: bookId } = await call<{ id: string }>(request, b.token, "POST", "/v1/lookbooks", { title: `겨울 ${tag}` });
  await call(request, b.token, "POST", `/v1/looks/${bLook.lookId}/copy`, { lookbookId: bookId });
  await call(request, b.token, "PUT", `/v1/lookbooks/${bookId}/visibility`, { visibility: "public" });
  const bPost = await post(request, b, bLook.lookId, `코트 출근룩 ${tag}. 니트${tag} 와 코트`, ["오피스룩", "미니멀룩"]);
  const cPost = await post(request, c, cLook.lookId, `니트${tag} 데일리`, ["오피스룩"]);
  const ePost = await post(request, e, eLook.lookId, `열여덟 니트${tag}`, ["오피스룩"]);
  // 「코디」 칸 다음 쪽(21건 이상)을 만들려고 C 가 태그 없는 게시물 19건을 더 올린다(하루 상한 20건 안).
  for (let i = 0; i < 19; i += 1) await post(request, c, cLook.lookId, `채원 데일리 ${tag} ${i + 1}`);
  // C 와 E 가 B 를 팔로우한다. 나만 보기 E 는 남에게 보이는 팔로워 수에 들지 않는다.
  await call(request, c.token, "PUT", `/v1/users/${b.userId}/follow`);
  await call(request, e.token, "PUT", `/v1/users/${b.userId}/follow`);
  await request.dispose();
  world = { tag, b, c, e, bLook, bPost, cPost, ePost };
});

/** A 로 로그인하고 닉네임을 붙인다. 시험마다 새 A 다 */
async function signInAsA(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 4);
  const name = uniqueNickname("탐색보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

const bottomTab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const exploreTabs = (page: Page) => page.getByRole("tablist", { name: "탐색 칸" });
const exploreScreen = (page: Page) => page.getByTestId("explore-screen");
const exploreSearchButton = (page: Page) => exploreScreen(page).getByRole("button", { name: "탐색 검색 열기" });
const exploreTab = (page: Page, name: string) => exploreTabs(page).getByRole("tab", { name, exact: true });
const box = async (locator: Locator) => {
  const value = await locator.boundingBox();
  if (!value) throw new Error("자리를 잴 수 없다");
  return value;
};

/** 이 브라우저가 받는 피드 스위치만 끈다(서버 스위치는 다른 시험과 같이 쓴다) */
async function pinFeedOff(page: Page) {
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      response,
      json: {
        switches: [
          ...body.switches.filter((row) => row.key !== "feed_posts" && row.key !== "release_scope_2"),
          { key: "feed_posts", enabled: false },
          { key: "release_scope_2", enabled: true },
        ],
      },
    });
  });
}

async function openExplore(page: Page) {
  await page.goto("/home");
  await expect(bottomTab(page, "탐색")).toBeVisible();
  await bottomTab(page, "탐색").click();
  await expect(exploreTab(page, "추천")).toHaveAttribute("aria-selected", "true");
  // 「이번 주 주목받는 유저」 줄은 늦게 받아 탭 줄을 아래로 민다. 줄이 선 뒤에 탭 줄을 눌러야 엉뚱한 자리를 누르지 않는다.
  await expect(page.getByRole("heading", { name: "이번 주 주목받는 유저" })).toBeVisible();
}

test("D7: 1차 출시 범위와 로그인 전에는 하단 탭이 셋이고 탐색이 닫혀 있다. 피드만 꺼지면 해시태그 칩을 눌러도 그대로다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto("/home");
  await expect(page.getByRole("tab")).toHaveText(["홈", "피팅룸", "마이"]);

  await pinReleaseScope(page, "first");
  await signInAsA(page);
  await page.goto("/home");
  await expect(bottomTab(page, "홈")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab")).toHaveText(["홈", "피팅룸", "마이"]);
  await expect(page.getByRole("button", { name: "탐색 검색 열기" })).toHaveCount(0);
  await shot(page, "D7-1-first-scope-tabs");
  await page.goto("/explore");
  await expect(page.getByText("지금은 탐색을 볼 수 없어요")).toBeVisible();
  await page.goto("/explore-search");
  await expect(page.getByText("지금은 탐색을 볼 수 없어요")).toBeVisible();
  await shot(page, "D7-2-first-scope-search");
});

test("D7: 2차 출시 범위에서 피드 스위치만 꺼지면 「탐색」 탭이 없고 남의 프로필 해시태그는 누르는 칩이 아니다", async ({ page }) => {
  test.setTimeout(150_000);
  await pinFeedOff(page);
  await signInAsA(page);
  await page.goto("/home");
  // 「탐색」 만 빠진다. 「찜」 은 피드 스위치와 따로 wishlist 스위치를 따른다.
  await expect(page.getByRole("tab")).toHaveText(["홈", "피팅룸", "찜", "마이"]);
  await page.goto(`/user/${world.b.userId}`);
  await expect(page.getByRole("listitem").filter({ hasText: "#오피스룩" })).toBeVisible();
  await expect(page.getByRole("link", { name: "#오피스룩 유저 찾기" })).toHaveCount(0);
  await page.goto("/explore");
  await expect(page.getByText("지금은 탐색을 볼 수 없어요")).toBeVisible();
});

test("D8, D9: 탐색 「추천」 첫 화면, 탭 줄 붙기, 카드와 트윈 룩 한 장 보기, 「트윈에 입혀 보기」", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsA(page);
  await page.goto("/home");
  // 탭이 늦게 나타나도 순서는 홈, 탐색, 피팅룸, 찜, 마이다.
  await expect(page.getByRole("tab")).toHaveText(["홈", "탐색", "피팅룸", "찜", "마이"]);

  // 피팅룸 얼굴 원은 탭이 다섯이 된 뒤에도 + 배지가 원 오른쪽 위에 걸친다.
  await bottomTab(page, "피팅룸").click();
  await expect(page).toHaveURL("/fitting/coordi");
  const plus = page.getByRole("button", { name: "피팅룸 + 메뉴 열기" });
  await expect(plus).toBeVisible();
  await expect
    .poll(async () => {
      const face = await box(page.getByTestId("피팅룸 트윈 얼굴").first());
      const badge = await box(plus);
      const cx = badge.x + badge.width / 2;
      const cy = badge.y + badge.height / 2;
      return cx > face.x + face.width / 2 && cx < face.x + face.width && cy >= face.y - 4 && cy < face.y + face.height / 2;
    })
    .toBe(true);
  await plus.click();
  await expect(plus).toHaveAttribute("aria-expanded", "true");
  await plus.click();

  await openExplore(page);
  await expect(exploreSearchButton(page)).toContainText("코디, 유저 검색");
  await expect(page.getByRole("heading", { name: "이번 주 주목받는 유저" })).toBeVisible();
  await expect(exploreTabs(page).getByRole("tab")).toHaveText(["추천", "코디", "유저"]);
  const board = page.getByTestId("explore-recommended");
  await expect(board).toBeVisible();
  // 받은 순서(읽는 순서)로 셋째 카드가 「트윈 룩」 배지 카드다.
  const cards = board.locator('[data-testid="feed-card"], [data-testid="explore-look-card"]');
  await expect(cards.nth(2)).toHaveAttribute("data-testid", "explore-look-card");
  await expect(cards.nth(0)).toHaveAttribute("data-testid", "feed-card");
  await expect(cards.nth(1)).toHaveAttribute("data-testid", "feed-card");
  await expect(cards.nth(2).getByText("트윈 룩", { exact: true })).toBeVisible();
  // 탐색 카드에는 사진 위 「AI 생성」 딱지가 없다(UX8).
  await expect(board.getByText("AI 생성")).toHaveCount(0);
  await shot(page, "D8-1-explore-rec");

  // 아래로 내리면 탭 줄이 검색창 아래에 붙는다.
  await page.mouse.move(195, 600);
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(500);
  const bar = await box(exploreSearchButton(page));
  const tabs = await box(exploreTabs(page));
  expect(Math.abs(tabs.y - (bar.y + bar.height))).toBeLessThan(12);
  await shot(page, "D8-2-rec-scroll");

  // D9: 게시물 카드는 상세, 트윈 룩 카드는 한 장 보기, 이름은 프로필, 주목받는 유저 원은 프로필.
  await page.mouse.wheel(0, -2000);
  await cards.nth(0).getByRole("button", { name: /게시물 보기$/ }).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.goBack();
  await expect(board).toBeVisible();
  const lookOwner = (await cards.nth(2).getByRole("button", { name: /프로필 보기$/ }).getAttribute("aria-label"))?.replace(
    / 프로필 보기$/,
    "",
  );
  await cards.nth(2).getByRole("button", { name: /트윈 룩 보기$/ }).click();
  await expect(page.locator("h1:not([inert] *)").filter({ hasText: `${lookOwner}의 룩` })).toBeVisible();
  await expect(page.getByTestId("featured-viewer").getByText("트윈이 입은 룩")).toBeVisible();
  await page.goBack();
  await cards.nth(1).getByRole("button", { name: /프로필 보기$/ }).click();
  await expect(page).toHaveURL(/\/user\/|\/my$/);
  await page.goBack();
  const creator = exploreScreen(page).getByRole("button", { name: /프로필 보기$/ }).first();
  await creator.click();
  await expect(page).toHaveURL(/\/user\//);

  // 한 장 보기에서 「트윈에 입혀 보기」 는 코디 전체를 그 룩으로 바꾸고 「되돌리기」 를 남긴다.
  await page.goto(`/user/${world.b.userId}/featured?result=${world.bLook.resultId}`);
  await expect(page.getByTestId("featured-viewer").getByText("트윈이 입은 룩")).toBeVisible();
  await expect(page.getByText("대표 룩 1 /")).toHaveCount(0);
  await expect(page.getByText("1 / 1", { exact: true })).toHaveCount(0);
  await shot(page, "D9-1-twin-look-one");
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi$/);
  await expect(toast(page)).toContainText(`${world.b.name}의 룩으로 바꿨어요`);
  await expect(toast(page).getByRole("button", { name: "되돌리기" })).toBeVisible();
});

test("D10: 「코디」 칸 칩, 수, 격자 보기와 크게 보기, 다음 쪽", async ({ page }) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  await openExplore(page);
  await exploreTab(page, "코디").click();
  const coordi = page.getByTestId("explore-coordi");
  await expect(coordi.getByRole("checkbox", { name: "오피스룩" })).toBeVisible();
  await expect(page.getByRole("button", { name: "격자 보기" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "크게 보기" })).toBeVisible();
  const count = coordi.getByText(/^코디 \d+개$/);
  // 첫 쪽을 받기 전에는 「코디 0개」 다. 첫 쪽 20칸이 선 뒤에 수를 읽는다.
  const cells = coordi.getByRole("button", { name: /게시물 보기$/ });
  await expect(cells).toHaveCount(20);
  const all = Number((await count.textContent())?.match(/\d+/)?.[0]);
  expect(all).toBeGreaterThan(20);
  await shot(page, "D10-1-coordi-grid");

  // 끝까지 내리면 다음 쪽이 붙는다.
  for (let i = 0; i < 6 && (await cells.count()) <= 20; i += 1) {
    await page.mouse.move(195, 600);
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(600);
  }
  expect(await cells.count()).toBeGreaterThan(20);
  await page.mouse.wheel(0, -20000);

  await coordi.getByRole("checkbox", { name: "오피스룩" }).click();
  await expect(coordi.getByRole("checkbox", { name: "오피스룩" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => Number((await count.textContent())?.match(/\d+/)?.[0])).toBeLessThan(all);
  const office = Number((await count.textContent())?.match(/\d+/)?.[0]);
  await expect(coordi.getByRole("button", { name: `${world.bPost.title} 게시물 보기` })).toBeVisible();
  await coordi.getByRole("checkbox", { name: "시티보이" }).click();
  await expect.poll(async () => Number((await count.textContent())?.match(/\d+/)?.[0])).toBeGreaterThanOrEqual(office);
  await coordi.getByRole("checkbox", { name: "오피스룩" }).click();
  await coordi.getByRole("checkbox", { name: "시티보이" }).click();
  // 맞는 게시물이 없는 칩만 켜면 빈 글이다(e2e 의 어느 시험도 아메카지룩 태그를 쓰지 않는다).
  await coordi.getByRole("checkbox", { name: "아메카지룩" }).click();
  await expect(coordi.getByText("조건에 맞는 코디가 없어요")).toBeVisible();
  await expect(count).toHaveText("코디 0개");
  await coordi.getByRole("checkbox", { name: "아메카지룩" }).click();

  await page.getByRole("button", { name: "크게 보기" }).click();
  await expect(page.getByRole("button", { name: "크게 보기" })).toHaveAttribute("aria-pressed", "true");
  await expect(coordi.getByTestId("feed-card").first()).toBeVisible();
  await shot(page, "D10-2-coordi-big");
  await page.getByRole("button", { name: "격자 보기" }).click();
  await cells.first().click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
});

test("D11, D12: 「유저」 칸 찾기, 칩, 팔로우, 비슷한 사람과 「내 해시태그 고르기」", async ({ page }) => {
  test.setTimeout(180_000);
  const { b } = world;
  await signInAsA(page);
  await openExplore(page);
  await exploreTab(page, "유저").click();
  const users = page.getByTestId("explore-users");
  await expect(users.getByRole("textbox", { name: "유저 찾기" })).toHaveAttribute("placeholder", "유저 이름이나 #해시태그");
  await expect(users.getByRole("radio", { name: "내 해시태그와 비슷한 사람" })).toBeVisible();
  await expect(users.getByRole("radio").nth(1)).toHaveAccessibleName("#발레코어");
  await expect(users.getByTestId("user-find-row").first()).toBeVisible();
  await expect(users.getByTestId("user-find-row").first().getByText(/^팔로워 /)).toBeVisible();
  await shot(page, "D11-1-users");

  const field = users.getByRole("textbox", { name: "유저 찾기" });
  await field.fill(`탐색리아${world.tag}`);
  const bRow = users.getByTestId("user-find-row").filter({ hasText: b.name });
  await expect(bRow).toBeVisible();
  await expect(users.getByTestId("user-find-row")).toHaveCount(1);
  // C 와 E 가 B 를 팔로우했지만 나만 보기 E 는 수에 들지 않는다(남의 프로필 수와 같은 조건).
  await expect(bRow.getByText("팔로워 1명")).toBeVisible();
  await expect(bRow.getByRole("button", { name: `${b.name} 최근 코디 보기` })).toBeVisible();
  await users.getByRole("button", { name: "지우기" }).click();
  await expect(field).toHaveValue("");
  await expect.poll(() => users.getByTestId("user-find-row").count()).toBeGreaterThan(1);

  // 해시태그 칩은 그 태그가 있는 사람만 남기고 그 태그를 굵게 보인다.
  await users.getByRole("radio", { name: "#빈티지" }).click();
  await expect(users.getByRole("radio", { name: "#빈티지" })).toHaveAttribute("aria-checked", "true");
  await expect(users.getByTestId("user-find-row").filter({ hasText: world.c.name })).toBeVisible();
  await expect(users.getByTestId("user-find-row").filter({ hasNotText: "#빈티지" })).toHaveCount(0);
  await shot(page, "D11-2-users-chip");
  await users.getByRole("radio", { name: "#빈티지" }).click();

  // 「팔로우」 는 바로 「팔로잉」 이 되고 B 프로필 팔로워 수가 오른다.
  await field.fill(`탐색리아${world.tag}`);
  await expect(bRow).toBeVisible();
  await bRow.getByRole("button", { name: `${b.name} 팔로우` }).click();
  await expect(bRow.getByRole("button", { name: `${b.name} 팔로잉` })).toBeVisible();
  await expect(bRow.getByText("팔로워 2명")).toBeVisible();
  await bRow.getByRole("button", { name: `${b.name} 최근 코디 보기` }).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await expect(page.getByText(world.bPost.title).first()).toBeVisible();
  await page.goBack();
  await bRow.getByRole("button", { name: `${b.name} 프로필 보기` }).click();
  await expect(page).toHaveURL(new RegExp(`/user/${b.userId}`));
  await expect(page.getByRole("button", { name: "팔로워 2" })).toBeVisible();
  await page.goBack();

  await field.fill(`없는이름${world.tag}`);
  await expect(users.getByText("조건에 맞는 유저가 없어요")).toBeVisible();
  await shot(page, "D11-3-users-none");

  // D12: 내 해시태그가 없으면 비슷한 사람 칩이 고르기를 권한다.
  await field.fill("");
  await users.getByRole("radio", { name: "내 해시태그와 비슷한 사람" }).click();
  await expect(users.getByText("내 해시태그를 고르면 비슷한 사람을 찾아 드려요")).toBeVisible();
  await shot(page, "D12-1-similar-empty");
  await users.getByRole("button", { name: "내 해시태그 고르기" }).click();
  const sheet = page.getByRole("dialog", { name: "내 해시태그" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("checkbox", { name: "#오피스룩" }).click();
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(users.getByRole("radio").nth(1)).toHaveAccessibleName("#오피스룩");
  await field.fill(`탐색리아${world.tag}`);
  await expect(bRow.getByText("겹치는 해시태그 1개")).toBeVisible();
  await shot(page, "D12-2-similar");
});

test("D13: 탐색 검색 첫 화면, 제안 줄, 결과 탭, 최근 검색, 결과 없음", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsA(page);
  await openExplore(page);
  await exploreSearchButton(page).click();
  const input = page.getByRole("textbox", { name: "검색어" });
  await expect(input).toHaveAttribute("placeholder", "레더 재킷 코디, 교복룩");
  await expect(page.getByRole("button", { name: "검색", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "요즘 많이 쓰는 태그" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "최근 검색" })).toHaveCount(0);
  await shot(page, "D13-1-search-empty");

  await input.fill(`탐색리아${world.tag}`);
  await expect(page.getByRole("button", { name: `유저 ${world.b.name}` })).toBeVisible();
  await input.fill("코어");
  await expect(page.getByRole("button", { name: "태그 #발레코어" })).toBeVisible();
  await input.fill(`탐색리`);
  await expect(page.getByRole("button", { name: /^유저 / }).first()).toBeVisible();
  await shot(page, "D13-2-search-typing");
  await input.fill(`탐색리아${world.tag}`);
  await page.getByRole("button", { name: `유저 ${world.b.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/user/${world.b.userId}`));
  await page.goBack();

  const word = `니트${world.tag}`;
  await input.fill(word);
  await page.getByRole("button", { name: "검색", exact: true }).click();
  const results = page.getByRole("tablist", { name: "검색 결과" });
  await expect(results.getByRole("tab")).toHaveText(["코디 2", "유저 0"]);
  await expect(page.getByRole("button", { name: `${world.bPost.title} 게시물 보기` })).toBeVisible();
  await expect(page.getByRole("button", { name: `${world.cPost.title} 게시물 보기` })).toBeVisible();
  await shot(page, "D13-3-search-result-coordi");
  await input.fill(`탐색리아${world.tag}`);
  await input.press("Enter");
  await expect(results.getByRole("tab")).toHaveText(["코디 1", "유저 1"]);
  await results.getByRole("tab", { name: "유저 1" }).click();
  await expect(page.getByTestId("user-find-row").filter({ hasText: world.b.name })).toBeVisible();
  await shot(page, "D13-4-search-result-user");

  await page.getByRole("button", { name: "뒤로" }).click();
  await exploreSearchButton(page).click();
  const recent = page.getByRole("button", { name: /^최근 검색 / });
  await expect(recent).toHaveText([`탐색리아${world.tag}`, word]);
  await page.getByRole("button", { name: `최근 검색 ${word}` }).click();
  await expect(results.getByRole("tab")).toHaveText(["코디 2", "유저 0"]);
  await page.reload();
  await expect(page.getByRole("button", { name: `최근 검색 ${word}` })).toBeVisible();

  await input.fill("우주복");
  await input.press("Enter");
  await expect(page.getByText("「우주복」 결과가 없어요. 다른 말로 찾아 보세요")).toBeVisible();
  await shot(page, "D13-5-search-none");
});

test("D14: 2차 출시 홈 검색창, 1차 「검색」, 프로필 해시태그 칩, 하단 「탐색」 다시 누르기", async ({ page }) => {
  test.setTimeout(150_000);
  await signInAsA(page);
  await page.goto("/home");
  const homeSearch = page.getByRole("button", { name: "탐색 검색 열기" });
  await expect(homeSearch).toContainText("레더 재킷 코디, 겨울 데일리룩");
  await shot(page, "D14-1-home-search");
  await homeSearch.click();
  await expect(page.getByRole("textbox", { name: "검색어" })).toHaveAttribute("placeholder", "레더 재킷 코디, 교복룩");
  await page.getByRole("button", { name: "뒤로" }).click();
  // 「뒤로」 는 history.back() 이라 바로 끝나지 않는다. 홈으로 돌아온 뒤에 다음 이동을 한다.
  await expect(page).toHaveURL(/\/home/);
  await expect(homeSearch).toBeVisible();

  await bottomTab(page, "피팅룸").click();
  const fittingTabs = page.getByRole("tablist", { name: "피팅룸 칸" });
  await fittingTabs.getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "검색어" })).toHaveAttribute("placeholder", "숏패딩 코디, 롱코트");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL(/\/fitting\/closet/);
  await expect(fittingTabs.getByRole("tab", { name: "옷장" })).toHaveAttribute("aria-selected", "true");

  await page.goto(`/user/${world.b.userId}`);
  // 다시 실패하면 어느 화면에서 멈췄는지(다른 주소인지, 프로필은 떴는데 칩이 링크가 아닌지) 바로 보이게 한다.
  await expect(page).toHaveURL(new RegExp(`/user/${world.b.userId}`));
  await expect(page.getByText(world.b.name).first()).toBeVisible();
  await page.getByRole("link", { name: "#오피스룩 유저 찾기" }).click();
  await expect(exploreTab(page, "유저")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("explore-users").getByRole("radio", { name: "#오피스룩" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await shot(page, "D14-2-profile-tag-to-users");
  await bottomTab(page, "탐색").click();
  await expect(exploreTab(page, "추천")).toHaveAttribute("aria-selected", "true");
});

test("W4F D11: 새로 연 프로필 문서에서 피드 첫 판정의 기능 스위치 읽기가 끊겨도 해시태그 칩이 「유저 찾기」 링크가 된다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "탐색 검색 열기" })).toBeVisible();
  // 지난 실행에서 피드가 열려 있던 기록을 지워, 열렸는지 아직 모르는 채로 프로필을 연다.
  // 홈이 뒤늦게 다시 적을 수 있어, 새 문서가 앱을 읽기 직전에 지운다.
  await page.addInitScript(() => localStorage.removeItem("nuno.open-screens"));
  // 프로필 문서의 스위치 읽기 앞 2건을 끊는다. 지금 순서에서는 피드 첫 판정이 그 안에 든다.
  // 프로필을 읽는 쪽은 끊긴 뒤의 읽기로 열린다(앞 3건을 끊으면 「볼 수 없는 프로필이에요」 가 된다).
  let aborted = 0;
  await page.route("**/v1/feature-switches", async (route) => {
    if (aborted < 2) {
      aborted += 1;
      await route.abort();
    } else await route.continue();
  });
  await page.goto(`/user/${world.b.userId}`);
  await expect(page).toHaveURL(new RegExp(`/user/${world.b.userId}$`));
  await expect(page.getByText(world.b.name).first()).toBeVisible();
  const tags = page.getByRole("list", { name: "해시태그" });
  await expect(tags.getByText("#오피스룩")).toBeVisible();
  expect(aborted).toBe(2);
  // 앞조건: 끊긴 읽기가 피드 첫 판정이었다면 프로필이 처음 그려질 때 칩은 아직 링크가 아니다.
  // 스위치를 읽는 곳이 늘거나 순서가 바뀌어 끊긴 읽기가 다른 곳으로 가면 여기서 실패해 시험을 다시 맞추라고 알린다.
  await expect(tags.getByRole("link")).toHaveCount(0, { timeout: 500 });
  await tags.getByRole("link", { name: "#오피스룩 유저 찾기" }).click({ timeout: 20_000 });
  await expect(exploreTab(page, "유저")).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: "docs/plans/evidence/W4F/D11-switch-retry.png" });
});

test("D15: 19세 미만 기본값 계정, 차단, 숨긴 게시물, 아동 안전 신고 게시물이 탐색에서 빠진다", async ({ page, playwright }) => {
  test.setTimeout(300_000);
  const { b, c, e, ePost, bPost, cPost, tag } = world;
  const a = await signInAsA(page);
  const ids = async (path: string) => JSON.stringify(await call(page.request, a.token, "GET", path));
  // 「추천」 은 순위 목록이라 첫 쪽만 보면 대상이 원래 밖에 있을 수 있다. 끝 쪽까지 모두 받아 본다.
  const allRecommended = async () => {
    const pages: unknown[] = [];
    let cursor: string | null = null;
    do {
      const body: { nextCursor: string | null } = await call(
        page.request,
        a.token,
        "GET",
        `/v1/explore/recommended${cursor ? `?cursor=${cursor}` : ""}`,
      );
      pages.push(body);
      cursor = body.nextCursor;
    } while (cursor);
    return JSON.stringify(pages);
  };

  // 다른 계정 셋이 B 를 팔로우해 B 를 「이번 주 주목받는 유저」 앞자리에 둔다. 차단 전에 B 가 있는지 먼저 본다.
  // F 는 이번 시험에서 숨길 새 게시물을 올린다. 「추천」 은 좋아요 순이라 여섯이 좋아요를 눌러 첫 쪽에 둔다.
  // 같은 DB 에 앞선 실행의 좋아요 받은 게시물이 남아도 좋아요 수가 같으면 최근 게시물이 앞이다. 「코디」 는 최근 순이라 맨 앞이다.
  const request = await playwright.request.newContext();
  const fans = [
    await person(request, uniqueNickname("팔로워하나"), "public"),
    await person(request, uniqueNickname("팔로워둘"), "public"),
    await person(request, uniqueNickname("팔로워셋"), "public"),
  ];
  for (const fan of fans) await call(request, fan.token, "PUT", `/v1/users/${b.userId}/follow`);
  const f = await person(request, uniqueNickname(`탐색하나${tag}`), "public");
  const fPost = await post(request, f, (await look(request, f, KNIT)).lookId, `숨길 코디 ${tag}`);
  const likers = [
    ...fans,
    await person(request, uniqueNickname("좋아요넷"), "public"),
    await person(request, uniqueNickname("좋아요다섯"), "public"),
    await person(request, uniqueNickname("좋아요여섯"), "public"),
  ];
  for (const liker of likers) await call(request, liker.token, "PUT", `/v1/posts/${fPost.postId}/like`);

  // E(나만 보기)와 E 의 게시물은 탐색 칸 넷과 검색 결과, 제안 어디에도 없다.
  for (const body of [
    await ids("/v1/explore/creators"),
    await allRecommended(),
    await ids(`/v1/explore/posts?q=${encodeURIComponent(`니트${tag}`)}`),
    await ids(`/v1/explore/users?q=${encodeURIComponent(`탐색열여덟${tag}`)}`),
    await ids(`/v1/explore/users?q=${encodeURIComponent(tag)}&tag=${encodeURIComponent("오피스룩")}`),
  ]) {
    expect(body).not.toContain(e.userId);
    expect(body).not.toContain(ePost.postId);
  }
  await openExplore(page);
  await exploreTab(page, "유저").click();
  await page.getByRole("textbox", { name: "유저 찾기" }).fill(`탐색열여덟${tag}`);
  await expect(page.getByText("조건에 맞는 유저가 없어요")).toBeVisible();
  await exploreSearchButton(page).click();
  await page.getByRole("textbox", { name: "검색어" }).fill(`탐색열여덟${tag}`);
  await page.getByRole("textbox", { name: "검색어" }).press("Enter");
  await expect(page.getByText(`「탐색열여덟${tag}」 결과가 없어요. 다른 말로 찾아 보세요`)).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  // A 가 「추천」 을 둘째 쪽까지 내린 뒤 F 게시물 상세에서 「이 게시물 숨기기」 를 누르고 돌아온다.
  // 그 카드만 빠지고 붙여 받은 쪽은 남는다. 「코디」 칸에도 없다.
  await exploreTab(page, "추천").click();
  const recommended = page.getByTestId("explore-recommended");
  const postCards = recommended.getByRole("button", { name: / 게시물 보기$/ });
  const fCard = recommended.getByRole("button", { name: `${fPost.title} 게시물 보기` });
  await expect(fCard).toBeVisible();
  const firstPage = await postCards.count();
  await page.mouse.move(195, 600);
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 4000);
      return postCards.count();
    })
    .toBeGreaterThan(firstPage);
  const loaded = await postCards.count();
  await fCard.click();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 게시물 숨기기" }).click();
  await expect(toast(page)).toContainText("게시물을 숨겼어요");
  await expect(exploreTab(page, "추천")).toHaveAttribute("aria-selected", "true");
  await expect(fCard).toHaveCount(0);
  expect(await postCards.count()).toBeGreaterThanOrEqual(loaded - 1);
  await shot(page, "D15-1-hidden-back-to-recommended");
  await exploreTab(page, "코디").click();
  await expect(page.getByTestId("explore-coordi").getByRole("button", { name: / 게시물 보기$/ }).first()).toBeVisible();
  await expect(page.getByTestId("explore-coordi").getByRole("button", { name: `${fPost.title} 게시물 보기` })).toHaveCount(0);

  // 탐색 검색 결과에서 C 게시물을 숨기고 돌아오면 결과에서 빠진다. 다시 찾지 않아도 바뀐다.
  await exploreSearchButton(page).click();
  const input = page.getByRole("textbox", { name: "검색어" });
  await input.fill(`니트${tag}`);
  await input.press("Enter");
  const results = page.getByRole("tablist", { name: "검색 결과" });
  await expect(results.getByRole("tab")).toHaveText(["코디 2", "유저 0"]);
  await page.getByRole("button", { name: `${cPost.title} 게시물 보기` }).click();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 게시물 숨기기" }).click();
  await expect(toast(page)).toContainText("게시물을 숨겼어요");
  await expect(results.getByRole("tab")).toHaveText(["코디 1", "유저 0"]);
  await expect(page.getByRole("button", { name: `${cPost.title} 게시물 보기` })).toHaveCount(0);
  expect(await ids(`/v1/explore/posts?q=${encodeURIComponent(`니트${tag}`)}`)).not.toContain(cPost.postId);
  expect(await allRecommended()).not.toContain(cPost.postId);

  // 차단 전에는 B, B 의 게시물, 트윈 룩이 A 의 탐색 칸과 검색에 있다.
  const blockTargets = [
    "/v1/explore/creators",
    `/v1/explore/posts?q=${encodeURIComponent(`니트${tag}`)}`,
    `/v1/explore/users?q=${encodeURIComponent(`탐색리아${tag}`)}`,
  ];
  for (const path of blockTargets) expect(await ids(path)).toContain(b.userId);
  const recBefore = await allRecommended();
  expect(recBefore).toContain(bPost.postId);
  expect(recBefore).toContain(world.bLook.resultId);

  // A 가 검색 결과의 B 게시물 상세에서 B 를 차단하고 돌아오면 결과에서 빠지고, 탐색 칸에서도 빠진다.
  await page.getByRole("button", { name: `${bPost.title} 게시물 보기` }).click();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toContainText("차단했어요");
  await expect(page.getByText(`「니트${tag}」 결과가 없어요. 다른 말로 찾아 보세요`)).toBeVisible();
  await shot(page, "D15-2-blocked-back-to-search");
  for (const path of blockTargets) expect(await ids(path)).not.toContain(b.userId);
  const rec = await allRecommended();
  expect(rec).not.toContain(bPost.postId);
  expect(rec).not.toContain(world.bLook.resultId);
  await page.getByRole("button", { name: "뒤로" }).click();
  await exploreTab(page, "유저").click();
  await page.getByRole("textbox", { name: "유저 찾기" }).fill(`탐색리아${tag}`);
  await expect(page.getByText("조건에 맞는 유저가 없어요")).toBeVisible();

  // 다른 계정이 C 게시물을 「아동 안전이 걱정돼요」 로 신고하면 또 다른 계정의 탐색에서도 빠진다.
  const reporter = await person(request, uniqueNickname("신고자"), "public");
  const other = await person(request, uniqueNickname("다른이"), "public");
  expect(await ids(`/v1/explore/posts?q=${encodeURIComponent(c.name)}`)).not.toContain(cPost.postId);
  const before = JSON.stringify(
    await call(request, other.token, "GET", `/v1/explore/posts?q=${encodeURIComponent(`니트${tag}`)}`),
  );
  expect(before).toContain(cPost.postId);
  await call(request, reporter.token, "POST", "/v1/reports", {
    targetKind: "post",
    targetId: cPost.postId,
    reason: "child_safety",
  });
  const after = JSON.stringify(
    await call(request, other.token, "GET", `/v1/explore/posts?q=${encodeURIComponent(`니트${tag}`)}`),
  );
  expect(after).not.toContain(cPost.postId);
  await request.dispose();
});
