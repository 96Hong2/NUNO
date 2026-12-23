import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope, unpinSwitches } from "./release-scope";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 홈 피드(「추천」, 「팔로잉」), 게시물 올리기, 게시물 상세, 댓글, 이 사진의 옷 시트, 신고, 숨김, 차단, 19세 미만 보호.
// 기대값은 plan_T19 DoD D8~D19(리뷰 반영의 고친 문장 포함)와 와이어프레임 v34 「S02 홈」(2차 출시 범위),
// 「S30 게시물 상세」, 「S46 게시물 올리기」, 「댓글 시트」, 「사진 속 옷 정보」 에서 가져온다.
// 남의 계정과 게시물은 앱과 같은 API 로 만든다. A 는 앱 화면으로 본다. e2e DB 는 feed_posts 가 켜져 있다.

const EVIDENCE = "docs/plans/evidence/T19";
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
const DIRECT = { id: `g:${crypto.randomUUID()}`, name: "직접 넣은 가죽 가방", category: "bag", closet: "mine" };
const SUEDE = [
  sample("w25", "베이지 스웨이드 무스탕 자켓", "outer"),
  sample("w26", "크림 라운드넥 니트", "top"),
  sample("w28", "크림 티어드 시폰 롱스커트", "bottom"),
];
const COAT = [sample("w21", "그레이 더블 울 하프코트", "outer"), sample("w24", "블랙 단추 스트랩 롱부츠", "shoes"), DIRECT];
const DUFFLE = [sample("w30", "오트밀 울 후드 더플코트", "outer")];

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

/** 가짜 공급사로 결과를 만들고 그 입은 옷으로 「모든 룩」 에 저장한다. 룩 ID 를 돌려준다 */
async function look(request: APIRequestContext, who: Person, worn: object[]): Promise<string> {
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
  return lookId;
}

interface Post {
  postId: string;
  title: string;
}

async function post(
  request: APIRequestContext,
  who: Person,
  lookId: string,
  body: string,
  extra: { visibility?: string; sponsored?: boolean; tags?: string[] } = {},
): Promise<Post> {
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body,
    tags: extra.tags ?? [],
    sponsored: extra.sponsored ?? false,
    visibility: extra.visibility ?? "public",
    clientRequestId: crypto.randomUUID(),
  });
  return { postId, title: body.split(/[.\n]/)[0]?.trim() || "오늘의 코디" };
}

const comment = (request: APIRequestContext, who: Person, postId: string, body: string) =>
  call<{ commentId: string }>(request, who.token, "POST", `/v1/posts/${postId}/comments`, { body });

interface World {
  b: Person;
  c: Person;
  d: Person;
  e: Person;
  suede: Post;
  coat: Post;
  midBody: Post;
  followersOnly: Post;
  directOnly: Post;
  toHide: Post;
  ePost: Post;
  cPost: Post;
  eLook: string;
}
let world: World;
const tag = crypto.randomUUID().slice(0, 4);

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(300_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "리아", "public");
  const c = await person(request, "채원", "public");
  const d = await person(request, "다인", "public");
  const e = await person(request, "열여덟", "only_me");
  const suedeLook = await look(request, b, SUEDE);
  const coatLook = await look(request, b, COAT);
  const directLook = await look(request, b, [DIRECT]);
  const dLook = await look(request, d, DUFFLE);
  const eLook = await look(request, e, DUFFLE);
  const cLook = await look(request, c, DUFFLE);
  // 「팔로잉」 다음 쪽(21건 이상)을 만들려고 D 가 같은 룩으로 17건을 올린다. B 는 아래 다섯 건이다.
  for (let i = 0; i < 17; i += 1) await post(request, d, dLook, `다인 데일리 ${tag} ${i + 1}`);
  const directOnly = await post(request, b, directLook, `가방만 든 날 ${tag}`);
  const followersOnly = await post(request, b, suedeLook, `팔로워에게만 ${tag}`, { visibility: "followers" });
  const toHide = await post(request, b, suedeLook, `숨길 게시물 ${tag}`);
  const coat = await post(request, b, coatLook, `코트 출근룩 ${tag}. 협찬받은 코트예요`, { sponsored: true });
  const suede = await post(
    request,
    b,
    suedeLook,
    `스웨이드 데이트룩 ${tag}. 무스탕 자켓에 크림 니트와 시폰 스커트를 맞췄어요. 바람이 불어도 따뜻하고 걷기 편한 하루였어요`,
    { tags: ["데이트룩", "무스탕"] },
  );
  // 글자 수는 60자 아래지만 휴대폰 폭에서 세 줄로 그려지는 본문. 아무도 팔로우하지 않은 F 가 올려 피드 건수는 그대로다.
  const f = await person(request, "하윤", "public");
  const midBody = await post(
    request,
    f,
    await look(request, f, DUFFLE),
    "주말 니트룩. 오버핏 니트에 와이드 데님을 맞추고 흰 운동화와 크로스백으로 산뜻하게 마무리한 나들이 코디예요",
  );
  const ePost = await post(request, e, eLook, `열여덟 게시물 ${tag}`);
  const cPost = await post(request, c, cLook, `채원 게시물 ${tag}`);
  await comment(request, b, suede.postId, "정보는 입은 옷에 모두 적어 뒀어요");
  await comment(request, b, cPost.postId, "리아가 남긴 댓글");
  await request.dispose();
  world = { b, c, d, e, suede, coat, midBody, followersOnly, directOnly, toHide, ePost, cPost, eLook };
});

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

/** A 로 로그인하고 닉네임을 붙인다. 시험마다 새 A 다 */
async function signInAsA(page: Page, follow: string[] = []): Promise<Person> {
  const token = await signInWithGold(page, 4);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  // 가입 때 앱이 올리는 계정 공개 범위. 「전체 공개」 여야 남의 게시물에 댓글을 단다.
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  for (const userId of follow) await call(page.request, token, "PUT", `/v1/users/${userId}/follow`);
  return { token, userId: me.user.id, name };
}

const feedTab = (page: Page, name: "추천" | "팔로잉") => page.getByRole("button", { name, exact: true });
const card = (page: Page, title: string) => page.getByRole("button", { name: `${title} 게시물 보기` }).first();

/** 홈을 열고 시트를 올린다 */
async function openHomeFeed(page: Page, tab: "추천" | "팔로잉" = "추천") {
  await page.goto("/home");
  await expect(feedTab(page, "추천")).toBeVisible();
  await feedTab(page, tab).click();
  await expect(page.getByTestId(tab === "추천" ? "home-feed-recommended" : "home-feed-following")).toBeVisible();
}

/** 홈 피드에서 카드가 보일 때까지 아래로 내린다(다음 쪽 포함) */
async function scrollToCard(page: Page, title: string) {
  for (let i = 0; i < 12; i += 1) {
    if ((await card(page, title).count()) > 0) break;
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(400);
  }
  await card(page, title).scrollIntoViewIfNeeded();
}

/** 코디 무대에 입힌 옷 이름들 */
async function stageLabels(page: Page): Promise<string[]> {
  const pieces = await page.getByTestId("stage-piece").all();
  const labels = await Promise.all(pieces.map((piece) => piece.getAttribute("aria-label")));
  return labels.map((label) => label ?? "").sort();
}

async function openPost(page: Page, postId: string) {
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
}

test("D8: 1차 출시 범위, feed_posts 꺼짐, 로그인 전에는 홈 시트가 1차 출시 탭이고 게시물 화면이 닫혀 있다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // 로그인 전
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  await expect(feedTab(page, "추천")).toHaveCount(0);
  await shot(page, "D8-0-signed-out");

  await pinReleaseScope(page, "first");
  await signInAsA(page, [world.b.userId]);
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  await expect(page.getByRole("button", { name: "최근 추가한 옷" })).toBeVisible();
  await expect(feedTab(page, "추천")).toHaveCount(0);
  await shot(page, "D8-1-first-scope-home");
  await page.goto(`/post/${world.suede.postId}`);
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await expect(page.getByRole("button", { name: "NUNO 둘러보기" })).toBeVisible();
  await shot(page, "D8-2-first-scope-post");
  await page.goto("/post/new");
  await expect(page.getByText("지금은 게시물을 올릴 수 없어요")).toBeVisible();
  await expect(page.getByRole("button", { name: "홈으로" })).toBeVisible();
  await shot(page, "D8-3-first-scope-compose");

  await unpinSwitches(page);
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      json: { switches: body.switches.map((row) => (row.key === "feed_posts" ? { ...row, enabled: false } : row)) },
    });
  });
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  await expect(feedTab(page, "추천")).toHaveCount(0);
  await page.goto(`/post/${world.suede.postId}`);
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await page.goto("/post/new");
  await expect(page.getByText("지금은 게시물을 올릴 수 없어요")).toBeVisible();
  await shot(page, "D8-4-switch-off");
  // 아직 도는 스위치 읽기를 마치고 끝낸다. 남겨 두면 시험이 끝난 뒤 가로챈 요청이 오류로 남는다.
  await page.unrouteAll({ behavior: "wait" });
});

test("D9, D10: 「추천」 큰 판, 얼굴 줄, 카드, 「+」, 「팔로잉」 과 다음 쪽", async ({ page }) => {
  test.setTimeout(180_000);
  // 홈 시트에 1차 출시 탭이 한 번이라도 그려졌는지 적어 둔다(깜빡임 판정).
  await page.addInitScript({
    content: `new MutationObserver(() => {
      if (document.body && document.body.innerText.includes("최근 저장한 룩")) window.sawFirstTabs = true;
    }).observe(document, { subtree: true, childList: true, characterData: true });`,
  });
  const a = await signInAsA(page, [world.b.userId, world.d.userId]);
  await page.goto("/home");
  await page.reload();
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(feedTab(page, "팔로잉")).toBeVisible();
  const feed = page.getByTestId("home-feed-recommended");
  await expect(feed.getByTestId("feed-hero")).toBeVisible();
  await expect(page.getByTestId("feed-hero-page")).toHaveText("1/5");
  await expect(feed.getByRole("button", { name: "내 룩북" })).toBeVisible();
  await expect(feed.getByRole("button", { name: "내 룩북" }).locator('[data-testid^="twin-face-"]').first()).toBeVisible();
  await expect(feed.getByRole("button", { name: `${world.b.name}의 최근 게시물 보기` })).toBeVisible();
  await expect(feed.getByTestId("feed-card").first()).toBeVisible();
  // 피드의 큰 판과 카드에는 사진 위 「AI 생성」 딱지가 없다. 표시는 게시물 상세 사진 아래 한 줄이다(UX8).
  await expect(feed.getByText("AI 생성")).toHaveCount(0);
  // 위에서 아래로 큰 판, 얼굴 줄, 카드 차례다.
  const ys = await Promise.all(
    [feed.getByTestId("feed-hero"), feed.getByTestId("feed-story-row"), feed.getByTestId("feed-card").first()].map(
      async (item) => (await item.boundingBox())?.y ?? -1,
    ),
  );
  expect([...ys].sort((x, y) => x - y)).toEqual(ys);
  await feedTab(page, "추천").click();
  await expect(page.getByRole("button", { name: "게시물 올리기" })).toBeVisible();
  await shot(page, "D9-1-recommended");
  await expect(page.getByTestId("feed-hero-page")).toHaveText("2/5", { timeout: 6_000 });
  expect(await page.evaluate("window.sawFirstTabs === true")).toBe(false);

  // 「내 룩북」 메뉴
  await feed.getByRole("button", { name: "내 룩북" }).click();
  const menu = page.getByRole("dialog", { name: "내 룩북" });
  await expect(menu.getByRole("button", { name: "게시물 올리기" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "룩북 만들기" })).toBeVisible();
  await shot(page, "D9-2-mine-menu");
  await menu.getByRole("button", { name: "닫기" }).click();

  // D10: 「팔로잉」 은 B, D 와 내 게시물만이다.
  await feedTab(page, "팔로잉").click();
  const following = page.getByTestId("home-feed-following");
  await expect(following.getByTestId("feed-card").first()).toBeVisible();
  const authors = await Promise.all(
    (await following.getByTestId("feed-card").all()).map(
      async (item) => (await item.getByRole("button", { name: /프로필 보기$/ }).getAttribute("aria-label")) ?? "",
    ),
  );
  expect(authors.length).toBe(20);
  for (const label of authors) {
    expect([`${world.b.name} 프로필 보기`, `${world.d.name} 프로필 보기`, `${a.name} 프로필 보기`]).toContain(label);
  }
  await shot(page, "D10-1-following");
  // 끝까지 내리면 다음 쪽이 붙는다(B 5건 가운데 팔로워만 포함 4건 + 팔로워만 1건, D 17건).
  await scrollToCard(page, `다인 데일리 ${tag} 1`);
  await expect(following.getByTestId("feed-card")).toHaveCount(22);
  await shot(page, "D10-2-next-page");

  // 얼굴 줄의 B 원은 B 의 최근 게시물을 연다.
  await page.goto("/home");
  await page
    .getByTestId("home-feed-recommended")
    .getByRole("button", { name: `${world.b.name}의 최근 게시물 보기` })
    .click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await expect(page.getByRole("heading", { name: world.suede.title, level: 2 })).toBeVisible();

  // 팔로우한 사람도 내 게시물도 없는 계정의 「팔로잉」
  const lonely = await person(page.request, "새계정", "public");
  await setSession(page, lonely.token);
  await openHomeFeed(page, "팔로잉");
  await expect(page.getByText("팔로우한 유저의 글이 아직 없어요")).toBeVisible();
  await expect(page.getByRole("button", { name: "유저 찾아보기" })).toBeVisible();
  await shot(page, "D10-3-following-empty");
});

test("D11: 「+」 로 게시물 올리기, 룩이 없으면 안내, 올리면 「추천」 맨 앞", async ({ page }) => {
  test.setTimeout(180_000);
  const token = await signInWithGold(page, 4);
  await page.goto("/post/new");
  await expect(page.getByText("룩북에 저장한 완성 룩이 없어요")).toBeVisible();
  await expect(page.getByRole("button", { name: "코디하러 가기" })).toBeVisible();
  await shot(page, "D11-0-no-looks");

  const wear = { key: "w25", name: "베이지 스웨이드 무스탕 자켓", category: "outer" };
  await keepResult(page, token, await makeResult(page, token, wear), wear);
  await openHomeFeed(page);
  // 피드 카드가 다 붙기 전에 탭을 누르면 시트를 끝까지 올리지 못한다. 시트가 올라가 「+」 가 보일 때까지 다시 누른다.
  const plus = page.getByRole("button", { name: "게시물 올리기" });
  await expect(async () => {
    await feedTab(page, "추천").click();
    await expect(plus).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await plus.click();
  await expect(page.getByRole("heading", { name: "사진 고르기", level: 2 })).toBeVisible();
  const cells = page.getByRole("checkbox", { name: /^완성 룩 \d+ 고르기$/ });
  // 서버 완성 룩만 보인다(기기 견본 룩 없음).
  await expect(cells).toHaveCount(1);
  await page.getByRole("button", { name: "다음" }).click();
  await expect(toast(page)).toHaveText("룩을 하나 골라 주세요");
  await shot(page, "D11-1-pick");
  await cells.first().click();
  await expect(cells.first()).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "글 쓰기", level: 2 })).toBeVisible();
  await expect(page.getByTestId("compose-thumb")).toBeVisible();
  await expect(page.getByRole("switch", { name: "협찬이에요" }).or(page.getByLabel("협찬이에요"))).toBeVisible();
  for (const chip of ["전체 공개", "팔로워만", "나만 보기"]) await expect(page.getByRole("radio", { name: chip })).toBeVisible();
  await expect(page.getByRole("radio", { name: "전체 공개" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("textbox", { name: "글" }).fill(`주말 출근룩 ${tag}. 니트로 따뜻하게`);
  await page.getByRole("textbox", { name: "태그" }).fill("출근룩 니트");
  await shot(page, "D11-2-write");
  await page.getByRole("button", { name: "올리기" }).click();
  await expect(toast(page)).toHaveText("올렸어요");
  await expect(page).toHaveURL(/\/home/);
  const first = page.getByTestId("home-feed-recommended").getByTestId("feed-card").first();
  await expect(first).toContainText(`주말 출근룩 ${tag}`);
  await shot(page, "D11-3-posted");
});

test("D12~D14: 게시물 상세, 이 사진의 옷 시트, 「트윈에 입혀 보기」", async ({ page }) => {
  test.setTimeout(240_000);
  await signInAsA(page, [world.b.userId]);
  const { b, coat, suede, midBody, directOnly } = world;
  const stagePiece = (name: string) =>
    page.getByTestId("stage-piece").and(page.locator(`[aria-label^="무대의 ${name}"]`));

  // D12: 「팔로잉」 카드를 눌러 상세를 연다.
  await openHomeFeed(page, "팔로잉");
  await scrollToCard(page, coat.title);
  await card(page, coat.title).click();
  const detail = page.getByTestId("post-detail");
  await expect(detail).toBeVisible();
  await expect(page.getByRole("heading", { name: "게시물", level: 1 })).toBeVisible();
  await expect(detail.getByRole("button", { name: `${b.name} 프로필 보기` })).toBeVisible();
  await expect(detail.getByText(/^\d{1,2}월 \d{1,2}일 협찬$/)).toBeVisible();
  await expect(detail.getByRole("button", { name: "팔로잉", exact: true })).toBeVisible();
  await expect(detail.getByText("AI로 만든 이미지", { exact: true })).toBeVisible();
  await expect(detail.getByText("AI 생성")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "옷 정보 3 보기" })).toBeVisible();
  await expect(detail.getByRole("heading", { name: coat.title, level: 2 })).toBeVisible();
  await expect(detail.getByRole("button", { name: "댓글 0", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "트윈에 입혀 보기", exact: true })).toBeVisible();
  // 두 줄 안에 드는 짧은 본문은 「더 보기」 가 없다.
  await expect(detail.getByRole("button", { name: "더 보기", exact: true })).toHaveCount(0);
  await shot(page, "D12-1-detail-sponsored");

  // 60자 이하라도 좁은 휴대폰(320 폭)에서 세 줄로 그려지는 본문은 「더 보기」 로 펼친다.
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await openPost(page, midBody.postId);
  await expect(detail.getByRole("heading", { name: midBody.title, level: 2 })).toBeVisible();
  await expect(detail.getByRole("button", { name: "더 보기", exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "더 보기", exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "D12-3-narrow-more");
  await detail.getByRole("button", { name: "더 보기", exact: true }).click();
  await expect(detail.getByRole("button", { name: "접기" })).toBeVisible();
  if (viewport) await page.setViewportSize(viewport);

  await openPost(page, suede.postId);
  await expect(detail.getByText("#데이트룩 #무스탕")).toBeVisible();
  await expect(detail.getByRole("button", { name: "더 보기", exact: true })).toBeVisible();
  const ys = await Promise.all(
    [
      detail.getByRole("button", { name: `${b.name} 프로필 보기` }),
      detail.getByRole("button", { name: "이 사진의 옷 보기" }),
      detail.getByRole("button", { name: /^댓글 \d+개 보기$/ }),
      detail.getByRole("heading", { name: suede.title, level: 2 }),
      detail.getByRole("button", { name: "더 보기", exact: true }),
      detail.getByText("#데이트룩 #무스탕"),
      detail.getByRole("button", { name: /^댓글 \d+$/ }),
    ].map(async (item) => (await item.boundingBox())?.y ?? -1),
  );
  expect([...ys].sort((x, y) => x - y)).toEqual(ys);
  await shot(page, "D12-2-detail");
  await detail.getByRole("button", { name: "더 보기", exact: true }).click();
  await expect(detail.getByRole("button", { name: "접기" })).toBeVisible();
  await detail.getByRole("button", { name: `${b.name} 프로필 보기` }).click();
  await expect(page.getByRole("heading", { name: b.name, level: 1 })).toBeVisible();
  await page.goBack();
  await expect(detail).toBeVisible();

  // D13: 이 사진의 옷 시트
  await openPost(page, coat.postId);
  await detail.getByRole("button", { name: "이 사진의 옷 보기" }).click();
  const sheet = page.getByRole("dialog", { name: "이 사진의 옷 3" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("게시자가 등록한 옷 3")).toBeVisible();
  await expect(sheet.getByText("2벌 골랐어요")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "전체 선택 해제" })).toBeVisible();
  await expect(sheet.getByText("직접 등록한 옷이라 입혀 볼 수 없어요")).toBeVisible();
  await shot(page, "D13-1-worn-sheet");
  await sheet.getByRole("button", { name: /^옷장에 담기/ }).click();
  await expect(toast(page).getByRole("button", { name: "옷장에서 보기" })).toBeVisible();
  await toast(page).getByRole("button", { name: "옷장에서 보기" }).click();
  await expect(page.getByRole("button", { name: /^담은 옷/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "그레이 더블 울 하프코트", exact: true })).toBeVisible();
  await shot(page, "D13-2-closet-wanted");
  await openPost(page, coat.postId);
  await detail.getByRole("button", { name: "옷 정보 3 보기" }).click();
  await expect(sheet.getByText("옷장에 있음")).toHaveCount(2);
  await sheet.getByRole("button", { name: "전체 선택 해제" }).click();
  await sheet.getByRole("checkbox", { name: "블랙 단추 스트랩 롱부츠 고르기" }).click();
  await sheet.getByRole("button", { name: "트윈에 입혀 보기 1" }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi$/);
  await expect(toast(page)).toHaveText("1벌을 트윈에 입혔어요");
  await expect(stagePiece("블랙 단추 스트랩 롱부츠")).toHaveCount(1);

  // D14: 넓은 「트윈에 입혀 보기」 와 「되돌리기」
  await page.goto("/fitting/coordi");
  await expect(stagePiece("블랙 단추 스트랩 롱부츠")).toHaveCount(1);
  const beforeTry = await stageLabels(page);
  await openPost(page, suede.postId);
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi$/);
  await expect(toast(page)).toContainText(`${b.name}의 룩으로 바꿨어요`);
  await expect(stagePiece("베이지 스웨이드 무스탕 자켓")).toHaveCount(1);
  await shot(page, "D14-1-tried-on");
  await toast(page).getByRole("button", { name: "되돌리기" }).click();
  await expect(stagePiece("베이지 스웨이드 무스탕 자켓")).toHaveCount(0);
  await expect.poll(() => stageLabels(page)).toEqual(beforeTry);
  await openPost(page, directOnly.postId);
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(toast(page)).toHaveText("이 룩은 직접 등록한 옷이라 트윈에 입혀 볼 수 없어요");
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await shot(page, "D14-2-direct-only");
});

test("D15: 댓글 시트에서 남기기, 답글, 삭제, 숨기기, 다시 신고", async ({ page }) => {
  test.setTimeout(180_000);
  const a = await signInAsA(page, [world.b.userId]);
  const { b, c, coat, suede } = world;

  await openPost(page, coat.postId);
  await page.getByRole("button", { name: "댓글 0", exact: true }).click();
  let sheet = page.getByRole("dialog", { name: "댓글 0" });
  await expect(sheet.getByText("첫 댓글을 남겨 보세요")).toBeVisible();
  await shot(page, "D15-0-empty");
  await sheet.getByRole("button", { name: "닫기" }).last().click();

  // 목록을 읽지 못하면 빈 목록 안내 대신 읽기 실패를 보이고, 제목은 상세의 댓글 수 그대로다.
  const commentsUrl = `**/v1/posts/${suede.postId}/comments`;
  await page.route(commentsUrl, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 500, json: { error: "x" } }) : route.continue(),
  );
  await openPost(page, suede.postId);
  await page.getByRole("button", { name: "댓글 1", exact: true }).click();
  sheet = page.getByRole("dialog", { name: "댓글 1" });
  await expect(sheet.getByText("댓글을 불러오지 못했어요")).toBeVisible();
  await expect(sheet.getByText("첫 댓글을 남겨 보세요")).toHaveCount(0);
  await shot(page, "D15-0-load-failed");
  await sheet.getByRole("button", { name: "닫기" }).last().click();
  await page.unroute(commentsUrl);
  await expect(page.getByRole("button", { name: "댓글 1", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "댓글 1", exact: true }).click();
  sheet = page.getByRole("dialog", { name: "댓글 1" });
  await expect(sheet.getByTestId("comment-row").first()).toContainText("작성자");
  await sheet.getByRole("button", { name: `${b.name}에게 답글` }).click();
  await expect(sheet.getByRole("textbox", { name: "댓글 달기" })).toHaveValue(`@${b.name} `);
  await sheet.getByRole("textbox", { name: "댓글 달기" }).fill("부츠 굽 높이가 궁금해요");
  await sheet.getByRole("button", { name: "보내기" }).click();
  await expect(toast(page)).toHaveText("댓글을 남겼어요");
  sheet = page.getByRole("dialog", { name: "댓글 2" });
  await expect(sheet.getByTestId("comment-row").first()).toContainText("부츠 굽 높이가 궁금해요");
  await shot(page, "D15-1-sent");
  await sheet.getByRole("button", { name: "닫기" }).last().click();
  await expect(page.getByRole("button", { name: "댓글 2", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "댓글 2", exact: true }).click();
  await page.getByRole("dialog", { name: "댓글 2" }).getByRole("button", { name: "내 댓글 삭제" }).click();
  const confirm = page.getByRole("dialog", { name: "댓글을 삭제할까요?" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "삭제" }).click();
  await expect(toast(page)).toHaveText("댓글을 삭제했어요");
  await expect(page.getByRole("dialog", { name: "댓글 1" })).toBeVisible();

  // 남의 댓글 신고를 두 번
  for (const expected of ["신고를 보냈어요. 사람이 확인해요", "이미 신고한 댓글이에요"]) {
    await page.getByRole("dialog", { name: "댓글 1" }).getByRole("button", { name: `${b.name}의 댓글 신고` }).click();
    const report = page.getByRole("dialog", { name: "신고하기" });
    await report.getByRole("radio", { name: "기타" }).click();
    await report.getByRole("button", { name: "신고 보내기" }).click();
    await expect(toast(page)).toHaveText(expected);
    await expect(report).toHaveCount(0);
  }

  // 내 게시물의 남의 댓글 「숨기기」
  const wear = { key: "w26", name: "크림 라운드넥 니트", category: "top" };
  const lookId = await keepResult(page, a.token, await makeResult(page, a.token, wear), wear);
  const mine = await post(page.request, a, lookId, `내 게시물 ${tag}`);
  await comment(page.request, c, mine.postId, "채원이 남긴 댓글");
  await openPost(page, mine.postId);
  await page.getByRole("button", { name: "댓글 1", exact: true }).click();
  sheet = page.getByRole("dialog", { name: "댓글 1" });
  await sheet.getByRole("button", { name: `${c.name}의 댓글 숨기기` }).click();
  await expect(toast(page)).toHaveText("댓글을 숨겼어요");
  await expect(page.getByRole("dialog", { name: "댓글 0" }).getByText("채원이 남긴 댓글")).toHaveCount(0);
  await shot(page, "D15-2-hidden");
});

test("D19: 남의 프로필 「게시물」 수와 「전체」 탭", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const { b, c } = world;
  await page.goto(`/user/${b.userId}`);
  const profile = page.getByTestId("user-profile");
  await expect(profile).toBeVisible();
  // 팔로우하지 않았으니 팔로워만 게시물은 빠진 4건이다.
  await expect(profile.getByLabel("게시물 4", { exact: true })).toBeVisible();
  await expect(profile.getByRole("button", { name: /^팔로워 / })).toBeVisible();
  await expect(profile.getByRole("button", { name: /^팔로잉 / })).toBeVisible();
  await expect(profile.getByRole("tab", { name: "전체" })).toHaveAttribute("aria-selected", "true");
  await expect(profile.getByTestId("user-posts").getByRole("button")).toHaveCount(4);
  await shot(page, "D19-1-profile-posts");
  await profile.getByRole("button", { name: `${world.coat.title} 게시물 보기` }).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.goto(`/user/${c.userId}`);
  await expect(page.getByTestId("user-profile")).toBeVisible();
  // C 는 게시물이 하나 있다. 없는 계정을 새로 만들어 본다.
  const empty = await person(page.request, "빈계정", "public");
  await page.goto(`/user/${empty.userId}`);
  await expect(page.getByText("아직 올린 게시물이 없어요")).toBeVisible();
  await shot(page, "D19-2-empty");
});

test("D17: 내 게시물 삭제 뒤 홈 피드에서 빠지고 룩북의 룩은 남는다", async ({ page }) => {
  test.setTimeout(150_000);
  const a = await signInAsA(page);
  const wear = { key: "w28", name: "크림 티어드 시폰 롱스커트", category: "bottom" };
  const lookId = await keepResult(page, a.token, await makeResult(page, a.token, wear), wear);
  const mine = await post(page.request, a, lookId, `지울 게시물 ${tag}`);
  await openHomeFeed(page);
  await card(page, mine.title).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: `${a.name} 프로필 보기` }).waitFor();
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "게시물 삭제" }).click();
  const confirm = page.getByRole("dialog", { name: "게시물을 삭제할까요?" });
  await confirm.getByRole("button", { name: "삭제" }).click();
  await expect(toast(page)).toHaveText("게시물을 삭제했어요");
  await openHomeFeed(page);
  await expect(card(page, mine.title)).toHaveCount(0);
  await shot(page, "D17-1-deleted");
  const looks = await call<{ looks: { lookId: string }[] }>(page.request, a.token, "GET", "/v1/looks");
  expect(looks.looks.map((row) => row.lookId)).toContain(lookId);
  await page.goto("/fitting/lookbook");
  await expect(page.getByText(/모든 룩/).first()).toBeVisible();
  await shot(page, "D17-2-lookbook-kept");
});

test("D18: 19세 미만(나만 보기) 계정의 게시물과 댓글, 팔로워만 게시물", async ({ page }) => {
  test.setTimeout(180_000);
  const { b, c, e, ePost, followersOnly, suede } = world;
  await signInAsA(page);
  // E 의 「글 쓰기」 안내
  await setSession(page, e.token);
  await page.goto("/post/new");
  await page.getByRole("checkbox", { name: /^완성 룩 1 고르기$/ }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByText("계정 공개 범위가 「나만 보기」라 이 게시물은 나만 볼 수 있어요")).toBeVisible();
  await shot(page, "D18-1-minor-compose");
  // E 의 댓글 시트
  await openPost(page, suede.postId);
  await page.getByRole("button", { name: /^댓글 \d+$/ }).click();
  await expect(page.getByText("댓글은 계정 공개 범위가 「전체 공개」일 때 남길 수 있어요")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "댓글 달기" })).toHaveCount(0);
  await shot(page, "D18-2-minor-comment");

  // 다른 계정에게 E 게시물은 닫혀 있다.
  const viewer = await person(page.request, "보는이", "public");
  await setSession(page, viewer.token);
  await page.goto(`/post/${ePost.postId}`);
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  for (const tab of ["recommended", "following"]) {
    const feed = await call<{ posts: { postId: string }[] }>(page.request, viewer.token, "GET", `/v1/feed?tab=${tab}`);
    expect(feed.posts.map((row) => row.postId)).not.toContain(ePost.postId);
  }
  await shot(page, "D18-3-minor-closed");

  // 팔로워만 게시물은 팔로우하지 않은 C 에게 없고, 팔로우하면 보인다.
  await setSession(page, c.token);
  await page.goto(`/post/${followersOnly.postId}`);
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await call(page.request, c.token, "PUT", `/v1/users/${b.userId}/follow`);
  await openPost(page, followersOnly.postId);
  await expect(page.getByRole("heading", { name: followersOnly.title, level: 2 })).toBeVisible();
  await shot(page, "D18-4-followers-open");
});

test("D16: 게시물 신고, 바로 숨김, 숨기기, 차단", async ({ page }) => {
  test.setTimeout(180_000);
  const { b, c, coat, suede, toHide, cPost } = world;
  const a = await signInAsA(page, [b.userId]);
  const report = page.getByRole("dialog", { name: "신고하기" });
  const sendReport = async (reason: string) => {
    await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
    await page.getByRole("button", { name: "이 게시물 신고하기" }).click();
    await report.getByRole("radio", { name: reason }).click();
    await report.getByRole("button", { name: "신고 보내기" }).click();
  };

  await openPost(page, suede.postId);
  await sendReport("기타");
  await expect(toast(page)).toHaveText("신고를 보냈어요. 사람이 확인해요");
  await sendReport("기타");
  await expect(toast(page)).toHaveText("이미 신고한 게시물이에요");
  await expect(report).toHaveCount(0);
  await shot(page, "D16-1-reported");

  // 아동 안전 사유는 바로 닫힌다. 다른 계정 C 의 피드에서도 빠진다.
  await openPost(page, coat.postId);
  await sendReport("아동 안전이 걱정돼요");
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  await shot(page, "D16-2-hidden-by-report");
  const cFeed = await call<{ posts: { postId: string }[] }>(page.request, c.token, "GET", "/v1/feed?tab=recommended");
  expect(cFeed.posts.map((row) => row.postId)).not.toContain(coat.postId);

  // 「이 게시물 숨기기」
  await openPost(page, toHide.postId);
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 게시물 숨기기" }).click();
  await expect(toast(page)).toHaveText("게시물을 숨겼어요");
  await openHomeFeed(page, "팔로잉");
  await expect(card(page, toHide.title)).toHaveCount(0);

  // 「이 사용자 차단」 뒤 B 의 게시물과 댓글이 빠진다.
  await openPost(page, suede.postId);
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toContainText("차단했어요");
  await openHomeFeed(page);
  await expect(page.getByRole("button", { name: `${b.name} 프로필 보기` })).toHaveCount(0);
  const aFeed = await call<{ posts: { author: { userId: string } }[] }>(
    page.request,
    a.token,
    "GET",
    "/v1/feed?tab=recommended",
  );
  expect(aFeed.posts.filter((row) => row.author.userId === b.userId)).toEqual([]);
  await openPost(page, cPost.postId);
  await page.getByRole("button", { name: /^댓글 \d+$/ }).click();
  await expect(page.getByText("리아가 남긴 댓글")).toHaveCount(0);
  await shot(page, "D16-3-blocked");
});
