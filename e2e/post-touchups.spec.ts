import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 게시물, 댓글, 탐색 손보기. 남의 입은 옷 시트의 기본 제공 옷 상세 열기, 댓글 시트의 내 이름 원과 작성자 좋아요 표시,
// 룩북 크게 보기 「게시물 보기」, 「추천」 좋아요 순, 차단한 사이의 댓글 숨김.
// 기대값은 plan_W4C DoD D8~D14(리뷰 반영의 고친 문장 포함)와 와이어프레임 v34 「댓글 시트」, 「사진 속 옷 정보」,
// 룩 크게 보기 단추 줄, 「탐색 추천」 에서 가져온다. 남의 계정과 게시물은 앱과 같은 API 로 만들고 A 는 앱 화면으로 본다.

const EVIDENCE = "docs/plans/evidence/W4C";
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
const COAT = [sample("w21", "그레이 더블 울 하프코트", "outer"), sample("w24", "블랙 단추 스트랩 롱부츠", "shoes"), DIRECT];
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

interface Look {
  lookId: string;
  resultId: string;
}

/** 가짜 공급사로 결과를 만들고 그 입은 옷으로 「모든 룩」 에 저장한다 */
async function look(request: APIRequestContext, token: string, worn: object[]): Promise<Look> {
  const { currentVersion } = await call<{ currentVersion: number }>(
    request,
    token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  const { jobId } = await call<{ jobId: string }>(request, token, "POST", "/v1/generation-jobs", {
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
    .poll(async () => (await call<{ status: string }>(request, token, "GET", `/v1/generation-jobs/${jobId}`)).status, {
      timeout: 20_000,
    })
    .toBe("succeeded");
  const { resultId } = await call<{ resultId: string }>(request, token, "GET", `/v1/generation-jobs/${jobId}`);
  const { lookId } = await call<{ lookId: string }>(request, token, "POST", `/v1/generation-jobs/${jobId}/keep`, {
    wornItems: worn,
  });
  return { lookId, resultId };
}

async function post(request: APIRequestContext, token: string, lookId: string, body: string) {
  const { postId } = await call<{ postId: string }>(request, token, "POST", "/v1/posts", {
    lookId,
    body,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return { postId, title: body };
}

const comment = (request: APIRequestContext, who: Person, postId: string, body: string) =>
  call<{ commentId: string }>(request, who.token, "POST", `/v1/posts/${postId}/comments`, { body });

/** 룩북 하나를 만들어 룩을 넣는다. 넣은 줄의 룩 ID 를 돌려준다 */
async function lookbook(request: APIRequestContext, token: string, title: string, lookIds: string[]) {
  const { id } = await call<{ id: string }>(request, token, "POST", "/v1/lookbooks", { title });
  const rows: string[] = [];
  for (const lookId of lookIds) {
    const copy = await call<{ lookId: string }>(request, token, "POST", `/v1/looks/${lookId}/copy`, { lookbookId: id });
    rows.push(copy.lookId);
  }
  return { id, rows };
}

interface World {
  b: Person;
  c: Person;
  bLook: Look;
  bPost: { postId: string; title: string };
}
let world: World;

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "손보기리아");
  const c = await person(request, "손보기채원");
  // B 의 견본 옷 둘과 직접 등록한 옷 하나를 입은 룩. 게시물, 공개 룩북, 대표 룩에 모두 쓴다.
  const bLook = await look(request, b.token, COAT);
  const bPost = await post(request, b.token, bLook.lookId, `손보기 코트 ${crypto.randomUUID().slice(0, 4)}`);
  const book = await lookbook(request, b.token, "겨울 출근", [bLook.lookId]);
  await call(request, b.token, "PUT", `/v1/lookbooks/${book.id}/visibility`, { visibility: "public" });
  await call(request, b.token, "PUT", "/v1/featured-looks", { resultIds: [bLook.resultId] });
  await request.dispose();
  world = { b, c, bLook, bPost };
});

/**
 * A 로 로그인한다. 서버 닉네임은 기기 프로필 이름(온보딩의 「은홍2-…」)과 같은 첫 글자로 둔다.
 * 시험마다 새 A 다.
 */
async function signInAsA(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 20);
  const name = uniqueNickname();
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

async function openPost(page: Page, postId: string) {
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
}

const commentsButton = (page: Page) => page.getByTestId("post-detail").getByRole("button", { name: /^댓글 \d+$/ });

/** 열린 입은 옷 시트의 견본 옷 줄은 「›」 와 함께 기본 제공 옷 상세를 열고, 직접 등록한 옷 줄은 열리지 않는다 */
async function checkWornSheetOpens(page: Page, dialogName: RegExp | string, evidence: string) {
  const sheet = page.getByRole("dialog", { name: dialogName });
  await expect(sheet).toBeVisible();
  const coat = sheet.getByRole("button", { name: "그레이 더블 울 하프코트 상세 보기" });
  await expect(coat).toBeVisible();
  await expect(coat.getByText("›", { exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "블랙 단추 스트랩 롱부츠 상세 보기" }).getByText("›")).toBeVisible();
  // 직접 등록한 옷 줄은 단추가 아니고 「›」 도 없다.
  await expect(sheet.getByRole("button", { name: "직접 넣은 가죽 가방 상세 보기" })).toHaveCount(0);
  await expect(sheet.getByText("›", { exact: true })).toHaveCount(2);
  await shot(page, evidence);
  const before = page.url();
  await sheet.getByText("직접 넣은 가죽 가방").click();
  await expect(sheet).toBeVisible();
  expect(page.url()).toBe(before);
  await coat.click();
  await expect(page).toHaveURL(/\/garment\/sample\/w21$/);
  await expect(
    page.getByTestId("sample-garment").getByRole("heading", { name: "그레이 더블 울 하프코트", level: 1 }),
  ).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog", { name: dialogName })).toBeVisible();
}

test("D8: 남의 게시물, 대표 룩, 프로필 룩북의 입은 옷 시트에서 견본 옷 줄을 누르면 기본 제공 옷 상세가 열린다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInAsA(page);
  const { b, bPost } = world;

  await openPost(page, bPost.postId);
  await page.getByTestId("post-detail").getByRole("button", { name: "옷 정보 3 보기" }).click();
  await checkWornSheetOpens(page, "이 사진의 옷 3", "D8-1-post-worn-sheet");
  await shot(page, "D8-2-back-to-sheet");

  await page.goto(`/user/${b.userId}/featured?i=0`);
  await expect(page.getByTestId("featured-viewer")).toBeVisible();
  await page.getByTestId("featured-viewer").getByRole("button", { name: "입은 옷 3벌 보기" }).click();
  await checkWornSheetOpens(page, "입은 옷 3벌", "D8-3-featured-worn-sheet");

  await page.goto(`/user/${b.userId}`);
  await expect(page.getByTestId("user-profile")).toBeVisible();
  await page.getByRole("tab", { name: "룩북" }).click();
  const card = page.getByTestId("profile-book-card").first();
  await expect(card).toContainText("겨울 출근");
  await card.getByRole("button", { name: /입은 옷 보기$/ }).first().click();
  await checkWornSheetOpens(page, "입은 옷 3벌", "D8-4-profile-book-worn-sheet");
});

test("D9, D10: 댓글 시트 입력 칸 왼쪽에 내 이름 원이 있고, 작성자가 좋아요를 누른 남의 댓글에만 작성자 표시가 붙는다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { b, c, bPost } = world;
  const cComment = await comment(page.request, c, bPost.postId, "코트 색이 예뻐요");
  const bComment = await comment(page.request, b, bPost.postId, "고마워요");
  await call(page.request, b.token, "PUT", `/v1/comments/${cComment.commentId}/like`);
  await call(page.request, b.token, "PUT", `/v1/comments/${bComment.commentId}/like`);
  await signInAsA(page);

  await openPost(page, bPost.postId);
  await commentsButton(page).click();
  const sheet = page.getByRole("dialog", { name: /^댓글 \d+$/ });
  await expect(sheet).toBeVisible();
  // D9: 입력 줄은 내 이름 첫 글자 원(28), 「댓글 달기」, 「보내기」 순이다.
  const avatar = sheet.getByTestId("comment-my-avatar");
  await expect(avatar).toHaveText("은");
  const input = sheet.getByRole("textbox", { name: "댓글 달기" });
  const avatarBox = await avatar.boundingBox();
  const inputBox = await input.boundingBox();
  expect(avatarBox && inputBox && avatarBox.x + avatarBox.width <= inputBox.x).toBe(true);
  expect(Math.round(avatarBox?.width ?? 0)).toBe(28);

  // D10: C 줄에는 B 의 원, 이름, 하트가 붙고 B 자신의 줄에는 없다.
  const rows = sheet.getByTestId("comment-row");
  const cRow = rows.filter({ hasText: "코트 색이 예뻐요" });
  const bRow = rows.filter({ hasText: "고마워요" });
  const mark = cRow.getByRole("img", { name: `${b.name}님이 좋아한 댓글` });
  await expect(mark).toBeVisible();
  await expect(mark).toContainText(b.name);
  await expect(bRow.getByTestId("comment-author-liked")).toHaveCount(0);
  await expect(bRow.getByText("작성자", { exact: true })).toBeVisible();
  await shot(page, "D9-D10-comment-sheet");

  // 작성자가 좋아요를 끄면 다시 열 때 표시가 사라진다.
  await call(page.request, b.token, "DELETE", `/v1/comments/${cComment.commentId}/like`);
  await sheet.getByRole("button", { name: "닫기" }).last().click();
  await commentsButton(page).click();
  await expect(page.getByRole("dialog", { name: /^댓글 \d+$/ }).getByTestId("comment-row").first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: /^댓글 \d+$/ }).getByTestId("comment-author-liked")).toHaveCount(0);
});

test("D11: 룩북 크게 보기에서 게시물로 올린 룩에만 「게시물 보기」 가 있고, 올리고 돌아오면 생긴다", async ({ page }) => {
  test.setTimeout(180_000);
  const a = await signInAsA(page);
  const posted = await look(page.request, a.token, KNIT);
  const notYet = await look(page.request, a.token, KNIT);
  const book = await lookbook(page.request, a.token, "올린 룩", [posted.lookId, notYet.lookId]);
  const aPost = await post(page.request, a.token, posted.lookId, "올린 룩 하나");

  await page.goto(`/lookbook/${book.id}?look=${book.rows[0]}`);
  const viewPost = page.getByRole("button", { name: "게시물 보기", exact: true });
  await expect(viewPost).toBeVisible();
  await shot(page, "D11-1-view-post-button");
  await viewPost.click();
  await expect(page).toHaveURL(new RegExp(`/post/${aPost.postId}$`));
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).first().click();
  await expect(viewPost).toBeVisible();

  // 룩북은 최근에 넣은 룩이 앞이다. 앞 쪽의 둘째 룩은 아직 올리지 않아 단추가 없다.
  await expect(page.getByText("2 / 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "이전 룩" }).click();
  await expect(page.getByText("1 / 2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "룩북에 추가" })).toBeVisible();
  await expect(viewPost).toHaveCount(0);
  await shot(page, "D11-2-not-posted");

  // 그 룩으로 게시물을 올리고 목록 보기에서 돌아오면 단추가 생긴다.
  const second = await post(page.request, a.token, notYet.lookId, "둘째 룩");
  await page.getByRole("button", { name: "목록 보기" }).click();
  await expect(page).toHaveURL(/\/lookbook-grid\//);
  await page.getByRole("button", { name: "뒤로" }).first().click();
  await expect(viewPost).toBeVisible();
  await viewPost.click();
  await expect(page).toHaveURL(new RegExp(`/post/${second.postId}$`));
});

test("D12: 1차 출시 범위에서는 「게시물 보기」 가 없고 by-result 를 부르지 않는다. 내 룩북 입은 옷 시트에 「›」 가 없다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await pinReleaseScope(page, "first");
  const a = await signInAsA(page);
  const posted = await look(page.request, a.token, COAT);
  const book = await lookbook(page.request, a.token, "첫 출시", [posted.lookId]);
  await post(page.request, a.token, posted.lookId, "1차 범위 게시물");
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/me/posts/by-result")) asked.push(request.url());
  });

  await page.goto(`/lookbook/${book.id}?look=${book.rows[0]}`);
  await expect(page.getByRole("button", { name: "룩북에 추가" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("button", { name: "게시물 보기", exact: true })).toHaveCount(0);
  expect(asked).toEqual([]);
  await page.getByRole("button", { name: /^입은 옷 \d벌 보기$/ }).click();
  const sheet = page.getByRole("dialog", { name: /^입은 옷 \d벌$/ });
  await expect(sheet.getByRole("button", { name: "그레이 더블 울 하프코트 상세 보기" })).toBeVisible();
  await expect(sheet.getByText("›", { exact: true })).toHaveCount(0);
  await shot(page, "D12-1-first-scope-worn-sheet");
});

test("D13: 「추천」 에서 좋아요 3개 받은 게시물이 좋아요 1개 받은 더 최근 게시물보다 앞이다", async ({
  page,
  playwright,
}) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext();
  const f = await person(request, "손보기인기");
  const fLook = await look(request, f.token, KNIT);
  const popular = await post(request, f.token, fLook.lookId, `좋아요 셋 ${crypto.randomUUID().slice(0, 4)}`);
  const recent = await post(request, f.token, fLook.lookId, `좋아요 하나 ${crypto.randomUUID().slice(0, 4)}`);
  const fans = [await person(request, "손보기팬하나"), await person(request, "손보기팬둘"), await person(request, "손보기팬셋")];
  for (const fan of fans) await call(request, fan.token, "PUT", `/v1/posts/${popular.postId}/like`);
  await call(request, fans[0]?.token ?? "", "PUT", `/v1/posts/${recent.postId}/like`);
  await request.dispose();
  const a = await signInAsA(page);

  // 같은 DB 에 앞선 실행의 게시물이 쌓여도 흔들리지 않게 순서는 「추천」 전체 쪽에서 본다.
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const body: { posts: { postId: string }[]; nextCursor: string | null } = await call(
      page.request,
      a.token,
      "GET",
      `/v1/explore/recommended${cursor ? `?cursor=${cursor}` : ""}`,
    );
    ids.push(...body.posts.map((row) => row.postId));
    cursor = body.nextCursor;
  } while (cursor);
  expect(ids).toContain(popular.postId);
  expect(ids.indexOf(popular.postId)).toBeLessThan(ids.indexOf(recent.postId));

  // 화면: 「추천」 을 내려 두 카드가 받아진 뒤 화면 순서도 같다.
  await page.goto("/home");
  await page.getByRole("tab", { name: "탐색", exact: true }).click();
  const recommended = page.getByTestId("explore-recommended");
  const popularCard = recommended.getByRole("button", { name: `${popular.title} 게시물 보기` });
  const recentCard = recommended.getByRole("button", { name: `${recent.title} 게시물 보기` });
  await page.mouse.move(195, 600);
  await expect
    .poll(
      async () => {
        if ((await popularCard.count()) > 0 && (await recentCard.count()) > 0) return true;
        await page.mouse.wheel(0, 3000);
        return false;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  const order: (string | null)[] = [];
  for (const node of await recommended.getByRole("button", { name: / 게시물 보기$/ }).all()) {
    order.push(await node.getAttribute("aria-label"));
  }
  expect(order.indexOf(`${popular.title} 게시물 보기`)).toBeLessThan(order.indexOf(`${recent.title} 게시물 보기`));
  await popularCard.scrollIntoViewIfNeeded();
  await shot(page, "D13-1-recommended-likes-order");
});

test("D14: A 가 B 를 차단하면 C 에게도 B 의 댓글이 사라지고, 차단을 풀어도 돌아오지 않는다", async ({ page }) => {
  test.setTimeout(180_000);
  const { c } = world;
  const a = await signInAsA(page);
  const b = await person(page.request, "손보기차단");
  const aLook = await look(page.request, a.token, KNIT);
  const aPost = await post(page.request, a.token, aLook.lookId, "차단 전 게시물");
  await comment(page.request, b, aPost.postId, "차단될 사람의 댓글");
  await comment(page.request, c, aPost.postId, "남는 댓글");

  // C 로 먼저 보면 두 줄이다.
  await setSession(page, c.token);
  await openPost(page, aPost.postId);
  await expect(commentsButton(page)).toHaveAccessibleName("댓글 2");
  await setSession(page, a.token);

  await page.goto(`/user/${b.userId}`);
  await expect(page.getByTestId("user-profile")).toBeVisible();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toHaveText("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");

  const seenByC = async (evidence: string) => {
    await setSession(page, c.token);
    await openPost(page, aPost.postId);
    await commentsButton(page).click();
    const sheet = page.getByRole("dialog", { name: "댓글 1" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("남는 댓글")).toBeVisible();
    await expect(sheet.getByText("차단될 사람의 댓글")).toHaveCount(0);
    await shot(page, evidence);
  };
  await seenByC("D14-1-blocked-c-view");

  await setSession(page, a.token);
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: /^차단 목록/ }).click();
  await page.getByRole("button", { name: `${b.name} 차단 해제` }).click();
  await expect(toast(page)).toHaveText("차단을 해제했어요");
  await seenByC("D14-2-unblocked-c-view");
});
