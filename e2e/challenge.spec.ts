import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, keepResult, makeResult, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 이번 주 챌린지 카드, 무대 「챌린지」, 「참여하기」, 코디 무대 칩, 결과 화면 「챌린지에 올리기」, 「글 쓰기」 챌린지 줄.
// 기대값은 plan_T23 DoD D8~D15(리뷰 반영의 고친 문장)와 와이어프레임 v34 2차 출시 홈(무대, 챌린지 카드),
// 룩북 저장 시트의 챌린지 줄, 코디 무대 칩에서 가져온다. e2e DB 에는 이번 주 「가을 레이어드」 견본 챌린지가 있다.
// 같은 DB 를 다른 시험도 쓰므로 실제 서버 수는 「앞보다 1 오른다」 처럼 견주고, 정확한 꼴은 응답을 가로채 본다.
// 참여 상태는 앱 실행 동안만 남아, 참여한 뒤에는 page.goto 대신 탭과 단추로 옮겨 간다.

const EVIDENCE = "docs/plans/evidence/T23";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");
const TITLE = "가을 레이어드";
const COAT = "그레이 더블 울 하프코트";

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

interface Person {
  token: string;
  userId: string;
  name: string;
  /** 게시물에 다시 쓰는 저장한 룩. 처음 올릴 때 만든다 */
  lookId?: string;
}

interface Current {
  challengeId: string;
  title: string;
  weekStart: string;
  joinedCount: number;
  posts: { postId: string; imageUrl: string }[];
}

const sample = (key: string, name: string, category: string) => ({ id: `s:${key}`, name, category, closet: null });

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

/** 가짜 공급사로 결과를 만들어 「모든 룩」 에 저장한다 */
async function look(request: APIRequestContext, who: Person): Promise<string> {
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
    wornItems: [sample("w05", "아이보리 니트", "top")],
  });
  return lookId;
}

const current = async (request: APIRequestContext, who: { token: string }) =>
  (await call<{ challenge: Current | null }>(request, who.token, "GET", "/v1/challenges/current")).challenge;

/** 게시물을 올린다. challenge 가 참이면 이번 주 챌린지 꼬리표를 단다 */
async function post(
  request: APIRequestContext,
  who: Person,
  body: string,
  options: { challenge?: boolean; visibility?: string } = {},
): Promise<string> {
  who.lookId ??= await look(request, who);
  const lookId = who.lookId;
  const challengeId = options.challenge ? (await current(request, who))?.challengeId : undefined;
  if (options.challenge) expect(challengeId).toBeTruthy();
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body,
    tags: [],
    sponsored: false,
    visibility: options.visibility ?? "public",
    clientRequestId: crypto.randomUUID(),
    challengeId: challengeId ?? null,
  });
  return postId;
}

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

/** 앱 화면으로 보는 새 계정. 닉네임과 「전체 공개」 를 넣는다 */
async function signIn(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 4);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

const feedTab = (page: Page, name: "추천" | "팔로잉") => page.getByRole("button", { name, exact: true });
const stageButton = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const challengeCard = (page: Page) => page.getByTestId("challenge-card");
const photo = (page: Page, postId: string) => page.getByTestId(`challenge-photo-${postId}`);

/** 홈을 열어 피드 탭이 그려질 때까지 기다린다 */
async function openHome(page: Page) {
  await page.goto("/home");
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(page.getByTestId("home-feed-recommended")).toBeVisible();
}

/** 홈 피드의 챌린지 카드까지 내린다 */
async function scrollToCard(page: Page) {
  await expect(challengeCard(page)).toHaveCount(1);
  await challengeCard(page).scrollIntoViewIfNeeded();
  await expect(challengeCard(page)).toBeVisible();
}

/** 무대 왼쪽 열 단추 이름을 위에서 아래 차례로 */
async function stageLeftLabels(page: Page): Promise<string[]> {
  const names = ["트윈 바꾸기", "오늘 추천", "챌린지", "룩북"];
  const rows: { name: string; y: number }[] = [];
  for (const name of names) {
    const button = stageButton(page, name);
    if ((await button.count()) === 0) continue;
    const box = await button.first().boundingBox();
    if (box) rows.push({ name, y: box.y });
  }
  return rows.sort((a, b) => a.y - b.y).map((row) => row.name);
}

/** 하단 탭으로 홈에 돌아가고 무대 「챌린지」 를 누른다(참여 상태가 남는 길) */
async function joinFromStage(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await expect(stageButton(page, "챌린지")).toBeVisible();
  await stageButton(page, "챌린지").click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
}

/** 홈 「+」 로 게시물 올리기를 열고 첫 룩을 골라 「글 쓰기」 로 간다 */
async function openWriteFromHome(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  // 시트를 올려야 「+」 가 보인다.
  await feedTab(page, "추천").click();
  await page.getByRole("button", { name: "게시물 올리기", exact: true }).last().click();
  await page.getByRole("checkbox", { name: /^완성 룩 1 고르기$/ }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByTestId("compose-write")).toBeVisible();
}

const optIn = (page: Page) => page.getByRole("checkbox", { name: `「${TITLE}」 챌린지에 올리기` });

interface World {
  b: Person;
  c: Person;
}
let world: World;
const tag = crypto.randomUUID().slice(0, 4);

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "리아", "public");
  const c = await person(request, "채원", "public");
  // 「추천」 에 카드가 다섯 이상이 되도록 B 가 꼬리표 없는 게시물을 다섯 올린다.
  for (let i = 0; i < 5; i += 1) await post(request, b, `챌린지 시험 데일리 ${tag} ${i + 1}`);
  // 카드에 사진이 보이도록 B, C 가 꼬리표 게시물을 하나씩 올린다.
  await post(request, b, `가을 레이어드 리아 ${tag}`, { challenge: true });
  await post(request, c, `가을 레이어드 채원 ${tag}`, { challenge: true });
  await request.dispose();
  world = { b, c };
});

test("D8: 1차 출시 범위, feed_posts 꺼짐, 이번 주 챌린지 없음에는 무대 「챌린지」, 카드, 「글 쓰기」 줄이 없다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await pinReleaseScope(page, "first");
  const a = await signIn(page);
  await keepResult(page, a.token, await makeResult(page, a.token, { key: "w21", name: COAT, category: "outer" }), {
    key: "w21",
    name: COAT,
    category: "outer",
  });
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  expect(await stageLeftLabels(page)).toEqual(["트윈 바꾸기", "오늘 추천", "룩북"]);
  await expect(challengeCard(page)).toHaveCount(0);
  await shot(page, "D8-1-first-scope");

  await page.unroute("**/v1/feature-switches");
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      json: { switches: body.switches.map((row) => (row.key === "feed_posts" ? { ...row, enabled: false } : row)) },
    });
  });
  await page.goto("/home");
  await expect(page.getByRole("button", { name: "최근 저장한 룩" })).toBeVisible();
  expect(await stageLeftLabels(page)).toEqual(["트윈 바꾸기", "오늘 추천", "룩북"]);
  await expect(challengeCard(page)).toHaveCount(0);
  await shot(page, "D8-2-switch-off");

  // 2차 범위에서 실제 챌린지로 참여한 뒤, 이번 주 챌린지가 없다는 응답으로 바꾼다.
  await page.unroute("**/v1/feature-switches");
  await pinReleaseScope(page, "second");
  await openHome(page);
  await joinFromStage(page);
  await page.route("**/v1/challenges/current", (route) => route.fulfill({ json: { challenge: null } }));
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tab", { name: "홈" }).click();
  await expect(feedTab(page, "추천")).toBeVisible();
  await expect(stageButton(page, "챌린지")).toHaveCount(0);
  expect(await stageLeftLabels(page)).toEqual(["트윈 바꾸기", "오늘 추천", "룩북"]);
  await expect(challengeCard(page)).toHaveCount(0);
  await openWriteFromHome(page);
  await expect(optIn(page)).toHaveCount(0);
  await shot(page, "D8-3-no-challenge");
});

test("D9, D10: 2차 범위 무대 왼쪽 열과 넷째 카드 뒤 챌린지 카드, 참여 수와 사진, 「팔로잉」", async ({ page }) => {
  test.setTimeout(180_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  await call(page.request, a.token, "PUT", `/v1/users/${world.b.userId}/follow`);
  await openHome(page);
  expect(await stageLeftLabels(page)).toEqual(["트윈 바꾸기", "오늘 추천", "챌린지", "룩북"]);
  await shot(page, "D9-1-stage");

  // 넷째 카드 다음, 다섯째 카드 앞에 두 칸 폭으로 놓인다.
  const feed = page.getByTestId("home-feed-recommended");
  await scrollToCard(page);
  const cards = feed.getByTestId("feed-card");
  expect(await cards.count()).toBeGreaterThanOrEqual(5);
  const [fourth, fifth, box, sheet] = await Promise.all([
    cards.nth(3).boundingBox(),
    cards.nth(4).boundingBox(),
    challengeCard(page).boundingBox(),
    feed.boundingBox(),
  ]);
  expect(box && fourth && fifth && sheet).toBeTruthy();
  if (box && fourth && fifth && sheet) {
    expect(box.y).toBeGreaterThan(fourth.y + fourth.height - 1);
    expect(box.y + box.height).toBeLessThan(fifth.y + 1);
    expect(box.width).toBeGreaterThan(sheet.width - 40);
  }
  const before = await current(page.request, a);
  expect(before?.title).toBe(TITLE);
  const card = challengeCard(page);
  await expect(card.getByText(`이번 주 챌린지: ${TITLE}`)).toBeVisible();
  await expect(card.getByRole("button", { name: "참여하기" })).toBeVisible();
  await expect(card.getByText(`${before?.joinedCount.toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  for (const row of before?.posts ?? []) await expect(photo(page, row.postId)).toBeVisible();

  // 다른 계정이 꼬리표 게시물을 올리면 참여 수가 1 오르고 첫 사진이 그 게시물이다.
  const newcomer = await person(page.request, "새참여", "public");
  const newPost = await post(page.request, newcomer, `가을 레이어드 새참여 ${tag}`, { challenge: true });
  await openHome(page);
  await scrollToCard(page);
  const after = await current(page.request, a);
  expect(after?.joinedCount).toBe((before?.joinedCount ?? 0) + 1);
  expect(after?.posts[0]?.postId).toBe(newPost);
  await expect(card.getByText(`${after?.joinedCount.toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  const firstPhoto = card.locator('[data-testid^="challenge-photo-"]').first();
  await expect(firstPhoto).toHaveAttribute("data-testid", `challenge-photo-${newPost}`);

  // 꼴 비교: 사진 셋과 2,316명(응답 가로채기)
  await page.route("**/v1/challenges/current", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { challenge: Current };
    await route.fulfill({ json: { challenge: { ...body.challenge, joinedCount: 2316 } } });
  });
  await openHome(page);
  await scrollToCard(page);
  await expect(card.getByText("2,316명이 입어봤어요")).toBeVisible();
  await expect(card.locator('[data-testid^="challenge-photo-"]')).toHaveCount(3);
  await page.mouse.wheel(0, -120);
  await shot(page, "D10-1-card");

  await page.unroute("**/v1/challenges/current");
  await page.route("**/v1/challenges/current", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { challenge: Current };
    await route.fulfill({ json: { challenge: { ...body.challenge, joinedCount: 0, posts: [] } } });
  });
  await openHome(page);
  await scrollToCard(page);
  await expect(card.getByText("아직 참여한 사람이 없어요")).toBeVisible();
  await expect(card.locator('[data-testid^="challenge-photo-"]')).toHaveCount(0);
  await shot(page, "D10-2-card-empty");
  await page.unroute("**/v1/challenges/current");

  // 「팔로잉」 탭에도 같은 카드가 있다.
  await openHome(page);
  await feedTab(page, "팔로잉").click();
  await expect(page.getByTestId("home-feed-following")).toBeVisible();
  await scrollToCard(page);
  await expect(card.getByText(`이번 주 챌린지: ${TITLE}`)).toBeVisible();
  await shot(page, "D10-3-following");
});

test("D11: 「참여하기」 와 무대 「챌린지」 는 코디 무대 「옷 비우기」 아래에 칩을 붙이고, 참여하지 않으면 칩이 없다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  await openHome(page);
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
  await expect(page.getByTestId("challenge-chip")).toHaveCount(0);

  await page.getByRole("tab", { name: "홈" }).click();
  await scrollToCard(page);
  await challengeCard(page).getByRole("button", { name: "참여하기" }).click();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
  const chip = page.getByTestId("challenge-chip");
  await expect(chip).toHaveText(TITLE);
  const [clear, chipBox] = await Promise.all([
    page.getByRole("button", { name: "옷 비우기" }).boundingBox(),
    chip.boundingBox(),
  ]);
  expect(clear && chipBox).toBeTruthy();
  if (clear && chipBox) {
    expect(chipBox.y).toBeGreaterThan(clear.y + clear.height - 1);
    expect(Math.abs(chipBox.x - clear.x)).toBeLessThan(4);
  }
  await shot(page, "D11-1-coordi-chip");

  // 홈으로 돌아가 무대 「챌린지」 를 눌러도 같다.
  await joinFromStage(page);
  await expect(page.getByTestId("challenge-chip")).toHaveText(TITLE);

  // 앱을 켜 둔 채 주가 바뀌어 서버의 이번 주 챌린지가 다른 챌린지가 되면, 피팅룸에 다시 들어올 때 칩이 사라진다.
  const live = await current(page.request, a);
  expect(live).not.toBeNull();
  const nextWeek = "/v1/challenges/current";
  await page.route(`**${nextWeek}`, (route) =>
    route.fulfill({
      json: { challenge: { ...live, challengeId: crypto.randomUUID(), title: "다음 주 챌린지", joinedCount: 0, posts: [] } },
    }),
  );
  await page.getByRole("tab", { name: "홈" }).click();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
  await expect(page.getByTestId("challenge-chip")).toHaveCount(0);
  await page.unroute(`**${nextWeek}`);

  // 다시 참여한 뒤 운영자가 그 주 챌린지를 내려 서버에 이번 주 챌린지가 없어져도 칩이 사라진다.
  // 홈이 실제 서버의 챌린지를 다시 읽은 뒤 무대 「챌린지」 를 누른다.
  const reread = page.waitForResponse((response) => response.url().endsWith(nextWeek));
  await page.getByRole("tab", { name: "홈" }).click();
  await reread;
  await joinFromStage(page);
  await expect(page.getByTestId("challenge-chip")).toHaveText(TITLE);
  await page.route(`**${nextWeek}`, (route) => route.fulfill({ json: { challenge: null } }));
  await page.getByRole("tab", { name: "홈" }).click();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
  await expect(page.getByTestId("challenge-chip")).toHaveCount(0);
  await shot(page, "D11-2-chip-gone-after-remove");
});

test("D12: 참여한 채 「이대로 입히기」 결과를 저장하면 「챌린지에 올리기」 로 켜진 줄의 「글 쓰기」 가 열리고, 올리면 수가 오르고 칩이 사라진다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  await openHome(page);
  await joinFromStage(page);
  // 무대 옷을 비우고 코트 한 벌을 입힌다.
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(toast(page)).toContainText("옷을 모두 비웠어요");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page.getByRole("list", { name: "옷 목록" }).getByRole("button", { name: COAT, exact: true }).click();
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  const make = page.getByRole("dialog", { name: "완성 룩 만들기" });
  await expect(make).toBeVisible();
  await make.getByRole("button", { name: /만들기$/ }).last().click();
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({ timeout: 30_000 });

  const before = (await current(page.request, a))?.joinedCount ?? -1;
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(toast(page)).toContainText("모든 룩에 저장했어요");
  const action = toast(page).getByRole("button", { name: "챌린지에 올리기" });
  await expect(action).toBeVisible();
  await expect(toast(page).getByRole("button", { name: "룩북에서 보기" })).toHaveCount(0);
  await shot(page, "D12-1-save-toast");
  await action.click();

  await expect(page.getByRole("checkbox", { name: /^완성 룩 \d+ 고르기$/, checked: true })).toHaveCount(1);
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByTestId("compose-write")).toBeVisible();
  await expect(optIn(page)).toBeChecked();
  // 공개 범위 칩 바로 아래다.
  const [chips, row] = await Promise.all([
    page.getByRole("radiogroup", { name: "공개 범위" }).boundingBox(),
    optIn(page).boundingBox(),
  ]);
  expect(chips && row && row.y > chips.y + chips.height - 1 && row.y < chips.y + chips.height + 30).toBe(true);
  await shot(page, "D12-2-write-checked");
  await page.getByRole("button", { name: "올리기" }).click();
  await expect(toast(page)).toContainText("올렸어요");

  const after = await current(page.request, a);
  expect(after?.joinedCount).toBe(before + 1);
  const mine = await call<{ posts: { postId: string; author: { isMe: boolean } }[] }>(
    page.request,
    a.token,
    "GET",
    "/v1/feed?tab=recommended",
  );
  const myPost = mine.posts.find((row) => row.author.isMe)?.postId;
  expect(after?.posts[0]?.postId).toBe(myPost);
  await scrollToCard(page);
  await expect(challengeCard(page).getByText(`${after?.joinedCount.toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  await expect(challengeCard(page).locator('[data-testid^="challenge-photo-"]').first()).toHaveAttribute(
    "data-testid",
    `challenge-photo-${myPost}`,
  );
  await shot(page, "D12-3-card-after");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
  await expect(page.getByTestId("challenge-chip")).toHaveCount(0);
});

test("D13: 참여하지 않은 「글 쓰기」 에는 줄이 없고, 끈 채 올리면 수가 그대로이며, 끝난 챌린지는 줄을 지우고 알린다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  // 같은 룩 한 장으로 두 번 올린다. 시험 골드가 한 장 값이다.
  const wear = { key: "w21", name: COAT, category: "outer" };
  await keepResult(page, a.token, await makeResult(page, a.token, wear), wear);
  await openHome(page);
  await openWriteFromHome(page);
  await expect(optIn(page)).toHaveCount(0);
  await shot(page, "D13-1-write-no-row");
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("button", { name: "뒤로" }).click();

  // 참여한 뒤 줄을 끄고 올리면 수는 그대로다.
  await joinFromStage(page);
  const before = (await current(page.request, a))?.joinedCount ?? -1;
  await openWriteFromHome(page);
  await expect(optIn(page)).toBeChecked();
  await optIn(page).click();
  await expect(optIn(page)).not.toBeChecked();
  await page.getByRole("button", { name: "올리기" }).click();
  await expect(toast(page)).toContainText("올렸어요");
  expect((await current(page.request, a))?.joinedCount).toBe(before);

  // 다시 참여하고 서버가 「챌린지가 끝났다」 고 답하면 알림을 띄우고 줄을 지운다.
  await joinFromStage(page);
  await openWriteFromHome(page);
  await expect(optIn(page)).toBeChecked();
  await page.route("**/v1/posts", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { error: "challenge_closed" } })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "올리기" }).click();
  await expect(toast(page)).toHaveText("이번 주 챌린지가 끝났어요");
  await expect(optIn(page)).toHaveCount(0);
  await expect(page.getByTestId("compose-write")).toBeVisible();
  await shot(page, "D13-2-closed");
});

test("D14: 카드 사진에서 연 게시물의 숨기기, 차단, 신고 뒤 그 사진이 빠지고 수가 1 내린다", async ({ page }) => {
  test.setTimeout(240_000);
  const hideAuthor = await person(page.request, "숨길이", "public");
  const blockAuthor = await person(page.request, "막을이", "public");
  const reportAuthor = await person(page.request, "신고될이", "public");
  const toHide = await post(page.request, hideAuthor, `숨길 챌린지 ${tag}`, { challenge: true });
  const toBlock = await post(page.request, blockAuthor, `막을 챌린지 ${tag}`, { challenge: true });
  const toReport = await post(page.request, reportAuthor, `신고될 챌린지 ${tag}`, { challenge: true });
  const c = world.c;

  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  const report = page.getByRole("dialog", { name: "신고하기" });
  const more = () => page.getByRole("button", { name: "더 보기", exact: true }).first();

  const openFromCard = async (postId: string) => {
    await openHome(page);
    await scrollToCard(page);
    await photo(page, postId).click();
    await expect(page.getByTestId("post-detail")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/post/${postId}`));
  };

  // 「이 게시물 숨기기」
  const start = (await current(page.request, a))?.joinedCount ?? -1;
  await openFromCard(toHide);
  await more().click();
  await page.getByRole("button", { name: "이 게시물 숨기기" }).click();
  await expect(toast(page)).toHaveText("게시물을 숨겼어요");
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, toHide)).toHaveCount(0);
  await expect(challengeCard(page).getByText(`${(start - 1).toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  await shot(page, "D14-1-hidden");

  // 「이 사용자 차단」
  await openFromCard(toBlock);
  await more().click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toContainText("차단했어요");
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, toBlock)).toHaveCount(0);
  await expect(challengeCard(page).getByText(`${(start - 2).toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  await shot(page, "D14-2-blocked");

  // 「아동 안전이 걱정돼요」 신고는 바로 숨겨 다른 계정 C 의 카드에서도 빠진다.
  const cBefore = await current(page.request, c);
  expect(cBefore?.posts.map((row) => row.postId)).toContain(toReport);
  await openFromCard(toReport);
  await more().click();
  await page.getByRole("button", { name: "이 게시물 신고하기" }).click();
  await report.getByRole("radio", { name: "아동 안전이 걱정돼요" }).click();
  await report.getByRole("button", { name: "신고 보내기" }).click();
  await expect(page.getByText("볼 수 없는 게시물이에요")).toBeVisible();
  const cAfter = await current(page.request, c);
  expect(cAfter?.joinedCount).toBe((cBefore?.joinedCount ?? 0) - 1);
  expect(cAfter?.posts.map((row) => row.postId)).not.toContain(toReport);
  await setSession(page, c.token);
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, toReport)).toHaveCount(0);
  await expect(
    challengeCard(page).getByText(`${cAfter?.joinedCount.toLocaleString("en-US")}명이 입어봤어요`),
  ).toBeVisible();
  await shot(page, "D14-3-reported-c");
});

test("D15: 나만 보기 계정의 꼬리표 게시물은 수와 사진에 없고, 「팔로워만」 게시물은 팔로우한 뒤 보인다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await pinReleaseScope(page, "second");
  const a = await signIn(page);
  const viewer = await person(page.request, "팔로워", "public");
  const before = (await current(page.request, a))?.joinedCount ?? -1;

  // 19세 미만 기본값과 같은 「나만 보기」 계정 E
  const e = await person(page.request, "열여덟", "only_me");
  const ePost = await post(page.request, e, `열여덟 챌린지 ${tag}`, { challenge: true });
  expect((await current(page.request, a))?.joinedCount).toBe(before);
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, ePost)).toHaveCount(0);
  await expect(challengeCard(page).getByText(`${before.toLocaleString("en-US")}명이 입어봤어요`)).toBeVisible();
  await shot(page, "D15-1-minor");

  // 「팔로워만」 꼬리표 게시물
  const g = await person(page.request, "팔로워만", "public");
  const gPost = await post(page.request, g, `팔로워만 챌린지 ${tag}`, { challenge: true, visibility: "followers" });
  const unfollowed = await current(page.request, viewer);
  expect(unfollowed?.posts.map((row) => row.postId)).not.toContain(gPost);
  await setSession(page, viewer.token);
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, gPost)).toHaveCount(0);
  await call(page.request, viewer.token, "PUT", `/v1/users/${g.userId}/follow`);
  const followed = await current(page.request, viewer);
  expect(followed?.joinedCount).toBe((unfollowed?.joinedCount ?? 0) + 1);
  expect(followed?.posts[0]?.postId).toBe(gPost);
  await openHome(page);
  await scrollToCard(page);
  await expect(photo(page, gPost)).toBeVisible();
  await shot(page, "D15-2-followers");
});
