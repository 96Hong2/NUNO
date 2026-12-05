import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, keepResult, makeResult, signInWithGold, type SampleWear } from "./server-looks";
import { uniqueNickname } from "./signup";

// wave4 리뷰 손보기(W4F)의 화면 시험.
// 「담은 옷」 출처 닉네임을 닉네임 묶음 주소 한 번으로 받기, 읽은 좋아요 묶음이 걸러져도 다시 안 읽음이 되지 않기,
// 2차 알림 화면에서 두 목록 가운데 하나만 실패하면 받은 알림과 안내 줄을 보이기.
// 기대값은 plan_W4F DoD D2, D3, D6~D10 에서 가져온다. 남의 계정과 행동은 앱과 같은 API 로 만들고 판정은 앱 화면으로 한다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/W4F";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");
const COAT: SampleWear = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const MUSTANG: SampleWear = { key: "w25", name: "베이지 스웨이드 무스탕 자켓", category: "outer" };
const LOOK_READY = "완성 룩을 만들었어요. 눌러서 보기";
const PARTIAL = "일부 알림을 불러오지 못했어요";

interface Person {
  token: string;
  userId: string;
  name: string;
}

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

/** 앱을 거치지 않는 남의 계정. 닉네임, 전체 공개, 생성 동의, 시험용 골드를 넣는다 */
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

/** 앱 기기에 새 시험 계정으로 로그인하고 닉네임과 전체 공개를 넣는다 */
async function signInApp(page: Page, prefix: string): Promise<Person> {
  const token = await signInWithGold(page, 20);
  const name = uniqueNickname(prefix);
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

/** 완성 룩을 만들어 저장하고 게시물로 올린다. 올린 사람에게 완성 룩 알림 하나가 함께 생긴다 */
async function postOf(page: Page, who: Person, wear: SampleWear): Promise<string> {
  const lookId = await keepResult(page, who.token, await makeResult(page, who.token, wear), wear);
  const { postId } = await call<{ postId: string }>(page.request, who.token, "POST", "/v1/posts", {
    lookId,
    body: `W4F 시험 게시물 ${crypto.randomUUID().slice(0, 4)}`,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return postId;
}

const like = (request: APIRequestContext, who: Person, postId: string) =>
  call(request, who.token, "PUT", `/v1/posts/${postId}/like`);
const unlike = (request: APIRequestContext, who: Person, postId: string) =>
  call(request, who.token, "DELETE", `/v1/posts/${postId}/like`);

const bell = (page: Page) => page.getByRole("button", { name: "알림", exact: true });
const bellDot = (page: Page) => page.getByTestId("bell-unread");
const rows = (page: Page) => page.getByLabel("알림 목록").getByRole("button");
const dots = (page: Page) => page.getByTestId("unread-dot");
const readAll = (page: Page) => page.getByRole("button", { name: "모두 읽음" });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true, level: 1 });
const back = (page: Page) => page.getByRole("button", { name: "뒤로" }).last();
const likeOne = (name: string) => `${name}님이 회원님의 게시물을 좋아해요`;
const likeMany = (name: string, others: number) => `${name}님 외 ${others}명이 회원님의 게시물을 좋아해요`;

/** 홈을 새로 열고 홈 종 점 판정에 쓰는 소셜 알림 목록 답을 받은 뒤까지 기다린다 */
async function openHomeSettled(page: Page) {
  const social = page.waitForResponse((response) => response.url().includes("/v1/social-notifications"));
  await page.goto("/");
  await social;
  await expect(bell(page)).toBeVisible();
  // 답을 받은 뒤 기기 읽음 표를 읽고 점을 그리기까지 잠깐 걸린다. 점이 없다는 판정이 그 전에 끝나지 않게, 종 판정을 마칠 때까지 기다린다.
  await expect(bell(page)).toHaveAttribute("data-testid", /^bell-(has|no)-unread$/);
}

async function openNotifications(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await bell(page).click();
  await expect(heading(page, "알림")).toBeVisible();
}

/** 받는 사람이 지금까지 받은 알림을 모두 읽어 둔다. 홈 종 점이 이 뒤에 생긴 알림만으로 정해지게 한다 */
async function readEverything(page: Page) {
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page).first()).toBeVisible();
  if (await readAll(page).isEnabled()) await readAll(page).click();
  await expect(dots(page)).toHaveCount(0);
  await expectReadSaved(page);
}

/** 읽음은 기기 표에 늦게 적힌다. 새로 고친 화면에서도 점이 없는지 보아, 다음 문서 이동 전에 적힌 것을 확인한다 */
async function expectReadSaved(page: Page) {
  await page.reload();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
  await expect(dots(page)).toHaveCount(0);
}

test("W4F D2, D3: 「담은 옷」 출처 글은 닉네임 묶음 주소 1건으로 받고, 글쓴이가 나만 보기면 그 글쓴이 것만 숨는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const b = await person(page.request, "출처비");
  const c = await person(page.request, "출처씨");
  const bPost = await postOf(page, b, COAT);
  const cPost = await postOf(page, c, MUSTANG);

  await pinReleaseScope(page, "second");
  await signInApp(page, "담는이");
  for (const postId of [bPost, cPost]) {
    await page.goto(`/post/${postId}`);
    await expect(page.getByTestId("post-detail")).toBeVisible();
    await page.getByRole("button", { name: "이 사진의 옷 보기" }).click();
    await page.getByRole("dialog", { name: "이 사진의 옷 1" }).getByRole("button", { name: /^옷장에 담기/ }).click();
    await expect(toast(page).getByRole("button", { name: "옷장에서 보기" })).toBeVisible();
  }

  // 「내 옷」 칸에서 시작해 「담은 옷」 칸을 누른 때부터 출처 글 두 개가 보일 때까지 요청을 센다.
  await page.goto("/fitting/closet?closet=mine");
  await expect(page.getByRole("button", { name: /^내 옷/ }).first()).toHaveAttribute("aria-pressed", "true");
  const calls = { profile: 0, nicknames: 0 };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/v1\/users\/[^/]+\/profile$/.test(path)) calls.profile += 1;
    if (path === "/v1/users/nicknames") calls.nicknames += 1;
  });
  await page.getByRole("button", { name: /^담은 옷/ }).first().click();
  const bSource = page.getByText(`${b.name} 피드에서`, { exact: true });
  const cSource = page.getByText(`${c.name} 피드에서`, { exact: true });
  await expect(page.getByRole("button", { name: COAT.name, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: MUSTANG.name, exact: true })).toBeVisible();
  await expect(bSource).toBeVisible();
  await expect(cSource).toBeVisible();
  expect(calls).toEqual({ profile: 0, nicknames: 1 });
  await shot(page, "D2-wanted-sources");

  // B 가 「나만 보기」 로 바꾸면 앱 안에서 다시 들어간 「담은 옷」 칸에서 B 의 출처 글만 숨는다.
  await call(page.request, b.token, "PUT", "/v1/me/visibility", { visibility: "only_me" });
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "설정" })).toBeVisible();
  calls.profile = 0;
  calls.nicknames = 0;
  // 문서를 새로 열지 않고 하단 「피팅룸」 탭으로 돌아와, 앱 안에서 칸에 다시 들어올 때 닉네임을 다시 읽는지 본다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: /^담은 옷/ }).first().click();
  await expect(page.getByRole("button", { name: /^담은 옷/ }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: COAT.name, exact: true })).toBeVisible();
  await expect(cSource).toBeVisible();
  await expect(bSource).toHaveCount(0);
  expect(calls).toEqual({ profile: 0, nicknames: 1 });
  await shot(page, "D3-private-hidden");
});

test("W4F D6, D7: 읽은 좋아요 묶음의 가장 최근 사람이 좋아요를 취소해도 다시 안 읽음이 되지 않고, 새 좋아요가 오면 안 읽음이다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const r = await signInApp(page, "받는이");
  const postId = await postOf(page, r, COAT);
  const a = await person(page.request, "에이");
  const b = await person(page.request, "비이");
  // 앞조건: 받는 사람이 완성 룩 알림을 읽어 두어, 홈 종 점이 좋아요 알림만으로 정해진다.
  await readEverything(page);

  await like(page.request, a, postId);
  await like(page.request, b, postId);
  await openHomeSettled(page);
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(rows(page).nth(0)).toContainText(likeMany(b.name, 1));
  await expect(rows(page).nth(0)).toHaveAccessibleName(/^읽지 않은 알림, /);
  await rows(page).nth(0).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(dots(page)).toHaveCount(0);
  await expectReadSaved(page);
  await shot(page, "D6-1-read-group");

  // B 가 좋아요를 취소하면 묶음이 「A님이…」 로 돌아가지만 읽음 그대로다.
  await unlike(page.request, b, postId);
  await openHomeSettled(page);
  await expect(bellDot(page)).toHaveCount(0);
  await shot(page, "D6-2-home-no-dot");
  await openNotifications(page);
  await expect(rows(page).nth(0)).toContainText(likeOne(a.name));
  await expect(rows(page).nth(0)).not.toHaveAccessibleName(/읽지 않은 알림/);
  await expect(dots(page)).toHaveCount(0);
  await shot(page, "D6-3-after-unlike");

  // 그 뒤 C 가 좋아요하면 다시 안 읽음이다.
  const c = await person(page.request, "씨이");
  await like(page.request, c, postId);
  await openHomeSettled(page);
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(rows(page).nth(0)).toContainText(likeMany(c.name, 1));
  await expect(rows(page).nth(0)).toHaveAccessibleName(/^읽지 않은 알림, /);
  await expect(dots(page)).toHaveCount(1);
  await shot(page, "D7-1-new-like");
});

test("W4F D7: 읽은 좋아요 묶음의 가장 최근 사람을 차단해 걸러도 다시 안 읽음이 되지 않는다", async ({ page }) => {
  test.setTimeout(240_000);
  const r = await signInApp(page, "받는이");
  const postId = await postOf(page, r, COAT);
  const a = await person(page.request, "에이");
  const b = await person(page.request, "비이");
  await readEverything(page);

  await like(page.request, a, postId);
  await like(page.request, b, postId);
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page).nth(0)).toContainText(likeMany(b.name, 1));
  await rows(page).nth(0).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(dots(page)).toHaveCount(0);
  await expectReadSaved(page);

  // 받는 사람이 B 의 프로필에서 B 를 차단한다.
  await page.goto(`/user/${b.userId}`);
  await expect(heading(page, b.name)).toBeVisible();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toHaveText("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");

  await openHomeSettled(page);
  await expect(bellDot(page)).toHaveCount(0);
  await openNotifications(page);
  await expect(rows(page).nth(0)).toContainText(likeOne(a.name));
  await expect(rows(page).nth(0)).not.toHaveAccessibleName(/읽지 않은 알림/);
  await expect(dots(page)).toHaveCount(0);
  await shot(page, "D7-2-after-block");
});

test("W4F D8~D10: 알림 두 목록 가운데 하나만 실패하면 받은 알림과 안내 줄, 둘 다 실패하면 전체 실패 화면이다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const r = await signInApp(page, "받는이");
  await postOf(page, r, COAT);
  const haru = await person(page.request, "하루");
  await call(page.request, haru.token, "PUT", `/v1/users/${r.userId}/follow`);
  const followText = `${haru.name}님이 회원님을 팔로우해요`;
  const fail = (status: number, body: object) => ({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });

  // D8: 소셜 알림 주소가 500 이면 완성 룩 알림과 안내 줄이 보인다.
  await page.route("**/v1/social-notifications", (route) => route.fulfill(fail(500, { error: "internal" })));
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  await expect(page.getByText(PARTIAL, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
  await expect(page.getByText("알림을 불러오지 못했어요", { exact: true })).toHaveCount(0);
  await shot(page, "D8-1-social-failed");
  await page.unroute("**/v1/social-notifications");
  await page.getByRole("button", { name: "다시 시도" }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText(followText);
  await expect(page.getByText(PARTIAL, { exact: true })).toHaveCount(0);
  await shot(page, "D8-2-retried");

  // D9: 완성 룩 알림 주소가 500 이면 소셜 알림과 안내 줄이 보이고, 소셜 알림이 안 읽음이면 홈 종에 점이 있다.
  await page.route("**/v1/notifications", (route) => route.fulfill(fail(500, { error: "internal" })));
  await openHomeSettled(page);
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(followText);
  await expect(page.getByText(PARTIAL, { exact: true })).toBeVisible();
  await shot(page, "D9-looks-failed");

  // D10: 두 주소가 모두 500 이면 지금처럼 전체 실패 화면이다.
  await page.route("**/v1/social-notifications", (route) => route.fulfill(fail(500, { error: "internal" })));
  await page.goto("/");
  await openNotifications(page);
  await expect(page.getByText("알림을 불러오지 못했어요", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 불러오기" })).toBeVisible();
  await expect(page.getByText(PARTIAL, { exact: true })).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  await shot(page, "D10-1-both-failed");

  // D10: 소셜 알림 주소가 503 switch_off 면 실패가 아니라 완성 룩 알림만 보이고 안내 줄이 없다.
  await page.unrouteAll();
  await page.route("**/v1/social-notifications", (route) => route.fulfill(fail(503, { error: "switch_off" })));
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  await expect(page.getByText(PARTIAL, { exact: true })).toHaveCount(0);
  await shot(page, "D10-2-switch-off");
});
