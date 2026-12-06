import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 알림 목록의 소셜 알림(팔로우, 게시물 댓글, 게시물 좋아요), 알림 칩, 얼굴 원, 오른쪽 안 읽음 점, 칩 줄 「모두 읽음」.
// 기대값은 plan_W4B DoD D6~D12(리뷰 반영의 고친 문장 포함)와 와이어프레임 v34 「S35 알림」 에서 가져온다.
// 남의 계정과 행동은 앱과 같은 API 로 만든다. 받는 사람은 앱 화면으로 본다. e2e DB 는 2차 출시 범위와 피드 스위치가 켜져 있다.

const EVIDENCE = "docs/plans/evidence/W4B";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");
const EMPTY = "새 알림이 오면 여기에 보여요";
const LOOK_READY = "완성 룩을 만들었어요. 눌러서 보기";

test.use({ viewport: { width: 390, height: 844 } });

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

async function person(request: APIRequestContext, prefix: string, visibility: "public" | "only_me" = "public") {
  const { token, userId } = await call<{ token: string; userId: string }>(request, null, "POST", "/v1/dev/login", {
    subject: `e2e-${crypto.randomUUID()}`,
  });
  const name = uniqueNickname(prefix);
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility });
  return { token, userId, name };
}

/** 앱으로 로그인한 받는 사람. 닉네임과 「전체 공개」 를 붙인다 */
async function signInAsRecipient(page: Page, prefix: string): Promise<Person> {
  const token = await signInWithGold(page, 20);
  const name = uniqueNickname(prefix);
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

/** 가짜 공급사로 완성 룩을 만들고 저장해 게시물로 올린다. 완성 룩 알림 하나가 함께 생긴다 */
async function postOf(request: APIRequestContext, who: Person): Promise<string> {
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
      items: [{ id: "s:w05", name: "아이보리 니트", category: "top", closet: null, imageHash: "" }],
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
    wornItems: [{ id: "s:w05", name: "아이보리 니트", category: "top", closet: null }],
  });
  const { postId } = await call<{ postId: string }>(request, who.token, "POST", "/v1/posts", {
    lookId,
    body: `알림 시험 게시물 ${crypto.randomUUID().slice(0, 4)}`,
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });
  return postId;
}

const follow = (request: APIRequestContext, who: Person, target: Person) =>
  call(request, who.token, "PUT", `/v1/users/${target.userId}/follow`);
const like = (request: APIRequestContext, who: Person, postId: string) =>
  call(request, who.token, "PUT", `/v1/posts/${postId}/like`);
const comment = (request: APIRequestContext, who: Person, postId: string, body: string) =>
  call(request, who.token, "POST", `/v1/posts/${postId}/comments`, { body });

const bell = (page: Page) => page.getByRole("button", { name: "알림", exact: true });
const bellDot = (page: Page) => page.getByTestId("bell-unread");
const rows = (page: Page) => page.getByLabel("알림 목록").getByRole("button");
const dots = (page: Page) => page.getByTestId("unread-dot");
const chip = (page: Page, name: "좋아요" | "댓글" | "팔로우") => page.getByRole("button", { name, exact: true });
const readAll = (page: Page) => page.getByRole("button", { name: "모두 읽음" });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true, level: 1 });
const back = (page: Page) => page.getByRole("button", { name: "뒤로" }).last();

async function openNotifications(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await bell(page).click();
  await expect(heading(page, "알림")).toBeVisible();
}

const followText = (name: string) => `${name}님이 회원님을 팔로우해요`;
const commentText = (name: string) => `${name}님이 댓글을 남겼어요`;
const likeText = (name: string, others: number) => `${name}님 외 ${others}명이 회원님의 게시물을 좋아해요`;

test("D6~D10: 칩 줄, 얼굴 원, 오른쪽 점, 칩 거르기, 읽음, 줄을 누르면 프로필과 게시물 상세가 열린다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const b = await signInAsRecipient(page, "받는이");
  const postId = await postOf(page.request, b);
  const haru = await person(page.request, "하루");
  const minji = await person(page.request, "민지");
  const jiho = await person(page.request, "지호");
  await follow(page.request, haru, b);
  await comment(page.request, minji, postId, "니트 정보가 궁금해요");
  for (let i = 0; i < 12; i += 1) await like(page.request, await person(page.request, `좋아요${i}`), postId);
  await like(page.request, jiho, postId);
  // 나만 보기 계정의 좋아요는 알림 줄을 만들지 않는다. 「외 12명」 이 그대로여야 한다.
  await like(page.request, await person(page.request, "열여덟", "only_me"), postId);

  await page.goto("/");
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);

  // D6: 머리 아래 칩 셋과 오른쪽 끝 「모두 읽음」. 머리 줄 오른쪽은 비었다.
  await expect(rows(page)).toHaveCount(4);
  for (const name of ["좋아요", "댓글", "팔로우"] as const) await expect(chip(page, name)).toBeVisible();
  await expect(page.getByRole("button", { name: "제안" })).toHaveCount(0);
  const chipBox = await chip(page, "좋아요").boundingBox();
  const readAllBox = await readAll(page).boundingBox();
  const headingBox = await heading(page, "알림").boundingBox();
  expect(chipBox?.height).toBe(34);
  expect(Math.abs((readAllBox?.y ?? 0) - (chipBox?.y ?? 0))).toBeLessThan(1);
  expect((readAllBox?.x ?? 0) + (readAllBox?.width ?? 0)).toBeGreaterThan(390 - 20);
  expect(readAllBox?.y ?? 0).toBeGreaterThan((headingBox?.y ?? 0) + (headingBox?.height ?? 0));
  // 머리 「알림」 은 ‹ 바로 오른쪽에 왼쪽 정렬이다.
  await expect(heading(page, "알림")).toHaveCSS("text-align", "left");
  expect(headingBox?.x ?? 0).toBeGreaterThan(44);
  expect(headingBox?.x ?? 0).toBeLessThan(60);
  const firstRow = await rows(page).nth(0).boundingBox();
  const dotBox = await dots(page).first().boundingBox();
  expect(dotBox?.width).toBe(8);
  expect((dotBox?.x ?? 0) + 8).toBeGreaterThan(390 - 20);
  // 줄은 세로 가운데 맞춤: 점의 가운데가 줄의 가운데다.
  expect(
    Math.abs((dotBox?.y ?? 0) + 4 - ((firstRow?.y ?? 0) + (firstRow?.height ?? 0) / 2)),
  ).toBeLessThan(1.5);
  await shot(page, "D6-notif");

  // D7: 문구 넷이 최근 순, 왼쪽 원 글자, 완성 룩 줄은 빈 원, 줄마다 「방금」.
  await expect(rows(page).nth(0)).toContainText(likeText(jiho.name, 12));
  await expect(rows(page).nth(1)).toContainText(commentText(minji.name));
  await expect(rows(page).nth(2)).toContainText(followText(haru.name));
  await expect(rows(page).nth(3)).toContainText(LOOK_READY);
  await expect(rows(page).nth(0).getByText("지", { exact: true })).toBeVisible();
  await expect(rows(page).nth(1).getByText("민", { exact: true })).toBeVisible();
  await expect(rows(page).nth(2).getByText("하", { exact: true })).toBeVisible();
  await expect(rows(page).nth(3).getByTestId("notification-blank-avatar")).toBeVisible();
  await expect(page.getByTestId("notification-blank-avatar")).toHaveCount(1);
  for (let i = 0; i < 4; i += 1) await expect(rows(page).nth(i)).toContainText("방금");
  for (let i = 0; i < 4; i += 1) await expect(rows(page).nth(i)).toHaveAccessibleName(/^읽지 않은 알림, /);
  const avatar = await rows(page).nth(0).getByText("지", { exact: true }).boundingBox();
  expect(avatar).not.toBeNull();
  // 원 글자는 15, 굵기 800, 먹색이다.
  const initial = rows(page).nth(0).getByText("지", { exact: true });
  await expect(initial).toHaveCSS("font-size", "15px");
  await expect(initial).toHaveCSS("font-weight", "800");
  await expect(initial).toHaveCSS("color", "rgb(23, 21, 23)");

  // D8: 칩 고르기, 바꾸기, 다시 눌러 풀기.
  await chip(page, "좋아요").click();
  await expect(chip(page, "좋아요")).toHaveAttribute("aria-pressed", "true");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(likeText(jiho.name, 12));
  await shot(page, "D8-1-chip-like");
  await chip(page, "팔로우").click();
  await expect(chip(page, "좋아요")).toHaveAttribute("aria-pressed", "false");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(followText(haru.name));
  await chip(page, "팔로우").click();
  await expect(chip(page, "팔로우")).toHaveAttribute("aria-pressed", "false");
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).nth(3)).toContainText(LOOK_READY);

  // D9, D10: 팔로우 줄은 그 사람 프로필, 좋아요와 댓글 줄은 게시물 상세. 누른 줄의 점만 없어진다.
  await expect(dots(page)).toHaveCount(4);
  await rows(page).nth(2).click();
  await expect(heading(page, haru.name)).toBeVisible();
  await expect(page.getByTestId("user-profile")).toBeVisible();
  await shot(page, "D10-1-profile");
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(dots(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).not.toHaveAccessibleName(/읽지 않은 알림/);
  await shot(page, "D9-1-one-read");

  await rows(page).nth(0).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/post/${postId}`);
  await shot(page, "D10-2-post-from-like");
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await rows(page).nth(1).click();
  await expect(page.getByTestId("post-detail")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`/post/${postId}`);
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(dots(page)).toHaveCount(1);

  // 「모두 읽음」 을 누르면 점이 0개이고 눌리지 않는다. 새로 고쳐도 같고, 홈 종 점도 없다.
  await readAll(page).click();
  await expect(dots(page)).toHaveCount(0);
  await expect(readAll(page)).toBeDisabled();
  await page.reload();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  await expect(dots(page)).toHaveCount(0);
  await expect(readAll(page)).toBeDisabled();
  await shot(page, "D9-2-all-read");
  await page.goto("/");
  await expect(bell(page)).toBeVisible();
  await expect(bellDot(page)).toHaveCount(0);

  // 모두 읽은 뒤 C 가 같은 게시물에 좋아요를 누르면 그 줄만 다시 읽지 않음이고, 종 버튼에 점이 붙는다.
  const c = await person(page.request, "채원");
  await like(page.request, c, postId);
  await page.reload();
  await expect(bellDot(page)).toBeVisible();
  await openNotifications(page);
  await expect(dots(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(likeText(c.name, 13));
  await expect(rows(page).nth(0)).toHaveAccessibleName(/^읽지 않은 알림, /);
  await shot(page, "D9-3-new-like");
});

test("D11, D8: 알림 줄로 연 프로필에서 차단하면 그 사람의 팔로우, 댓글, 좋아요 줄이 없고 차단을 풀어도 돌아오지 않는다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const b = await signInAsRecipient(page, "받는이");
  const postId = await postOf(page.request, b);
  const sora = await person(page.request, "소라");
  await follow(page.request, sora, b);
  await comment(page.request, sora, postId, "예뻐요");
  await like(page.request, sora, postId);

  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByLabel("알림 목록").getByText(new RegExp(`^${sora.name}님`))).toHaveCount(3);
  await shot(page, "D11-1-before-block");

  await rows(page).filter({ hasText: followText(sora.name) }).click();
  await expect(heading(page, sora.name)).toBeVisible();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toHaveText("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");
  await back(page).click();
  await expect(heading(page, "알림")).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  await shot(page, "D11-2-after-block");

  // 고른 종류의 줄이 없으면 빈 글이다.
  await chip(page, "댓글").click();
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByText(EMPTY)).toBeVisible();
  await shot(page, "D8-2-chip-empty");

  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: /^차단 목록/ }).click();
  await page.getByRole("button", { name: `${sora.name} 차단 해제` }).click();
  await expect(toast(page)).toHaveText("차단을 해제했어요");
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByLabel("알림 목록").getByText(new RegExp(`^${sora.name}님`))).toHaveCount(0);
  await shot(page, "D11-3-after-unblock");
});

test("D12: 1차 출시 범위의 알림 목록은 지금 1차 화면이고 소셜 알림 주소를 부르지 않는다", async ({ page }) => {
  test.setTimeout(120_000);
  const socialCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/social-notifications")) socialCalls.push(request.url());
  });
  // 가입 전 알림 목록
  await page.goto("/");
  await openNotifications(page);
  await expect(page.getByText(EMPTY)).toBeVisible();
  await expect(chip(page, "좋아요")).toHaveCount(0);
  await expect(readAll(page)).toHaveCount(0);

  await pinReleaseScope(page, "first");
  const b = await signInAsRecipient(page, "받는이");
  const postId = await postOf(page.request, b);
  await follow(page.request, await person(page.request, "하루"), b);
  await like(page.request, await person(page.request, "지호"), postId);
  await page.goto("/");
  await openNotifications(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).nth(0)).toContainText(LOOK_READY);
  for (const name of ["좋아요", "댓글", "팔로우"] as const) await expect(chip(page, name)).toHaveCount(0);
  await expect(page.getByTestId("notification-blank-avatar")).toHaveCount(0);
  await expect(dots(page)).toHaveCount(1);
  // 1차 화면의 「모두 읽음」 은 머리 줄 오른쪽이다.
  const readAllBox = await readAll(page).boundingBox();
  const headingBox = await heading(page, "알림").boundingBox();
  expect(Math.abs((readAllBox?.y ?? 0) + (readAllBox?.height ?? 0) / 2 - ((headingBox?.y ?? 0) + (headingBox?.height ?? 0) / 2))).toBeLessThan(4);
  await shot(page, "D12-first-scope");
  expect(socialCalls).toEqual([]);
});

// plan_W4G D4, D5: 2차 알림 목록에서 두 알림 주소 가운데 하나가 401 이면, 받은 다른 목록도 보이지 않고 빈 문구다.
// 기기 세션이 지워져, 주소를 원래대로 돌려도 알림 목록을 다시 열 때 두 주소를 부르지 않는다.
for (const [label, path] of [
  ["D4: 소셜 알림 주소", "/v1/social-notifications"],
  ["D5: 완성 룩 알림 주소", "/v1/notifications"],
] as const) {
  test(`W4G ${label}가 401 이면 알림 목록은 빈 문구이고 기기 세션이 지워진다`, async ({ page }) => {
    test.setTimeout(180_000);
    const me = await signInAsRecipient(page, "받는이");
    await postOf(page.request, me);
    const haru = await person(page.request, "하루");
    await follow(page.request, haru, me);

    // 401 전에는 완성 룩 알림과 팔로우 알림이 함께 보인다.
    await page.goto("/");
    await openNotifications(page);
    await expect(rows(page)).toHaveCount(2);

    const calls = { looks: 0, socials: 0 };
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/v1/notifications") calls.looks += 1;
      if (url.pathname === "/v1/social-notifications") calls.socials += 1;
    });
    await page.route(`**${path}`, (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized" }) }),
    );
    await page.goto("/");
    await openNotifications(page);
    await expect(page.getByText(EMPTY, { exact: true })).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByText(LOOK_READY)).toHaveCount(0);
    await expect(page.getByText(followText(haru.name))).toHaveCount(0);
    await shot(page, `../W4G/${path.includes("social") ? "D4" : "D5"}-1-unauthorized`);
    // 401 을 낸 주소를 앱이 실제로 불렀는지 본다. 이 수가 0 이면 아래 「다시 부르지 않는다」 판정이 뜻을 잃는다.
    expect(path.includes("social") ? calls.socials : calls.looks).toBeGreaterThan(0);

    // 주소를 원래대로 돌려도 세션이 없어 알림 목록은 빈 문구이고, 두 주소를 다시 부르지 않는다.
    await page.unroute(`**${path}`);
    const before = { ...calls };
    await page.goto("/");
    await openNotifications(page);
    await expect(page.getByText(EMPTY, { exact: true })).toBeVisible();
    await back(page).click();
    await openNotifications(page);
    await expect(page.getByText(EMPTY, { exact: true })).toBeVisible();
    expect(calls).toEqual(before);
    await shot(page, `../W4G/${path.includes("social") ? "D4" : "D5"}-2-signed-out`);
  });
}
