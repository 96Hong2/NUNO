import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL, signInWithGold } from "./server-looks";
import { uniqueNickname } from "./signup";

// 남의 프로필, 팔로우, 팔로워 목록, 남의 대표 룩과 「트윈에 입혀 보기」, 받는 화면 만든 사람 줄.
// 기대값은 plan_T18 DoD D9~D20, D24 와 와이어프레임 v34 「S31 프로필」, 「대표 룩 보기」, 「S37 팔로워 목록」 에서 가져온다.
// 남의 계정(B 리아, C, E)과 룩은 앱과 같은 API 로 만든다. A 는 앱 화면으로 본다. e2e DB 는 profile_follow 가 켜져 있다.

const EVIDENCE = "docs/plans/evidence/T18";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: "serial" });

interface Person {
  token: string;
  userId: string;
  name: string;
}

interface Look {
  lookId: string;
  resultId: string;
}

const DIRECT = { id: `g:${crypto.randomUUID()}`, name: "직접 넣은 가죽 가방", category: "bag", closet: "mine" };
const sample = (key: string, name: string, category: string) => ({
  id: `s:${key}`,
  name,
  category,
  closet: null,
});
const COAT_LOOK = [
  sample("w21", "그레이 더블 울 하프코트", "outer"),
  sample("w24", "블랙 단추 스트랩 롱부츠", "shoes"),
  DIRECT,
];
const SUEDE_LOOK = [
  sample("w25", "베이지 스웨이드 무스탕 자켓", "outer"),
  sample("w26", "크림 라운드넥 니트", "top"),
  sample("w28", "크림 티어드 시폰 롱스커트", "bottom"),
];
const DUFFLE_LOOK = [
  sample("w30", "오트밀 울 후드 더플코트", "outer"),
  sample("w31", "스카이 골지 슬림 니트", "top"),
];
const DIRECT_LOOK = [DIRECT];
const SECRET_LOOK = [sample("w18", "아이보리 케이프 벨티드 코트", "outer")];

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

async function person(
  request: APIRequestContext,
  prefix: string,
  visibility: "public" | "only_me",
): Promise<Person> {
  const { token, userId } = await call<{ token: string; userId: string }>(
    request,
    null,
    "POST",
    "/v1/dev/login",
    { subject: `e2e-${crypto.randomUUID()}` },
  );
  const name = uniqueNickname(prefix);
  await call(request, token, "PUT", "/v1/me/nickname", { nickname: name });
  await call(request, token, "PUT", "/v1/me/visibility", { visibility });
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

/** 가짜 공급사로 결과를 만들고 그 입은 옷으로 「모든 룩」 에 저장한다 */
async function look(request: APIRequestContext, who: Person, worn: object[]): Promise<Look> {
  const { currentVersion } = await call<{ currentVersion: number }>(
    request,
    who.token,
    "GET",
    "/v1/consents/generation-transfer",
  );
  const first = sample("w05", "아이보리 니트", "top");
  const { jobId } = await call<{ jobId: string }>(request, who.token, "POST", "/v1/generation-jobs", {
    requestId: `e2e-${crypto.randomUUID()}`,
    manifest: {
      twin: { preset: "harin", version: 1 },
      items: [{ ...first, imageHash: "" }],
      promptVersion: 1,
    },
    consentVersion: currentVersion,
    payWith: "gold",
  });
  await expect
    .poll(
      async () =>
        (await call<{ status: string }>(request, who.token, "GET", `/v1/generation-jobs/${jobId}`))
          .status,
      { timeout: 20_000 },
    )
    .toBe("succeeded");
  const { resultId } = await call<{ resultId: string | null }>(
    request,
    who.token,
    "GET",
    `/v1/generation-jobs/${jobId}`,
  );
  expect(resultId).toBeTruthy();
  const { lookId } = await call<{ lookId: string }>(
    request,
    who.token,
    "POST",
    `/v1/generation-jobs/${jobId}/keep`,
    { wornItems: worn },
  );
  return { lookId, resultId: resultId ?? "" };
}

async function lookbook(
  request: APIRequestContext,
  who: Person,
  title: string,
  lookIds: string[],
): Promise<{ id: string; rows: string[] }> {
  const { id } = await call<{ id: string }>(request, who.token, "POST", "/v1/lookbooks", { title });
  const rows: string[] = [];
  for (const lookId of lookIds) {
    const copy = await call<{ lookId: string }>(request, who.token, "POST", `/v1/looks/${lookId}/copy`, {
      lookbookId: id,
    });
    rows.push(copy.lookId);
  }
  return { id, rows };
}

async function shareLink(request: APIRequestContext, who: Person, lookId: string): Promise<string> {
  const { url } = await call<{ url: string }>(request, who.token, "POST", "/v1/share-links", {
    lookId,
    clientRequestId: crypto.randomUUID(),
  });
  return url.split("/l/")[1] ?? "";
}

interface World {
  b: Person;
  c: Person;
  e: Person;
  bLink: string;
  eLink: string;
}
let world: World;

const profileHeading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

async function openProfile(page: Page, userId: string, name: string) {
  await page.goto(`/user/${userId}`);
  await expect(profileHeading(page, name)).toBeVisible();
  await expect(page.getByTestId("user-profile")).toBeVisible();
}

async function setSession(page: Page, token: string) {
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
}

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000);
  const request = await playwright.request.newContext();
  const b = await person(request, "리아", "public");
  const c = await person(request, "채원", "public");
  const e = await person(request, "열여덟", "only_me");
  await call(request, b.token, "PUT", "/v1/me/public-profile", {
    bio: "롱패딩 하나로 겨울 나기.",
    links: ["youtube.com/@ria.fit", "instagram.com/ria.fit"],
    styleTags: ["미니멀룩", "오피스룩", "직장인룩"],
  });
  const coat = await look(request, b, COAT_LOOK);
  const suede = await look(request, b, SUEDE_LOOK);
  const duffle = await look(request, b, DUFFLE_LOOK);
  const direct = await look(request, b, DIRECT_LOOK);
  const secret = await look(request, b, SECRET_LOOK);
  const winter = await lookbook(request, b, "겨울 출근", [coat.lookId, direct.lookId]);
  const weekend = await lookbook(request, b, "주말", [suede.lookId, duffle.lookId, secret.lookId]);
  await lookbook(request, b, "비밀", [secret.lookId]);
  await call(request, b.token, "PUT", `/v1/lookbooks/${winter.id}/visibility`, { visibility: "public" });
  await call(request, b.token, "PUT", `/v1/lookbooks/${weekend.id}/visibility`, {
    visibility: "partial",
    lookIds: [weekend.rows[0], weekend.rows[1]],
  });
  await call(request, b.token, "PUT", "/v1/featured-looks", {
    resultIds: [coat.resultId, suede.resultId, direct.resultId],
  });
  await call(request, b.token, "PUT", `/v1/users/${c.userId}/follow`);
  // 나만 보기 계정 E 도 남을 팔로우할 수 있다. B 의 목록과 수에는 나오지 않아야 한다.
  await call(request, e.token, "PUT", `/v1/users/${b.userId}/follow`);
  const eLook = await look(request, e, SECRET_LOOK);
  const bLink = await shareLink(request, b, coat.lookId);
  const eLink = await shareLink(request, e, eLook.lookId);
  await request.dispose();
  world = { b, c, e, bLink, eLink };
});

/** 코디 무대에 입힌 옷 이름들 */
async function stageLabels(page: Page): Promise<string[]> {
  const pieces = await page.getByTestId("stage-piece").all();
  const labels = await Promise.all(pieces.map((piece) => piece.getAttribute("aria-label")));
  return labels.map((label) => label ?? "").sort();
}

/** A 로 로그인하고 닉네임을 붙인다. 시험마다 새 A 다 */
async function signInAsA(page: Page): Promise<Person> {
  const token = await signInWithGold(page, 1);
  const name = uniqueNickname("보는이");
  await call(page.request, token, "PUT", "/v1/me/nickname", { nickname: name });
  const me = await call<{ user: { id: string } }>(page.request, token, "GET", "/v1/me");
  return { token, userId: me.user.id, name };
}

test("D9: 출시 범위가 1차이거나 profile_follow 가 꺼지면 만든 사람 줄이 없고 프로필은 「볼 수 없는 프로필이에요」 다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await pinReleaseScope(page, "first");
  await signInAsA(page);
  await page.goto(`/l/${world.bLink}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
  await expect(page.getByText("프로필 보기 ›")).toHaveCount(0);
  await page.goto(`/user/${world.b.userId}`);
  await expect(page.getByText("볼 수 없는 프로필이에요")).toBeVisible();
  await expect(page.getByRole("button", { name: "NUNO 둘러보기" })).toBeVisible();
  await shot(page, "D9-1-first-scope");

  await page.unroute("**/v1/feature-switches");
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      json: {
        switches: body.switches.map((row) =>
          row.key === "profile_follow" ? { ...row, enabled: false } : row,
        ),
      },
    });
  });
  await page.goto(`/l/${world.bLink}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
  await expect(page.getByText("프로필 보기 ›")).toHaveCount(0);
  await page.goto(`/user/${world.b.userId}`);
  await expect(page.getByText("볼 수 없는 프로필이에요")).toBeVisible();
  await shot(page, "D9-2-switch-off");
});

test("D10~D13, D16: 받는 화면에서 프로필로 가고, 팔로우, 링크, 팔로워 목록, 프로필 룩북을 본다", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const a = await signInAsA(page);
  const { b, c, e } = world;

  // D10: 받는 화면 제목 아래 만든 사람 줄
  await page.goto(`/l/${world.bLink}`);
  const owner = page.getByRole("button", { name: `${b.name} 프로필 보기` });
  await expect(owner).toBeVisible();
  await expect(owner).toContainText("프로필 보기 ›");
  await shot(page, "D10-1-share-owner-row");
  await owner.click();
  await expect(profileHeading(page, b.name)).toBeVisible();
  const profile = page.getByTestId("user-profile");
  await expect(profile.getByRole("button", { name: "팔로워 0" })).toBeVisible();
  await expect(profile.getByRole("button", { name: "팔로잉 1" })).toBeVisible();
  await expect(profile.getByText("롱패딩 하나로 겨울 나기.")).toBeVisible();
  await expect(profile.getByRole("list", { name: "해시태그" })).toHaveText("#미니멀룩#오피스룩#직장인룩");
  await expect(profile.getByRole("link", { name: "youtube.com/@ria.fit" })).toBeVisible();
  await expect(profile.getByRole("button", { name: "팔로우", exact: true })).toBeVisible();
  await expect(profile.getByText("대표 룩", { exact: true })).toBeVisible();
  await expect(profile.getByRole("tab", { name: "룩북" })).toBeVisible();
  // 위에서 아래로 그 순서다.
  const ys = await Promise.all(
    [
      profile.getByRole("button", { name: "팔로워 0" }),
      profile.getByText("롱패딩 하나로 겨울 나기."),
      profile.getByRole("list", { name: "해시태그" }),
      profile.getByRole("link", { name: "youtube.com/@ria.fit" }),
      profile.getByRole("button", { name: "팔로우", exact: true }),
      profile.getByText("대표 룩", { exact: true }),
      profile.getByRole("tab", { name: "룩북" }),
    ].map(async (item) => (await item.boundingBox())?.y ?? -1),
  );
  expect([...ys].sort((x, y) => x - y)).toEqual(ys);
  await shot(page, "D10-2-profile");

  // D11: 링크는 https 를 붙여 새 탭으로 연다. 바깥 사이트에 실제로 닿지 않게 응답을 대신 준다.
  await context.route("https://youtube.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>youtube</title>" }),
  );
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    profile.getByRole("link", { name: "youtube.com/@ria.fit" }).click(),
  ]);
  expect(popup.url()).toBe("https://youtube.com/@ria.fit");
  await popup.close();

  // D12: 팔로우하면 「팔로잉」 과 수 +1, 새로고침 뒤에도 같다. 끊으면 되돌아온다.
  await profile.getByRole("button", { name: "팔로우", exact: true }).click();
  await expect(profile.getByRole("button", { name: "팔로잉", exact: true })).toBeVisible();
  await expect(profile.getByRole("button", { name: "팔로워 1" })).toBeVisible();
  await shot(page, "D12-1-following");
  await page.reload();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로잉", exact: true })).toBeVisible();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로워 1" })).toBeVisible();
  await page.getByTestId("user-profile").getByRole("button", { name: "팔로잉", exact: true }).click();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로우", exact: true })).toBeVisible();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로워 0" })).toBeVisible();
  await page.getByTestId("user-profile").getByRole("button", { name: "팔로우", exact: true }).click();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로워 1" })).toBeVisible();
  // 서버가 실패하면 단추와 수를 되돌리고 알린다.
  await page.route(`**/v1/users/${b.userId}/follow`, (route) =>
    route.fulfill({ status: 500, json: { error: "internal" } }),
  );
  await page.getByTestId("user-profile").getByRole("button", { name: "팔로잉", exact: true }).click();
  await expect(toast(page)).toHaveText("팔로우하지 못했어요. 다시 시도해 주세요");
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로잉", exact: true })).toBeVisible();
  await expect(page.getByTestId("user-profile").getByRole("button", { name: "팔로워 1" })).toBeVisible();
  await shot(page, "D12-2-follow-failed");
  await page.unroute(`**/v1/users/${b.userId}/follow`);

  // D13: 팔로워 목록. A 는 내 줄(단추 없음)이고 나만 보기 계정 E 는 없다.
  await page.getByTestId("user-profile").getByRole("button", { name: "팔로워 1" }).click();
  await expect(profileHeading(page, b.name)).toBeVisible();
  await expect(page.getByRole("tab", { name: "팔로워" })).toHaveAttribute("aria-selected", "true");
  const list = page.getByRole("list", { name: "팔로워" });
  await expect(list.getByRole("button", { name: `${a.name} 프로필 보기` })).toBeVisible();
  await expect(list.getByRole("button", { name: new RegExp(`^${a.name} 팔로`) })).toHaveCount(0);
  await expect(list.getByText(e.name)).toHaveCount(0);
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await shot(page, "D13-1-followers");
  await page.getByRole("tab", { name: "팔로잉" }).click();
  const following = page.getByRole("list", { name: "팔로잉" });
  await expect(following.getByRole("button", { name: `${c.name} 프로필 보기` })).toBeVisible();
  await expect(following.getByText("팔로워 1명", { exact: true })).toBeVisible();
  await expect(following.getByRole("button", { name: `${c.name} 팔로우` })).toBeVisible();
  await shot(page, "D13-2-following");
  await page.getByRole("textbox", { name: "이름 검색" }).fill("없는이름");
  await expect(page.getByText("찾는 이름이 없어요")).toBeVisible();
  await shot(page, "D13-3-search-empty");
  await page.getByRole("textbox", { name: "이름 검색" }).fill("");
  await following.getByRole("button", { name: `${c.name} 프로필 보기` }).click();
  await expect(profileHeading(page, c.name)).toBeVisible();
  // D16 일부: 공개 룩이 없는 계정의 「룩북」 탭. 피드가 켜진 e2e DB 는 「전체」 탭이 먼저 켜져 있다(T19).
  await page.getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByText("아직 공개한 룩북이 없어요")).toBeVisible();
  await shot(page, "D16-3-empty-lookbooks");

  // D16: B 의 「룩북」 탭. 일부 공개 룩북은 고른 룩 수만큼이고 비공개 룩북은 없다.
  await openProfile(page, b.userId, b.name);
  await page.getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("radio", { name: "룩북 형태로 보기" })).toHaveAttribute("aria-checked", "true");
  const cards = page.getByTestId("profile-book-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText("겨울 출근");
  await expect(cards.nth(0)).toContainText("1 / 2");
  await expect(cards.nth(1)).toContainText("주말");
  await expect(cards.nth(1)).toContainText("1 / 2");
  await expect(page.getByText("비밀", { exact: true })).toHaveCount(0);
  // 룩북 카드는 사진 위 딱지 대신 사진 아래 「AI로 만든 이미지」 한 줄이다(UX8).
  await expect(cards.nth(0).getByText("AI로 만든 이미지", { exact: true })).toBeVisible();
  await expect(page.getByTestId("user-profile").getByText("AI 생성")).toHaveCount(0);
  await cards.nth(1).scrollIntoViewIfNeeded();
  await shot(page, "D16-1-book-view");
  await cards.nth(1).getByRole("button", { name: "다음 룩" }).click();
  await expect(cards.nth(1)).toContainText("2 / 2");
  await page.getByRole("radio", { name: "사진으로 보기" }).click();
  await expect(cards.nth(0)).toContainText("룩 2");
  await cards.nth(0).scrollIntoViewIfNeeded();
  await shot(page, "D16-2-photo-view");
  await cards.nth(0).getByRole("button", { name: /입은 옷 보기$/ }).first().click();
  await expect(page.getByRole("dialog", { name: /^입은 옷 \d벌$/ })).toBeVisible();
});

test("D14, D15: 대표 룩 화면을 넘기고 입은 옷 시트를 보고, 「트윈에 입혀 보기」 와 「되돌리기」 를 쓴다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signInAsA(page);
  const { b } = world;
  const stagePiece = (name: string) =>
    page.getByTestId("stage-piece").and(page.locator(`[aria-label^="무대의 ${name}"]`));

  // 입히기 전 코디를 적어 둔다.
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "코디" }).click();
  await expect(page.getByTestId("stage-piece").first()).toBeVisible();
  const before = await stageLabels(page);

  // D14
  await openProfile(page, b.userId, b.name);
  await page.getByRole("button", { name: "대표 룩 2" }).click();
  await expect(profileHeading(page, `${b.name}의 대표 룩`)).toBeVisible();
  const viewer = page.getByTestId("featured-viewer");
  await expect(viewer.getByText("대표 룩 2 / 3")).toBeVisible();
  await expect(viewer.getByText("2 / 3", { exact: true })).toBeVisible();
  // 큰 사진 아래 「AI로 만든 이미지」 한 줄만 있고, 큰 사진과 작은 사진 줄에 「AI 생성」 딱지가 없다(UX8).
  await expect(viewer.getByText("AI로 만든 이미지", { exact: true })).toBeVisible();
  await expect(viewer.getByText("AI 생성")).toHaveCount(0);
  await shot(page, "D14-1-featured-2");
  await viewer.getByRole("button", { name: "다음 대표 룩" }).click();
  await viewer.getByRole("button", { name: "다음 대표 룩" }).click();
  await expect(viewer.getByText("1 / 3", { exact: true })).toBeVisible();
  await expect(viewer.getByText("대표 룩 1 / 3")).toBeVisible();
  await viewer.getByRole("button", { name: "대표 룩 3 보기" }).click();
  await expect(viewer.getByText("3 / 3", { exact: true })).toBeVisible();
  await viewer.getByRole("button", { name: "대표 룩 1 보기" }).click();
  await viewer.getByRole("button", { name: "입은 옷 3벌 보기" }).click();
  const sheet = page.getByRole("dialog", { name: "입은 옷 3벌" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("직접 넣은 가죽 가방")).toBeVisible();
  await expect(sheet.getByText("직접 등록한 옷이라 입혀 볼 수 없어요")).toBeVisible();
  await shot(page, "D14-2-worn-sheet");
  await sheet.getByRole("button", { name: "닫기" }).click();

  // D15: 견본 옷만 있는 룩은 코디 전체를 바꾸고 「되돌리기」 로 돌아온다.
  await viewer.getByRole("button", { name: "대표 룩 2 보기" }).click();
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi$/);
  await expect(toast(page)).toContainText(`${b.name}의 룩으로 바꿨어요`);
  await expect(stagePiece("베이지 스웨이드 무스탕 자켓")).toHaveCount(1);
  await expect(stagePiece("크림 티어드 시폰 롱스커트")).toHaveCount(1);
  await shot(page, "D15-1-tried-on");
  await toast(page).getByRole("button", { name: "되돌리기" }).click();
  await expect(stagePiece("베이지 스웨이드 무스탕 자켓")).toHaveCount(0);
  await expect
    .poll(() => stageLabels(page))
    .toEqual(before);

  // 직접 등록한 옷이 섞인 룩
  await page.goto(`/user/${b.userId}/featured?i=0`);
  await expect(page.getByTestId("featured-viewer").getByText("대표 룩 1 / 3")).toBeVisible();
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(toast(page)).toHaveText(
    `${b.name}의 룩으로 바꿨어요. 직접 등록한 옷 1벌은 빼고 입혔어요되돌리기`,
  );
  await expect(stagePiece("그레이 더블 울 하프코트")).toHaveCount(1);
  await shot(page, "D15-2-mixed");

  // 직접 등록한 옷만 있는 룩은 화면을 옮기지 않는다.
  await page.goto(`/user/${b.userId}/featured?i=2`);
  await expect(page.getByTestId("featured-viewer").getByText("대표 룩 3 / 3")).toBeVisible();
  await page.getByRole("button", { name: "트윈에 입혀 보기", exact: true }).click();
  await expect(toast(page)).toHaveText("이 룩은 직접 등록한 옷이라 트윈에 입혀 볼 수 없어요");
  await expect(page).toHaveURL(new RegExp(`/user/${b.userId}/featured`));
  await shot(page, "D15-3-direct-only");

  // 시트에서 한 벌만 고르면 그 한 벌만 지금 코디 위에 얹는다.
  await page.goto(`/user/${b.userId}/featured?i=1`);
  await page.getByRole("button", { name: "입은 옷 3벌 보기" }).click();
  const suede = page.getByRole("dialog", { name: "입은 옷 3벌" });
  await suede.getByRole("checkbox", { name: "크림 라운드넥 니트 고르기" }).click();
  await suede.getByRole("button", { name: "트윈에 입혀 보기 1" }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi$/);
  await expect(toast(page)).toHaveText("1벌을 트윈에 입혔어요");
  await expect(stagePiece("크림 라운드넥 니트")).toHaveCount(1);
  await expect(stagePiece("베이지 스웨이드 무스탕 자켓")).toHaveCount(0);
  // 앞서 입힌 코트는 그대로 둔다(지금 코디 위에 얹는다).
  await expect(stagePiece("그레이 더블 울 하프코트")).toHaveCount(1);
  await shot(page, "D15-4-sheet-one");
});

test("D17: 나만 보기 계정은 만든 사람 줄과 프로필이 없고, 전체 공개로 바꾸면 프로필이 보인다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  const { e } = world;
  await page.goto(`/l/${world.eLink}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();
  await expect(page.getByText("프로필 보기 ›")).toHaveCount(0);
  await shot(page, "D17-1-minor-share");
  await page.goto(`/user/${e.userId}`);
  await expect(page.getByText("볼 수 없는 프로필이에요")).toBeVisible();
  await shot(page, "D17-2-minor-profile");
  await call(page.request, e.token, "PUT", "/v1/me/visibility", { visibility: "public" });
  try {
    await openProfile(page, e.userId, e.name);
    await shot(page, "D17-3-minor-public");
  } finally {
    await call(page.request, e.token, "PUT", "/v1/me/visibility", { visibility: "only_me" });
  }
});

test("D19: 대표 룩 화면 「⋯」 에서 신고하고, 다시 보내면 「이미 신고한 게시물이에요」 다", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsA(page);
  await page.goto(`/user/${world.b.userId}/featured?i=2`);
  await expect(page.getByTestId("featured-viewer")).toBeVisible();
  for (const expected of ["신고를 보냈어요. 사람이 확인해요", "이미 신고한 게시물이에요"]) {
    await page.getByRole("button", { name: "더 보기" }).click();
    await page.getByRole("button", { name: "이 콘텐츠 신고하기" }).click();
    const report = page.getByRole("dialog", { name: "신고하기" });
    await report.getByRole("radio", { name: "기타" }).click();
    await report.getByRole("button", { name: "신고 보내기" }).click();
    await expect(toast(page)).toHaveText(expected);
  }
  await shot(page, "D19-reported");
});

test("D20, D24: B 가 「프로필 편집」 으로 저장한 값이 남의 프로필에 보이고, 계정을 바꿔 마이를 열어도 공개 값을 올리지 않는다", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { b, c } = world;
  await signInAsA(page);
  // B 로 이 휴대폰에 로그인한다.
  await setSession(page, b.token);
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  await sheet.getByRole("textbox", { name: "이름" }).fill(b.name);
  await sheet.getByRole("textbox", { name: "소개" }).fill("주말엔 니트만 입어요");
  await sheet.getByRole("textbox", { name: "프로필 링크 주소" }).fill("blog.naver.com/ria");
  await sheet.getByRole("button", { name: "링크 추가" }).click();
  await expect(sheet.getByText("blog.naver.com/ria", { exact: true })).toBeVisible();
  const uploaded = page.waitForResponse(
    (response) => response.url() === `${API_URL}/v1/me/public-profile` && response.request().method() === "PUT",
  );
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("프로필을 저장했어요");
  expect((await uploaded).status()).toBe(200);

  // A 가 B 프로필을 새로 열면 바뀐 소개와 링크가 보인다.
  const viewer = await signInAsA(page);
  expect(viewer.token).not.toBe(b.token);
  await openProfile(page, b.userId, b.name);
  await expect(page.getByText("주말엔 니트만 입어요")).toBeVisible();
  await expect(page.getByRole("link", { name: "blog.naver.com/ria" })).toBeVisible();
  await shot(page, "D20-edited-profile");

  // D24: 이 휴대폰에서 C 로 바꿔 마이를 열어도 공개 값을 올리지 않는다. 기기 소개는 B 가 쓴 값 그대로다.
  const puts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/v1/me/public-profile")) puts.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByRole("dialog", { name: "로그아웃할까요?" }).getByRole("button", { name: "로그아웃" }).click();
  await expect(toast(page)).toContainText("로그아웃했어요");
  await setSession(page, c.token);
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(page.getByText("주말엔 니트만 입어요")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(puts).toEqual([]);
  const cProfile = await call<{ bio: string | null }>(page.request, b.token, "GET", `/v1/users/${c.userId}/profile`);
  expect(cProfile.bio).toBeNull();
  await shot(page, "D24-1-switched-my");

  // 올리기가 실패하면 기기 저장은 두고 알린다.
  await page.route("**/v1/me/public-profile", (route) => route.fulfill({ status: 500, json: { error: "internal" } }));
  await page.getByRole("button", { name: "프로필 편집" }).click();
  await sheet.getByRole("textbox", { name: "이름" }).fill(c.name);
  await sheet.getByRole("textbox", { name: "소개" }).fill("실패해도 기기에는 남아요");
  await sheet.getByRole("button", { name: "저장" }).click();
  await expect(toast(page)).toHaveText("공개 프로필에 반영하지 못했어요. 다시 저장해 주세요");
  await shot(page, "D24-2-upload-failed");
});

test("D18: 남의 프로필 「⋯」 에서 차단하면 볼 수 없는 프로필이 되고, 차단을 풀어도 팔로우는 되살아나지 않는다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const a = await signInAsA(page);
  const { b } = world;
  await call(page.request, a.token, "PUT", `/v1/users/${b.userId}/follow`);
  await openProfile(page, b.userId, b.name);
  await expect(page.getByRole("button", { name: "팔로잉", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "더 보기" }).click();
  await page.getByRole("button", { name: "이 사용자 차단" }).click();
  await page.getByRole("dialog", { name: "이 사용자를 차단할까요?" }).getByRole("button", { name: "차단하기" }).click();
  await expect(toast(page)).toHaveText("차단했어요. 설정의 차단 목록에서 해제할 수 있어요");
  await expect(page.getByText("볼 수 없는 프로필이에요")).toBeVisible();
  await shot(page, "D18-1-blocked");

  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: /^차단 목록/ }).click();
  await expect(page.getByText(b.name, { exact: true })).toBeVisible();
  await shot(page, "D18-2-block-list");
  await page.getByRole("button", { name: `${b.name} 차단 해제` }).click();
  await expect(toast(page)).toHaveText("차단을 해제했어요");
  await openProfile(page, b.userId, b.name);
  await expect(page.getByRole("button", { name: "팔로우", exact: true })).toBeVisible();
  await shot(page, "D18-3-unblocked");
});
