import { expect, test, type Page } from "@playwright/test";
import { sql } from "./e2e-db";
import { decodePng } from "./png-pixels";
import { API_URL, lookbookWith, saveLooks, signInWithGold } from "./server-looks";
import { passSignup } from "./signup";

// 홈 화면 룩. 기대값은 docs/plans/plan_T24.md 의 DoD D3~D10 문장이다.
// 완성 룩은 API 로 만들고(가짜 공급사), 판정은 화면에서 한다. 웹은 누끼가 없어 원본 사진이 흰 무대에 선다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T24";

const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };
const MUSTANG = { key: "w06", name: "블랙 시어링 무스탕 자켓", category: "outer" };
const PADDING = { key: "w36", name: "라벤더 후드 숏패딩", category: "outer", twin: "serin" };

const toast = (page: Page) => page.getByRole("alert");
const card = (page: Page) => page.getByTestId("home-look-card");
const book = (page: Page) => page.getByTestId("lookbook-book");
const pickerSheet = (page: Page) => page.getByRole("dialog", { name: "홈 화면 룩" });
// 피팅룸 칸이 화면 뒤에 남아 있어 홈 무대 안에서만 찾는다
const homeStage = (page: Page) => page.getByTestId("home-stage");
const homeStageLook = (page: Page, title: string) =>
  homeStage(page).getByRole("img", { name: `홈 화면 룩, ${title}`, exact: true });
const defaultStage = (page: Page, twin: string) =>
  homeStage(page).getByRole("img", { name: `${twin} 기본 코디`, exact: true });
const anyHomeLook = (page: Page) => homeStage(page).getByRole("img", { name: /^홈 화면 룩, / });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Failed to load resource")) {
      errors.push(message.text());
    }
  });
  return errors;
}

async function openShelf(page: Page) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("heading", { name: "룩북", exact: true })).toBeVisible();
}

async function openHome(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(homeStage(page)).toBeInViewport();
}

/** 서버 룩 ID 별 결과 ID */
async function resultIds(page: Page, token: string): Promise<Record<string, string>> {
  const response = await page.request.get(`${API_URL}/v1/looks?lookbook=all`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { looks } = (await response.json()) as { looks: { lookId: string; resultId: string }[] };
  return Object.fromEntries(looks.map((look) => [look.lookId, look.resultId]));
}

const pagePill = (page: Page, text: string) => book(page).getByText(text, { exact: true });
const homeChip = (page: Page) =>
  book(page).getByRole("button", { name: "홈 화면 룩으로 설정", exact: true });
const homeChipOn = (page: Page) =>
  book(page).getByRole("button", { name: "홈 화면 룩", exact: true });

test("D3~D8: 「룩북」 칸 카드와 시트, 크게 보기 칩과 배지, 목록 보기, 홈 무대, 대표 트윈을 바꾸면 풀림", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  const token = await signInWithGold(page, 40);
  const [coatId = "", mustangId = "", paddingId = ""] = await saveLooks(page, token, [
    COAT,
    MUSTANG,
    PADDING,
  ]);
  await lookbookWith(page, token, "겨울 출근", [coatId, mustangId]);
  await lookbookWith(page, token, "주말", [paddingId]);
  const results = await resultIds(page, token);
  await page.reload();

  // D3: 카드는 머리 줄 아래 맨 위다. 고르기 전에는 대표 트윈 하린의 기본 코디다.
  await openShelf(page);
  await expect(card(page)).toBeVisible();
  await expect(card(page).getByText("홈 화면 룩", { exact: true })).toBeVisible();
  await expect(card(page).getByText("기본 코디", { exact: true })).toBeVisible();
  await expect(card(page).getByText("하린", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "다른 룩으로 바꾸기" })).toBeVisible();
  await expect(card(page).getByRole("img", { name: "홈 화면 룩, 기본 코디" })).toBeVisible();
  const cardBox = await card(page).boundingBox();
  const allCover = page.getByRole("button", { name: /^모든 룩 룩북 보기/ });
  const coverBox = await allCover.boundingBox();
  const headBox = await page.getByRole("heading", { name: "룩북", exact: true }).boundingBox();
  expect((headBox?.y ?? 0) < (cardBox?.y ?? 0)).toBe(true);
  expect((cardBox?.y ?? 0) + (cardBox?.height ?? 0) <= (coverBox?.y ?? 0)).toBe(true);
  await page.screenshot({ path: `${EVIDENCE}/D3-shelf-card-default.png` });

  // 출시 범위 스위치와 룩북 공개 범위 스위치를 끈 응답에서도 카드가 보인다. 대표 룩 무대는 없다.
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      response,
      json: {
        switches: body.switches.map((row) =>
          row.key === "release_scope_2" || row.key === "lookbook_visibility"
            ? { ...row, enabled: false }
            : row,
        ),
      },
    });
  });
  await page.reload();
  await openShelf(page);
  await expect(card(page)).toBeVisible();
  await expect(page.getByText(/^대표 룩 \d \/ \d$/)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D3-shelf-card-switches-off.png` });
  await page.unroute("**/v1/feature-switches");
  // 2차 출시 범위의 로그인한 홈 시트는 「추천」, 「팔로잉」 피드다(T19). 홈 「최근 저장한 룩」 을 보려고 피드 스위치만 끈다.
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      response,
      json: { switches: body.switches.map((row) => (row.key === "feed_posts" ? { ...row, enabled: false } : row)) },
    });
  });

  // D4: 시트는 첫 칸 「기본 코디」(체크) 뒤에 「모든 룩」 3열 격자다.
  await card(page).getByRole("button", { name: "다른 룩으로 바꾸기" }).click();
  await expect(pickerSheet(page)).toBeVisible();
  await expect(
    pickerSheet(page).getByText("홈 화면 무대에 보일 룩을 골라요. 배경은 흰색으로 보여요"),
  ).toBeVisible();
  const cells = pickerSheet(page).getByRole("radio");
  await expect(cells).toHaveCount(4);
  await expect(cells.nth(0)).toHaveAccessibleName("기본 코디");
  await expect(cells.nth(0)).toHaveAttribute("aria-checked", "true");
  const cellBoxes = await Promise.all([0, 1, 2, 3].map((index) => cells.nth(index).boundingBox()));
  expect(new Set(cellBoxes.slice(0, 3).map((box) => Math.round(box?.y ?? -1))).size).toBe(1);
  expect(Math.round(cellBoxes[3]?.y ?? 0)).toBeGreaterThan(Math.round(cellBoxes[0]?.y ?? 0));
  await page.screenshot({ path: `${EVIDENCE}/D4-picker-default.png` });
  // 둘째 칸(가장 최근 룩, 세린이 입은 숏패딩)을 고른다.
  await cells.nth(1).click();
  await expect(pickerSheet(page)).toHaveCount(0);
  await expect(toast(page)).toContainText("홈 화면 룩을 바꿨어요");
  await expect(card(page).getByText(PADDING.name, { exact: true })).toBeVisible();
  await expect(card(page).getByText("세린", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("img", { name: `홈 화면 룩, ${PADDING.name}` })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D4-shelf-card-after-pick.png` });

  await card(page).getByRole("button", { name: "다른 룩으로 바꾸기" }).click();
  await expect(cells.nth(1)).toHaveAccessibleName(PADDING.name);
  await expect(cells.nth(1)).toHaveAttribute("aria-checked", "true");
  await expect(cells.nth(0)).toHaveAttribute("aria-checked", "false");
  await page.screenshot({ path: `${EVIDENCE}/D4-picker-checked.png` });
  // 이미 체크된 칸을 다시 누르면 시트만 닫히고, 바꾼 것이 없으니 알림도 뜨지 않는다.
  await expect(toast(page)).toHaveCount(0);
  await cells.nth(1).click();
  await expect(pickerSheet(page)).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(toast(page)).toHaveCount(0);
  await expect(card(page).getByText(PADDING.name, { exact: true })).toBeVisible();

  await card(page).getByRole("button", { name: "홈 화면 룩 크게 보기" }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  await expect(pagePill(page, "1 / 3")).toBeVisible();
  await expect(book(page).getByText(PADDING.name, { exact: true })).toBeVisible();
  await expect(book(page).getByTestId("home-look-badge")).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  // 시트 첫 칸 「기본 코디」 를 누르면 카드와 홈 무대가 기본 코디로 돌아간다.
  await card(page).getByRole("button", { name: "다른 룩으로 바꾸기" }).click();
  await cells.nth(0).click();
  await expect(toast(page)).toContainText("홈 화면 룩을 바꿨어요");
  await expect(card(page).getByText("기본 코디", { exact: true })).toBeVisible();
  await openHome(page);
  await expect(defaultStage(page, "하린")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);

  // D5: 「겨울 출근」 2번째 장을 홈 화면 룩으로 설정한다.
  await openShelf(page);
  await page.getByRole("button", { name: /^겨울 출근 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "겨울 출근" })).toBeVisible();
  await expect(pagePill(page, "1 / 2")).toBeVisible();
  await expect(homeChip(page)).toBeVisible();
  await book(page).getByRole("button", { name: "다음 룩", exact: true }).click();
  await expect(pagePill(page, "2 / 2")).toBeVisible();
  const secondTitle =
    (
      await book(page)
        .getByRole("button", { name: /, 입은 옷 보기$/ })
        .getAttribute("aria-label")
    )?.replace(", 입은 옷 보기", "") ?? "";
  expect([COAT.name, MUSTANG.name]).toContain(secondTitle);
  const firstTitle = secondTitle === COAT.name ? MUSTANG.name : COAT.name;
  await expect(book(page).getByTestId("home-look-badge")).toHaveCount(0);
  await homeChip(page).click();
  await expect(toast(page)).toContainText("홈 화면 룩으로 설정했어요. 홈 무대에 이 룩이 보여요");
  await expect(pagePill(page, "1 / 2")).toBeVisible();
  await expect(book(page).getByText(secondTitle, { exact: true })).toBeVisible();
  await expect(book(page).getByTestId("home-look-badge")).toBeVisible();
  await expect(homeChipOn(page)).toHaveAttribute("aria-disabled", "true");
  await page.screenshot({ path: `${EVIDENCE}/D5-book-after-set.png` });
  await book(page).getByRole("button", { name: "다음 룩", exact: true }).click();
  await expect(pagePill(page, "2 / 2")).toBeVisible();
  await expect(book(page).getByText(firstTitle, { exact: true })).toBeVisible();
  await expect(book(page).getByTestId("home-look-badge")).toHaveCount(0);
  await expect(homeChip(page)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D5-book-next.png` });

  // 둘 다 즐겨찾기한 뒤 「즐겨찾기만」 에서도 홈 화면 룩이 1번째 장이다.
  await book(page).getByRole("button", { name: "즐겨찾기", exact: true }).click();
  await expect(toast(page)).toContainText("즐겨찾기에 추가했어요");
  await book(page).getByRole("button", { name: "이전 룩", exact: true }).click();
  await book(page).getByRole("button", { name: "즐겨찾기", exact: true }).click();
  await book(page)
    .getByRole("button", { name: /^즐겨찾기만 2$/ })
    .click();
  await expect(pagePill(page, "1 / 2")).toBeVisible();
  await expect(book(page).getByText(secondTitle, { exact: true })).toBeVisible();
  await expect(book(page).getByTestId("home-look-badge")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D5-favorites-only.png` });

  // D6: 목록 보기 맨 앞 칸에 「홈 화면」 배지.
  await book(page)
    .getByRole("button", { name: /^전체 2$/ })
    .click();
  await page.getByRole("button", { name: "목록 보기" }).click();
  const grid = page.getByTestId("lookbook-grid");
  await expect(grid.getByRole("button", { name: `1번째 룩, ${secondTitle}` })).toBeVisible();
  await expect(grid.getByTestId("home-look-badge")).toHaveCount(1);
  const firstTile = await grid.getByRole("button", { name: /^1번째 룩/ }).boundingBox();
  const badgeBox = await grid.getByTestId("home-look-badge").boundingBox();
  expect((badgeBox?.x ?? 0) - (firstTile?.x ?? 0)).toBeLessThan(20);
  expect((badgeBox?.y ?? 0) - (firstTile?.y ?? 0)).toBeLessThan(20);
  await page.screenshot({ path: `${EVIDENCE}/D6-grid-badge.png` });
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("button", { name: "뒤로" }).click();

  // 책장 표지 첫 그림: 「모든 룩」 과 「겨울 출근」 이 홈 화면 룩이다.
  const homeLookId = secondTitle === COAT.name ? coatId : mustangId;
  const homeResult = results[homeLookId] ?? "missing";
  const coverSrc = (name: RegExp) =>
    page.getByRole("button", { name }).locator("img").first().getAttribute("src");
  await expect.poll(() => coverSrc(/^모든 룩 룩북 보기/)).toContain(homeResult);
  await expect.poll(() => coverSrc(/^겨울 출근 룩북 보기/)).toContain(homeResult);
  await page.screenshot({ path: `${EVIDENCE}/D6-shelf-covers.png` });

  // 홈 화면 룩이 없는 「주말」 목록 보기에는 배지가 없다.
  await page.getByRole("button", { name: /^주말 룩북 보기/ }).click();
  await page.getByRole("button", { name: "목록 보기" }).click();
  await expect(
    page.getByTestId("lookbook-grid").getByRole("button", { name: /^1번째 룩/ }),
  ).toBeVisible();
  await expect(page.getByTestId("lookbook-grid").getByTestId("home-look-badge")).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("button", { name: "뒤로" }).click();

  // 홈 「최근 저장한 룩」 은 최근 저장 순 그대로다.
  await openHome(page);
  await page.getByRole("button", { name: "최근 저장한 룩" }).click();
  const recent = page.getByRole("button", { name: / 룩 보기$/ });
  await expect(recent).toHaveCount(3);
  for (const [index, wear] of [PADDING, MUSTANG, COAT].entries()) {
    await expect(recent.nth(index)).toHaveAccessibleName(`${wear.name} 룩 보기`);
  }

  // D7: 홈 무대에 홈 화면 룩. 기본 코디 그림은 없다.
  // 시트를 내린 처음 자리에서 본다
  await page.reload();
  await expect(homeStageLook(page, secondTitle)).toBeVisible();
  await expect(defaultStage(page, "하린")).toHaveCount(0);
  const stageLook = homeStageLook(page, secondTitle);
  const backdrop = stageLook.getByTestId("home-look-backdrop");
  await expect(stageLook.locator("img").last()).toHaveAttribute("src", new RegExp(homeResult));
  // 웹은 오린 그림이 없어 원본을 그린다. 사진 상자 바깥 양옆은 사진 끝 줄을 늘려 무대 끝까지 채운다.
  await expect(backdrop.locator("img")).toHaveCount(2);
  await expect(backdrop.locator("img").first()).toHaveAttribute("src", new RegExp(homeResult));
  await expectStageFilled(page);
  await expect(page.getByTestId("stage-twin-face")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D7-home-stage.png` });
  // 시트를 끝까지 올리면 머리글의 코디 이름 자리가 그 룩 제목이다.
  await page.getByRole("button", { name: "최근 저장한 룩" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "하린" })).toBeVisible();
  await expect(page.getByText(secondTitle, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D7-home-raised-header.png` });
  // 새로고침 뒤 크게 보기 1번째 장과 홈 무대가 같다.
  await page.reload();
  await expect(homeStageLook(page, secondTitle)).toBeVisible();

  // D8: 같은 트윈을 고르면 남고, 다른 트윈을 고르면 그 트윈의 기본 코디로 돌아간다.
  await page.getByRole("button", { name: "트윈 바꾸기" }).click();
  await page
    .getByRole("radiogroup", { name: "트윈" })
    .getByRole("radio", { name: /^하린/ })
    .click();
  await expect(homeStageLook(page, secondTitle)).toBeVisible();
  await page.getByRole("button", { name: "트윈 바꾸기" }).click();
  await page
    .getByRole("radiogroup", { name: "트윈" })
    .getByRole("radio", { name: /^유나/ })
    .click();
  await expect(toast(page)).toContainText("유나 트윈으로 바꿨어요");
  await expect(page.getByRole("heading", { name: "트윈 바꾸기" })).toHaveCount(0);
  await expect(defaultStage(page, "유나")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D8-home-after-switch.png` });
  await openShelf(page);
  await expect(card(page).getByText("기본 코디", { exact: true })).toBeVisible();
  await expect(card(page).getByText("유나", { exact: true })).toBeVisible();

  // 다시 홈 화면 룩을 고른 뒤 「트윈」 칸 「대표로 설정」 으로 대표 트윈을 바꿔도 풀린다.
  await card(page).getByRole("button", { name: "다른 룩으로 바꾸기" }).click();
  await cells.nth(1).click();
  await expect(card(page).getByText(PADDING.name, { exact: true })).toBeVisible();
  await openHome(page);
  await expect(homeStageLook(page, PADDING.name)).toBeVisible();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "트윈" }).click();
  await page
    .getByRole("radiogroup", { name: "트윈 목록" })
    .getByRole("radio", { name: "모아" })
    .click();
  await page.getByRole("button", { name: "대표로 설정" }).click();
  await expect(toast(page)).toContainText("모아를 대표 트윈으로 설정했어요");
  await openHome(page);
  await expect(defaultStage(page, "모아")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D8-home-after-twin-cell.png` });
  expect(errors).toEqual([]);
});

test("D9: 홈 화면 룩 결과를 숨기거나 로그아웃하면 풀리고, 서버에 닿지 못하는 동안에는 지켜진다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const token = await signInWithGold(page, 20);
  const [coatId = "", mustangId = ""] = await saveLooks(page, token, [COAT, MUSTANG]);
  await page.reload();

  const setFirstOfAll = async () => {
    await openShelf(page);
    await card(page).getByRole("button", { name: "다른 룩으로 바꾸기" }).click();
    await pickerSheet(page).getByRole("radio").nth(1).click();
    await expect(toast(page)).toContainText("홈 화면 룩을 바꿨어요");
  };

  // 숨긴 결과: 가장 최근 룩(무스탕)을 홈 화면 룩으로 고른 뒤 관리자가 숨긴다.
  await setFirstOfAll();
  await openHome(page);
  await expect(homeStageLook(page, MUSTANG.name)).toBeVisible();
  sql(
    `UPDATE generation_results SET hidden_at = now(), hidden_reason = 'report' WHERE id = (SELECT result_id FROM looks WHERE id = '${mustangId}')`,
  );
  await page.reload();
  await openHome(page);
  await expect(defaultStage(page, "하린")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);
  await openShelf(page);
  await expect(card(page).getByText("기본 코디", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-hidden-released.png` });

  // 서버에 닿지 못하는 동안: 남은 코트를 고른 뒤 룩 목록 요청을 끊는다. 웹은 오린 그림이 없어 기본 코디가 보인다.
  await setFirstOfAll();
  await page.route("**/v1/looks**", (route) => route.abort("internetdisconnected"));
  await page.reload();
  await openHome(page);
  await expect(defaultStage(page, "하린")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-offline-default.png` });
  await page.unroute("**/v1/looks**");
  await page.reload();
  await openHome(page);
  await expect(homeStageLook(page, COAT.name)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D9-online-back.png` });
  expect(coatId).not.toBe("");

  // 로그아웃: 서버에 닿지 못하는 상태로 새로고침해도 앞 계정의 홈 화면 룩이 없다.
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page
    .getByRole("dialog", { name: "로그아웃할까요?" })
    .getByRole("button", { name: "로그아웃" })
    .click();
  await expect(toast(page)).toContainText("로그아웃했어요");
  await page.route(`${API_URL}/**`, (route) => route.abort("internetdisconnected"));
  await page.goto("/");
  await expect(defaultStage(page, "하린")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D9-signed-out-offline.png` });
  await page.unroute(`${API_URL}/**`);

  // 다른 계정으로 들어와도 대표 트윈의 기본 코디다.
  await signInWithGold(page, 1);
  await page.reload();
  await expect(defaultStage(page, "하린")).toBeVisible();
  await expect(anyHomeLook(page)).toHaveCount(0);
});

test.describe("빈 저장소", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("D5, D10: 기기 견본 룩 「첫 코디」 도 홈 화면 룩으로 고르고, 「앱 초기화」 뒤에는 기본 코디다", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await passSignup(page);
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("radio", { name: "하린" }).click();
    await page.getByRole("button", { name: "하린으로 시작" }).click();
    await page.getByRole("button", { name: "나중에 고를게요" }).click();
    await page.getByRole("radio", { name: "케이프 코트" }).click();
    await page.getByRole("radio", { name: "코튼 미니" }).click();
    await page.getByRole("button", { name: "이대로 입히기" }).click();
    await expect(
      page.getByRole("img", { name: "트윈이 고른 옷을 입은 사진" }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
    await page
      .getByRole("dialog", { name: "룩북 저장" })
      .getByRole("button", { name: "룩북에 저장", exact: true })
      .click();
    const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);

    await openShelf(page);
    await expect(card(page).getByText("기본 코디", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
    await expect(book(page).getByText("첫 코디", { exact: true })).toBeVisible();
    await homeChip(page).click();
    await expect(toast(page)).toContainText("홈 화면 룩으로 설정했어요. 홈 무대에 이 룩이 보여요");
    await expect(homeChipOn(page)).toHaveAttribute("aria-disabled", "true");
    await expect(book(page).getByTestId("home-look-badge")).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE}/D5-device-look.png` });
    await page.getByRole("button", { name: "뒤로" }).click();
    await expect(card(page).getByText("첫 코디", { exact: true })).toBeVisible();
    await openHome(page);
    await expect(homeStageLook(page, "첫 코디")).toBeVisible();

    // D10: 「앱 초기화」 뒤 다시 시작하면 기본 코디다.
    await page.goto("/settings");
    const row = page.getByRole("button", { name: "앱 초기화" });
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await page.getByRole("button", { name: "초기화", exact: true }).click();
    await passSignup(page);
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("button", { name: "건너뛰기" }).click();
    await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
    await page
      .getByRole("dialog", { name: "처음 둘러보기" })
      .getByRole("button", { name: "건너뛰기" })
      .click();
    await expect(defaultStage(page, "하린")).toBeVisible();
    await expect(anyHomeLook(page)).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/D10-after-reset.png` });
  });
});

/**
 * 홈 무대에 흰 띠가 없고, 사진 상자 경계 양쪽의 색이 이어지는지 잰다.
 * 사진 상자 자리는 사진 칸(뒤 배경 요소) 크기와 사진 원래 비율로 셈한다.
 */
async function expectStageFilled(page: Page) {
  const stage = page.getByTestId("home-stage");
  const backdrop = stage.getByTestId("home-look-backdrop");
  const frame = await backdrop.boundingBox();
  if (!frame) throw new Error("홈 화면 룩 사진 칸 크기를 재지 못했다");
  const strips = backdrop.locator("img");
  // 늘린 띠 사진을 다 받은 뒤에 잰다
  await expect
    .poll(() =>
      strips.evaluateAll((images) =>
        images.every((img) => {
          const photo = img as unknown as { complete: boolean; naturalWidth: number };
          return photo.complete && photo.naturalWidth > 0;
        }),
      ),
    )
    .toBe(true);
  const ratio = await strips.first().evaluate((img) => {
    const photo = img as unknown as { naturalWidth: number; naturalHeight: number };
    return photo.naturalWidth / photo.naturalHeight;
  });
  const photoWidth = Math.min(frame.width, frame.height * ratio);
  const margin = (frame.width - photoWidth) / 2;
  expect(margin).toBeGreaterThan(8);
  // 웹 그림 칠하기가 끝날 틈을 한 번 준다
  await page.evaluate(
    () =>
      new Promise((done) =>
        (
          globalThis as unknown as { requestAnimationFrame: (run: () => void) => void }
        ).requestAnimationFrame(() => done(null)),
      ),
  );
  const box = await stage.boundingBox();
  if (!box) throw new Error("홈 무대 크기를 재지 못했다");
  const shot = decodePng(await stage.screenshot());
  const scale = shot.width / box.width;
  const at = (x: number, y: number) => {
    const px = Math.round((frame.x - box.x + x) * scale);
    const py = Math.round((frame.y - box.y + y) * scale);
    const i = (py * shot.width + px) * 4;
    return [shot.rgba[i] ?? 0, shot.rgba[i + 1] ?? 0, shot.rgba[i + 2] ?? 0];
  };
  const differ = (a: number[], b: number[]) =>
    Math.max(...a.map((value, index) => Math.abs(value - (b[index] ?? 0))));
  // 무대 버튼이 없는 아래쪽 줄들에서, 칸 끝, 사진 경계 바로 바깥, 사진 경계 바로 안쪽을 본다
  for (const y of [frame.height * 0.68, frame.height * 0.82, frame.height * 0.95]) {
    for (const [edge, outside, inside] of [
      [2, margin - 3, margin + 3],
      [frame.width - 3, frame.width - margin + 2, frame.width - margin - 4],
    ] as const) {
      const e = at(edge, y);
      const o = at(outside, y);
      const i = at(inside, y);
      expect(Math.min(...e), `칸 끝(${edge}, ${Math.round(y)})이 흰 띠다`).toBeLessThan(245);
      expect(differ(e, o), `늘린 띠 안 색 차이(${Math.round(y)})`).toBeLessThan(12);
      expect(differ(o, i), `사진 경계 양쪽 색 차이(${Math.round(y)})`).toBeLessThan(12);
    }
  }
}
