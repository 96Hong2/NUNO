import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, keepResult, makeResult, signInWithGold, type SampleWear } from "./server-looks";
import { uniqueNickname } from "./signup";

// 피팅룸, 트윈 마켓, 설정, 마이 시트를 와이어프레임 v34 와 맞춘 묶음의 화면 시험.
// 기대값은 plan_W4D DoD D4~D15 와 와이어프레임 v34 「코디 옷 시트」, 「트윈 마켓」 입어 보는 중 덮개,
// 「담은 옷」 카드, 「계정 삭제」, 설정 「계정」 칸, 「프로필 편집」 닉네임 겹침, 충전 시트 닫기, 「생성 공급사」 시트다.
// 남의 계정과 게시물, 공유 링크는 앱과 같은 API 로 만든다. 판정은 앱 화면으로 한다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/W4D";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");
const COAT: SampleWear = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

// 콘솔 오류와 페이지 오류가 하나라도 있으면 통과가 아니다. allowed 는 시험이 일부러 만든 서버 거절이다.
function watchErrors(page: Page, allowed?: RegExp): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !allowed?.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

// 출처 글을 숨길 글쓴이의 프로필은 서버가 404 로 답하고, 브라우저는 그것을 콘솔 오류로 적는다.
// 그 404 는 허용하되, 404 가 난 주소가 모두 그 글쓴이 프로필인지 따로 본다.
const NOT_FOUND_LOG = /status of 404/;
function watchNotFound(page: Page): string[] {
  const urls: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) urls.push(new URL(response.url()).pathname);
  });
  return urls;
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

interface Person {
  token: string;
  userId: string;
  name: string;
}

/** 앱을 거치지 않는 남의 계정. 닉네임과 전체 공개, 생성 동의, 시험용 골드를 넣는다 */
async function person(request: APIRequestContext, prefix: string): Promise<Person> {
  const { token, userId } = await call<{ token: string; userId: string }>(
    request,
    null,
    "POST",
    "/v1/dev/login",
    { subject: `e2e-${crypto.randomUUID()}` },
  );
  const name = uniqueNickname(prefix);
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const { currentVersion } = await call<{ currentVersion: number }>(
    request,
    token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  await call(request, token, "POST", "/v1/consents", {
    kind: "generation_transfer",
    textVersion: currentVersion,
  });
  await call(request, token, "POST", "/v1/dev/gold", { amount: 20 });
  return { token, userId, name };
}

/** 앱 기기에 새 시험 계정으로 로그인하고 닉네임과 전체 공개를 넣는다 */
async function signInApp(page: Page, gold = 8): Promise<Person> {
  const token = await signInWithGold(page, gold);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(page.request, token, "PUT", "/v1/me/visibility", { visibility: "public" });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

async function openSettings(page: Page) {
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page.getByRole("heading", { name: "설정", level: 1 })).toBeVisible();
}

async function readyFigure(page: Page, testID: string): Promise<Locator> {
  const figure = page.getByTestId(`${testID}-ready`);
  await expect(figure).toBeVisible({ timeout: 30_000 });
  return figure;
}

test("D4: 코디 옷 시트에는 두 탭이 늘 있고, 최근 코디가 0건이면 「아직 입혀 본 코디가 없어요」 가 보인다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  const reco = page.getByRole("button", { name: "추천 코디", exact: true });
  const recent = page.getByRole("button", { name: "최근 입혀 본 코디", exact: true });
  await expect(reco).toBeVisible();
  await expect(recent).toBeVisible();
  await expect(reco).toHaveAttribute("aria-pressed", "true");
  await shot(page, "D4-1-two-tabs");

  await recent.click();
  await expect(recent).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("아직 입혀 본 코디가 없어요", { exact: true })).toBeVisible();
  await shot(page, "D4-2-recent-empty");

  await reco.click();
  await page.getByRole("list", { name: "추천 코디" }).getByRole("button").nth(1).click();
  await expect(toast(page)).toContainText("코디로 바꿨어요");
  await recent.click();
  await expect(page.getByText("아직 입혀 본 코디가 없어요", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("list", { name: "최근 입혀 본 코디" }).getByRole("button"),
  ).toHaveCount(1);
  await shot(page, "D4-3-recent-one");
  expect(errors).toEqual([]);
});

test("D5, D6: 트윈 마켓에서 입어 보는 중에만 「전후 비교」 와 「되돌리기」 가 있고, 되돌리면 장바구니는 그대로다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await pinReleaseScope(page, "second");
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page
    .getByRole("tablist", { name: "피팅룸 칸" })
    .getByRole("tab", { name: "트윈", exact: true })
    .click();
  await readyFigure(page, "twin-cell-figure");
  await page.getByRole("button", { name: "둘러보기" }).click();
  await expect(page).toHaveURL("/twin-market");
  const figure = await readyFigure(page, "market-figure");
  const compare = page.getByRole("button", { name: "전후 비교", exact: true });
  const applied = page.getByRole("button", { name: "적용 보기", exact: true });
  const reset = page.getByRole("button", { name: "되돌리기", exact: true });
  await expect(compare).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await shot(page, "D6-0-no-buttons");

  // 헤어 칩의 첫 「입어 보기」 카드를 입어 본다.
  const hairTry = page.getByRole("button", { name: / 입어 보기$/ }).first();
  const hairName = ((await hairTry.getAttribute("aria-label")) ?? "").replace(/ 입어 보기$/, "");
  expect(hairName).not.toBe("");
  await hairTry.click();
  await expect(page.getByRole("button", { name: `${hairName}, 입어 보는 중` })).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", new RegExp(`헤어 ${hairName}`));
  await expect(compare).toBeVisible();
  await expect(reset).toBeVisible();
  await shot(page, "D5-1-trying");

  await compare.click();
  await expect(applied).toBeVisible();
  await expect(compare).toHaveCount(0);
  await expect(figure).not.toHaveAttribute("aria-label", new RegExp(`헤어 ${hairName}`));
  await shot(page, "D5-2-compare");
  await applied.click();
  await expect(compare).toBeVisible();
  await expect(figure).toHaveAttribute("aria-label", new RegExp(`헤어 ${hairName}`));

  // 장바구니에 하나 담고, 메이크업도 입어 본 뒤 되돌린다.
  await page.getByRole("button", { name: `${hairName} 담기` }).click();
  await expect(toast(page)).toHaveText("장바구니에 담았어요");
  const footer = page.getByText(/^장바구니(가 비어 있어요| \d+개 \d+골드)$/);
  const footerBefore = (await footer.textContent()) ?? "";
  expect(footerBefore).toMatch(/^장바구니 1개 \d+골드$/);
  await page.getByRole("tab", { name: "메이크업", exact: true }).click();
  const makeupTry = page.getByRole("button", { name: / 입어 보기$/ }).first();
  const makeupName = ((await makeupTry.getAttribute("aria-label")) ?? "").replace(
    / 입어 보기$/,
    "",
  );
  await makeupTry.click();
  await expect(page.getByRole("button", { name: `${makeupName}, 입어 보는 중` })).toBeVisible();
  await shot(page, "D6-1-two-trying");

  await reset.click();
  await expect(toast(page)).toHaveText("되돌렸어요");
  await expect(page.getByText("입어 보는 중", { exact: true })).toHaveCount(0);
  await expect(compare).toHaveCount(0);
  await expect(reset).toHaveCount(0);
  await expect(figure).not.toHaveAttribute("aria-label", new RegExp(`헤어 ${hairName}`));
  await expect(footer).toHaveText(footerBefore);
  await page.getByRole("tab", { name: "헤어", exact: true }).click();
  await expect(page.getByRole("button", { name: `${hairName}, 입어 보는 중` })).toHaveCount(0);
  await shot(page, "D6-2-reset");
  expect(errors).toEqual([]);
});

test("D7, D8: 남의 게시물에서 담은 옷 카드에 「<닉네임> 피드에서」 가 보이고, 차단하거나 1차 출시 범위면 숨는다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page, NOT_FOUND_LOG);
  const notFound = watchNotFound(page);
  const b = await person(page.request, "리아");
  const bLook = await keepResult(page, b.token, await makeResult(page, b.token, COAT), COAT);
  const { postId } = await call<{ postId: string }>(page.request, b.token, "POST", "/v1/posts", {
    lookId: bLook,
    body: "주말 코트 코디",
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });

  await pinReleaseScope(page, "second");
  await signInApp(page);
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "이 사진의 옷 보기" }).click();
  const sheet = page.getByRole("dialog", { name: "이 사진의 옷 1" });
  await sheet.getByRole("button", { name: /^옷장에 담기/ }).click();
  await toast(page).getByRole("button", { name: "옷장에서 보기" }).click();
  await expect(page.getByRole("button", { name: /^담은 옷/ }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const coat = page.getByRole("button", { name: COAT.name, exact: true });
  await expect(coat).toBeVisible();
  const source = page.getByText(`${b.name} 피드에서`, { exact: true });
  await expect(source).toBeVisible();
  await shot(page, "D7-1-closet-feed-source");

  // 기기 판은 22 다(어깨 폭 막대 값을 -100~100 으로 옮기는 판).
  await page.goto("/dev/storage");
  await expect(page.getByText("판 번호: 22", { exact: true })).toBeVisible();

  // 차단하면 숨는다.
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "더 보기", exact: true }).first().click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page
    .getByRole("dialog", { name: "이 사용자를 차단할까요?" })
    .getByRole("button", { name: "차단하기" })
    .click();
  await expect(toast(page)).toContainText("차단했어요");
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(source).toHaveCount(0);
  await shot(page, "D8-1-blocked");

  // 차단을 풀면 다시 보인다.
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: /^차단 목록/ }).click();
  await page.getByRole("button", { name: `${b.name} 차단 해제` }).click();
  await expect(page.getByRole("button", { name: `${b.name} 차단 해제` })).toHaveCount(0);
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(source).toBeVisible();
  await shot(page, "D8-2-unblocked");

  // 1차 출시 범위에서는 그리지 않는다.
  await pinReleaseScope(page, "first");
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(source).toHaveCount(0);
  await shot(page, "D8-3-first-scope");
  expect(errors).toEqual([]);
  for (const path of notFound) expect(path).toBe(`/v1/users/${b.userId}/profile`);
});

test("D8: 게시물이 아닌 곳(룩북 크게 보기)에서 담은 옷 카드에는 출처 글이 없다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await pinReleaseScope(page, "second");
  const me = await signInApp(page);
  await keepResult(page, me.token, await makeResult(page, me.token, COAT), COAT);
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  const book = page.getByTestId("lookbook-book");
  await book.getByRole("button", { name: "입은 옷 1벌 보기", exact: true }).click();
  const worn = page.getByRole("dialog", { name: "입은 옷 1벌" });
  await worn.getByRole("checkbox", { name: `${COAT.name} 고르기` }).click();
  await worn.getByRole("button", { name: "옷장에 담기 1" }).click();
  await expect(toast(page)).toContainText("1벌을 옷장에 담았어요");
  await page.goto("/fitting/closet?closet=wanted");
  await expect(page.getByRole("button", { name: COAT.name, exact: true })).toBeVisible();
  await expect(page.getByText(/ 피드에서$/)).toHaveCount(0);
  await shot(page, "D8-4-lookbook-no-source");
  expect(errors).toEqual([]);
});

test("D8: 남의 프로필 대표 룩 화면의 입은 옷 시트에서 담은 옷 카드에는 출처 글이 없다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  const b = await person(page.request, "리아");
  const jobId = await makeResult(page, b.token, COAT);
  const { resultId } = await call<{ resultId: string }>(
    page.request,
    b.token,
    "GET",
    `/v1/generation-jobs/${jobId}`,
  );
  const bLook = await keepResult(page, b.token, jobId, COAT);
  const { id: bookId } = await call<{ id: string }>(page.request, b.token, "POST", "/v1/lookbooks", {
    title: "주말",
  });
  await call(page.request, b.token, "POST", `/v1/looks/${bLook}/copy`, { lookbookId: bookId });
  await call(page.request, b.token, "PUT", `/v1/lookbooks/${bookId}/visibility`, {
    visibility: "public",
  });
  await call(page.request, b.token, "PUT", "/v1/featured-looks", { resultIds: [resultId] });

  await pinReleaseScope(page, "second");
  await signInApp(page);
  await page.goto(`/user/${b.userId}/featured?i=0`);
  const viewer = page.getByTestId("featured-viewer");
  await expect(viewer).toBeVisible();
  await viewer.getByRole("button", { name: "입은 옷 1벌 보기" }).click();
  const worn = page.getByRole("dialog", { name: "입은 옷 1벌" });
  await worn.getByRole("checkbox", { name: `${COAT.name} 고르기` }).click();
  await worn.getByRole("button", { name: "옷장에 담기 1" }).click();
  await expect(toast(page)).toContainText("1벌을 옷장에 담았어요");
  await shot(page, "D8-5-profile-featured-take");
  await page.goto("/fitting/closet?closet=wanted");
  await expect(page.getByRole("button", { name: COAT.name, exact: true })).toBeVisible();
  await expect(page.getByText(/ 피드에서$/)).toHaveCount(0);
  await expect(page.getByText(`${b.name} 피드에서`, { exact: true })).toHaveCount(0);
  await shot(page, "D8-6-profile-no-source");
  expect(errors).toEqual([]);
});

test("D7, D8: 「<닉네임> 피드에서」 는 글쓴이의 지금 닉네임이고, 글쓴이가 나를 차단하거나 계정을 삭제하면 숨는다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page, NOT_FOUND_LOG);
  const notFound = watchNotFound(page);
  const b = await person(page.request, "리아");
  const bLook = await keepResult(page, b.token, await makeResult(page, b.token, COAT), COAT);
  const { postId } = await call<{ postId: string }>(page.request, b.token, "POST", "/v1/posts", {
    lookId: bLook,
    body: "주말 코트 코디",
    tags: [],
    sponsored: false,
    visibility: "public",
    clientRequestId: crypto.randomUUID(),
  });

  await pinReleaseScope(page, "second");
  const a = await signInApp(page);
  await page.goto(`/post/${postId}`);
  await expect(page.getByTestId("post-detail")).toBeVisible();
  await page.getByRole("button", { name: "이 사진의 옷 보기" }).click();
  await page
    .getByRole("dialog", { name: "이 사진의 옷 1" })
    .getByRole("button", { name: /^옷장에 담기/ })
    .click();
  await toast(page).getByRole("button", { name: "옷장에서 보기" }).click();
  const coat = page.getByRole("button", { name: COAT.name, exact: true });
  await expect(page.getByText(`${b.name} 피드에서`, { exact: true })).toBeVisible();

  // 글쓴이가 닉네임을 바꾸면 담은 때 닉네임이 아니라 새 닉네임이 보인다.
  const renamed = uniqueNickname("새리아");
  await call(page.request, b.token, "PUT", "/v1/me/nickname", { nickname: renamed });
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(page.getByText(`${renamed} 피드에서`, { exact: true })).toBeVisible();
  await expect(page.getByText(`${b.name} 피드에서`, { exact: true })).toHaveCount(0);
  await shot(page, "D7-2-renamed-source");

  // 글쓴이가 나를 차단하면 숨는다.
  await call(page.request, b.token, "POST", `/v1/users/${a.userId}/block`);
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(page.getByText(/ 피드에서$/)).toHaveCount(0);
  await shot(page, "D8-7-blocked-by-author");

  // 차단을 풀면 다시 보이고, 글쓴이가 계정 삭제를 신청하면 숨는다.
  await call(page.request, b.token, "POST", `/v1/blocks/${a.userId}/remove`);
  await page.goto("/fitting/closet?closet=wanted");
  await expect(page.getByText(`${renamed} 피드에서`, { exact: true })).toBeVisible();
  await call(page.request, b.token, "POST", "/v1/account/deletion-request");
  await page.goto("/fitting/closet?closet=wanted");
  await expect(coat).toBeVisible();
  await expect(page.getByText(/ 피드에서$/)).toHaveCount(0);
  await shot(page, "D8-8-author-deleted");
  expect(errors).toEqual([]);
  for (const path of notFound) expect(path).toBe(`/v1/users/${b.userId}/profile`);
});

test("D9: 열린 공유 링크가 있으면 「계정 삭제」 에 「공유 링크 N개」 와 「바로 공유 종료돼요」 가 있고, 모두 공유 중지하면 없다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const me = await signInApp(page, 12);
  const links: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const lookId = await keepResult(page, me.token, await makeResult(page, me.token, COAT), COAT);
    const link = await call<{ linkId: string }>(page.request, me.token, "POST", "/v1/share-links", {
      lookId,
      clientRequestId: crypto.randomUUID(),
    });
    links.push(link.linkId);
  }
  await page.goto("/");
  await openSettings(page);
  await page.getByRole("button", { name: "계정 삭제" }).click();
  await expect(page.getByText("공유 링크 2개", { exact: true })).toBeVisible();
  await expect(page.getByText("바로 공유 종료돼요", { exact: true })).toBeVisible();
  // 자리는 「AI 업체에 보낸 기록」 앞이다.
  const linkRow = await page.getByText("공유 링크 2개", { exact: true }).boundingBox();
  const provider = await page.getByText("AI 업체에 보낸 기록", { exact: true }).boundingBox();
  expect(linkRow && provider && linkRow.y < provider.y).toBe(true);
  await shot(page, "D9-1-links-two");

  for (const linkId of links) {
    await call(page.request, me.token, "POST", `/v1/share-links/${linkId}/revoke`);
  }
  await page.goto("/account-deletion");
  await expect(page.getByText("AI 업체에 보낸 기록", { exact: true })).toBeVisible();
  await expect(page.getByText(/^공유 링크 \d+개$/)).toHaveCount(0);
  await expect(page.getByText("바로 공유 종료돼요", { exact: true })).toHaveCount(0);
  await shot(page, "D9-2-links-none");
  expect(errors).toEqual([]);
});

test("D10, D13: 설정 「구매 내역 복원」 에 설명과 › 가 있고, 「비공개 베타 테스트 초대」 줄은 1차 출시 범위에서만 있다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await pinReleaseScope(page, "first");
  await signInApp(page, 1);
  await page.goto("/");
  await openSettings(page);
  const restore = page.getByRole("button", { name: "구매 내역 복원" });
  await expect(restore).toContainText("휴대폰을 바꿨거나 충전한 골드가 안 보일 때 눌러요");
  await expect(restore).toContainText("›");
  await expect(page.getByText("비공개 베타 테스트 초대", { exact: true })).toBeVisible();
  await expect(page.getByText("초대 코드로 들어왔어요", { exact: true })).toBeVisible();
  await expect(page.getByText("참여 중", { exact: true })).toBeVisible();
  await restore.scrollIntoViewIfNeeded();
  await shot(page, "D10-D13-1-first-scope");
  await restore.click();
  await expect(toast(page)).toHaveText("구매 내역을 확인했어요. 빠진 골드는 없어요");

  await pinReleaseScope(page, "second");
  await page.reload();
  await expect(page.getByRole("button", { name: "구매 내역 복원" })).toBeVisible();
  await expect(page.getByText("비공개 베타 테스트 초대", { exact: true })).toHaveCount(0);
  await expect(page.getByText("참여 중", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "구매 내역 복원" }).scrollIntoViewIfNeeded();
  await shot(page, "D13-2-second-scope");
  expect(errors).toEqual([]);
});

test("D11: 「프로필 편집」 에서 닉네임이 겹치면 이름 칸이 빨강이 되고 칸 아래에 글이 뜨며, 글자를 고치면 사라진다", async ({
  page,
}) => {
  // 겹친 닉네임 저장은 서버가 409 로 거절한다. 그 응답 기록은 시험이 만든 것이다.
  const errors = watchErrors(page, /409/);
  const other = await person(page.request, "하린");
  await signInApp(page, 1);
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();

  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  const nameBox = sheet.getByRole("textbox", { name: "이름" });
  const fieldError = sheet.getByRole("alert");
  const red = "rgb(180, 35, 24)";
  for (const route of ["마이", "설정"] as const) {
    if (route === "마이") await page.getByRole("button", { name: "프로필 편집" }).click();
    else {
      await page.getByRole("button", { name: "설정" }).click();
      // 설정 맨 위 프로필 카드. 뒤에 남은 마이 화면에도 같은 이름의 단추가 있다.
      await page
        .getByRole("button", { name: "프로필 편집" })
        .filter({ has: page.getByTestId("settings-twin-face") })
        .click();
    }
    await expect(sheet).toBeVisible();
    await nameBox.fill(other.name);
    await sheet.getByRole("button", { name: "저장" }).click();
    await expect(fieldError).toHaveText("이미 사용 중인 닉네임이에요");
    await expect(sheet).toBeVisible();
    // 알림은 이름 칸 아래 글 하나뿐이고 토스트는 없다.
    await expect(page.getByRole("alert")).toHaveCount(1);
    await expect(nameBox).toHaveCSS("border-top-color", red);
    const box = await nameBox.boundingBox();
    const err = await fieldError.boundingBox();
    expect(box && err && err.y >= box.y + box.height && err.y - (box.y + box.height) < 16).toBe(
      true,
    );
    await shot(page, `D11-${route === "마이" ? "1-my" : "3-settings"}-taken`);

    await nameBox.press("End");
    await nameBox.press("Backspace");
    await expect(fieldError).toHaveCount(0);
    await expect(nameBox).not.toHaveCSS("border-top-color", red);
    await shot(page, `D11-${route === "마이" ? "2-my" : "4-settings"}-edited`);
    await sheet.getByRole("button", { name: "닫기" }).first().click();
    await expect(sheet).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("D12: 충전 시트를 결제 없이 닫으면 「결제하지 않았어요」 가 뜨고 골드는 그대로이며, 가입 시트를 닫을 때는 알림이 없다", async ({
  page,
}) => {
  const errors = watchErrors(page);
  // 가입 전 「골드 충전」 은 가입 시트를 먼저 연다. 닫아도 알림이 없다.
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "골드 충전" }).click();
  const join = page.getByRole("dialog", { name: "결제하려면 가입해요" });
  await expect(join).toBeVisible();
  await join.getByRole("button", { name: "닫기" }).first().click();
  await expect(join).toHaveCount(0);
  await expect(page.getByText("결제하지 않았어요", { exact: true })).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);

  await signInApp(page, 1);
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByRole("button", { name: "내 골드 1골드" })).toBeVisible();
  await page.getByRole("button", { name: "충전", exact: true }).click();
  const charge = page.getByRole("dialog", { name: "얼마나 충전할까요?" });
  await expect(charge).toBeVisible();
  await shot(page, "D12-1-charge-sheet");
  await charge.getByRole("button", { name: "닫기" }).last().click();
  await expect(charge).toHaveCount(0);
  await expect(toast(page)).toHaveText("결제하지 않았어요");
  await expect(page.getByRole("button", { name: "내 골드 1골드" })).toBeVisible();
  await shot(page, "D12-2-not-paid");
  expect(errors).toEqual([]);
});

test("D14, D15: 「생성 공급사」 시트와 고른 뒤 알림, 가짜 공급사 완성 룩의 사진 아래 줄", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  const me = await signInApp(page, 8);
  await page.goto("/");
  await openSettings(page);
  const row = page.getByRole("button", { name: /^생성 공급사/ });
  await expect(row).toContainText("개발 서버 가짜 공급사");
  await row.click();
  const sheet = page.getByRole("dialog", { name: "생성 공급사" });
  await expect(sheet).toContainText("「이대로 입히기」 로 완성 룩을 만들 AI 업체를 골라요");
  await shot(page, "D14-1-provider-sheet");
  await sheet.getByRole("radio", { name: "개발 서버 가짜 공급사" }).click();
  await expect(toast(page)).toHaveText("다음 완성 룩부터 개발 서버 가짜 공급사로 만들어요");
  await shot(page, "D14-2-provider-chosen");

  const jobId = await makeResult(page, me.token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/^생성 공급사:/)).toHaveCount(0);
  await expect(page.getByText("AI 생성", { exact: true })).toHaveCount(0);
  await shot(page, "D15-result-fake");
  expect(errors).toEqual([]);
});
