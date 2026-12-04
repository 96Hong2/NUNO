import { expect, test, type Locator, type Page } from "@playwright/test";

// 기대값은 로드맵 T9 DoD D29, D30, D32 와 plan_T9 결정 41~43, 47, 와이어프레임 v31 「피팅룸 더하기 메뉴」, 「코디 메뉴」 에서 가져온다.
test.use({ viewport: { width: 390, height: 844 } });

// 콘솔 오류가 하나라도 나면 통과가 아니다.
let consoleErrors: string[] = [];
test.beforeEach(({ page }) => {
  consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));
});
test.afterEach(() => {
  expect(consoleErrors).toEqual([]);
});

const EVIDENCE = "docs/plans/evidence/T9";
const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const tokenOf = (page: Page) =>
  page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
const NEW_NAME = "주말 나들이 코디";
const PRESET_NAMES = ["유나", "하린", "세린", "모아", "루루", "노엘"];

/** 그림이 다 받아진 뒤 찍는다 */
const imagesLoaded = (page: Page) =>
  page.waitForFunction("Array.from(document.images).every((image) => image.complete)");

const box = async (locator: Locator) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error("요소가 화면에 그려지지 않았어요");
  return rect;
};
const bottomTab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const cells = (page: Page) => page.getByRole("tablist", { name: "피팅룸 칸" });
const plusBadge = (page: Page) => page.getByRole("button", { name: "피팅룸 + 메뉴 열기" });
const plusMenu = (page: Page) => page.getByRole("dialog", { name: "피팅룸 + 메뉴" });
const COAT = "그레이 더블 울 하프코트";
const garmentCard = (page: Page, name: string) =>
  page.getByRole("list", { name: "옷 목록" }).getByRole("button", { name, exact: true });
const twinFace = (page: Page) => page.getByRole("button", { name: /, 트윈 메뉴 열기$/ });

async function openCoordi(page: Page) {
  await page.goto("/");
  await bottomTab(page, "피팅룸").click();
  await expect(page).toHaveURL("/fitting/coordi");
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
}

async function currentTwinName(page: Page): Promise<string> {
  const label = (await twinFace(page).getAttribute("aria-label")) ?? "";
  return label.replace(/, 트윈 메뉴 열기$/, "");
}

/** 지금 코디를 「내 코디」 첫 빈 칸에 담고, 담긴 칸의 이름을 돌려준다 */
async function saveCurrentOutfit(page: Page): Promise<string> {
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요");
  const menu = sheet.getByRole("button", { name: / 메뉴$/ }).first();
  const label = (await menu.getAttribute("aria-label")) ?? "";
  return label.replace(/ 메뉴$/, "");
}

test("D29: 「옷장」 칸에서 하단 얼굴 원을 누르면 「코디」 칸이 열리고, + 배지가 여는 「피팅룸 + 메뉴」 에 「새 트윈」 이 없으며 「룩북 만들기」 는 새 룩북 시트를 연다", async ({
  page,
}) => {
  await page.goto("/");
  // 홈에서는 + 배지를 두지 않는다(와이어프레임 v31: 피팅룸에 있을 때만).
  await expect(bottomTab(page, "홈")).toHaveAttribute("aria-selected", "true");
  await expect(plusBadge(page)).toHaveCount(0);

  await bottomTab(page, "피팅룸").click();
  await cells(page).getByRole("tab", { name: "옷장", exact: true }).click();
  await expect(page).toHaveURL("/fitting/closet");
  await bottomTab(page, "피팅룸").click();
  await expect(page).toHaveURL("/fitting/coordi");
  await expect(cells(page).getByRole("tab", { name: "코디", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // + 배지는 얼굴 원 오른쪽 위 테두리에 겹친다.
  // 탭 막대는 고른 아이콘과 안 고른 아이콘을 같은 자리에 겹쳐 그린다.
  const face = await box(page.getByTestId("피팅룸 트윈 얼굴").first());
  const badge = await box(plusBadge(page));
  const badgeCenter = { x: badge.x + badge.width / 2, y: badge.y + badge.height / 2 };
  expect(badgeCenter.x).toBeGreaterThan(face.x + face.width / 2);
  expect(badgeCenter.x).toBeLessThan(face.x + face.width);
  expect(badgeCenter.y).toBeGreaterThanOrEqual(face.y - 4);
  expect(badgeCenter.y).toBeLessThan(face.y + face.height / 2);

  await plusBadge(page).click();
  const menu = plusMenu(page);
  await expect(menu).toBeVisible();
  await expect(plusBadge(page)).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("button")).toHaveText([
    "옷 추가사진이나 상품 링크로 옷장에 추가해요",
    "룩북 만들기",
  ]);
  await expect(page.getByText("새 트윈")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /새 트윈/ })).toHaveCount(0);
  await expect(menu.getByText("트윈 마켓")).toHaveCount(0);
  await expect(menu.getByText("스토어에서 찾기")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D29_피팅룸_플러스메뉴.png` });

  // 배지를 다시 누르면 메뉴가 닫힌다.
  await plusBadge(page).click();
  await expect(menu).toHaveCount(0);

  // 「옷 추가」 는 옷장 칸의 「옷을 어떻게 추가할까요?」 시트를 연다.
  await plusBadge(page).click();
  await menu.getByRole("button", { name: "옷 추가", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(page).toHaveURL(/\/fitting\/closet/);
  await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/D29_플러스메뉴_옷추가시트.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toHaveCount(0);

  // 가입 전에는 서버 룩북을 만들 수 없어 「룩북 만들기」 가 「코디」 칸을 열고 알림을 띄운다.
  await plusBadge(page).click();
  await plusMenu(page).getByRole("button", { name: "룩북 만들기" }).click();
  await expect(page).toHaveURL("/fitting/coordi");
  await expect(page.getByRole("alert")).toContainText(
    "옷을 고르고 「이대로 입히기」를 누르면 룩북이 돼요",
  );

  // 가입한 뒤에는 「룩북 만들기」 가 룩북 칸의 「새 룩북」 카드와 같은 「새 룩북 만들기」 시트를 연다(UX3 Y12).
  const subject = `e2e-plus-lookbook-${crypto.randomUUID()}`;
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  await page.evaluate(
    ([who, value]) => {
      localStorage.setItem("nuno.dev-subject", who);
      localStorage.setItem("nuno.session-token", value);
    },
    [subject, token] as const,
  );
  await page.goto("/fitting/coordi");
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
  await plusBadge(page).click();
  await plusMenu(page).getByRole("button", { name: "룩북 만들기" }).click();
  await expect(page).toHaveURL(/\/fitting\/lookbook/);
  const sheet = page.getByRole("dialog", { name: "새 룩북 만들기" });
  await expect(sheet).toBeVisible();
  await page.screenshot({ path: "docs/plans/evidence/UX3/C1/Y12-3-plus-menu-new-sheet.png" });
  await sheet.getByLabel("룩북 이름").fill("출근룩");
  await sheet.getByRole("button", { name: "만들기" }).click();
  await expect(page.getByRole("alert")).toContainText("「출근룩」 룩북을 만들었어요");
  await expect(page.getByRole("button", { name: /^출근룩 룩북 보기/ })).toContainText("룩 0개");
});

test("D30: 「내 코디」 카드의 메뉴 버튼은 그 코디 이름이 제목인 「코디 메뉴」 를 열고, 이름을 바꾸면 카드 이름도 바뀐다", async ({
  page,
}) => {
  await openCoordi(page);
  const title = await saveCurrentOutfit(page);
  const mySheet = page.getByRole("dialog", { name: "내 코디" });
  await mySheet.getByRole("button", { name: `${title} 메뉴`, exact: true }).click();

  const menu = page.getByRole("dialog", { name: title, exact: true });
  await expect(menu.getByRole("heading", { name: title, exact: true })).toBeVisible();
  // 화면 안 시트가 열려 있는 동안 + 배지는 시트 위에 겹치지 않게 숨는다.
  await expect(plusBadge(page)).toHaveCount(0);
  await expect(menu.getByRole("textbox", { name: "코디 이름" })).toHaveValue(title);
  await imagesLoaded(page);
  await expect(menu.getByRole("button", { name: "닫기" })).toBeVisible();
  await expect(menu.getByRole("button").filter({ hasText: /\S/ })).toHaveText([
    "이름 바꾸기",
    "다른 트윈에 입히기",
    "이대로 입히기완성 룩 만들기",
    "삭제",
  ]);
  await page.screenshot({ path: `${EVIDENCE}/D30_코디메뉴.png` });

  await menu.getByRole("textbox", { name: "코디 이름" }).fill(NEW_NAME);
  await menu.getByRole("button", { name: "이름 바꾸기" }).click();
  await expect(page.getByRole("alert")).toContainText("이름을 바꿨어요");
  await expect(menu).toHaveCount(0);
  await expect(
    mySheet.getByRole("button", { name: `${NEW_NAME} 메뉴`, exact: true }),
  ).toBeVisible();
  await expect(mySheet.getByText(NEW_NAME, { exact: true })).toBeVisible();
  await expect(mySheet.getByRole("button", { name: `${title} 메뉴`, exact: true })).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D30_이름바꾼_내코디카드.png` });

  // 「내 코디」 시트를 닫으면 + 배지가 다시 보인다.
  await mySheet.getByRole("button", { name: "닫기" }).first().click();
  await expect(mySheet).toHaveCount(0);
  await expect(plusBadge(page)).toBeVisible();

  // 새로고침해도 바꾼 이름이 남는다.
  await page.reload();
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await expect(mySheet.getByText(NEW_NAME, { exact: true })).toBeVisible();
});

test("「코디 메뉴」 의 「다른 트윈에 입히기」 는 지금 트윈을 뺀 다섯 얼굴에서 고른 트윈으로 바꿔 같은 코디를 입힌다", async ({
  page,
}) => {
  await openCoordi(page);
  const before = await currentTwinName(page);
  // 코트 한 벌만 입힌 코디를 담는다.
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await garmentCard(page, COAT).click();
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
  const title = await saveCurrentOutfit(page);
  const mySheet = page.getByRole("dialog", { name: "내 코디" });
  await mySheet.getByRole("button", { name: `${title} 메뉴`, exact: true }).click();
  const menu = page.getByRole("dialog", { name: title, exact: true });
  await menu.getByRole("button", { name: "다른 트윈에 입히기" }).click();

  const twins = menu.getByRole("group", { name: "입힐 트윈" }).getByRole("button");
  await expect(twins).toHaveCount(5);
  await expect(twins).toHaveText(PRESET_NAMES.filter((name) => name !== before));
  const target = PRESET_NAMES.find((name) => name !== before) ?? "";
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D30_다른트윈에입히기.png` });
  await twins.filter({ hasText: target }).click();

  await expect(page.getByRole("alert")).toContainText(`${target}에게 입혔어요`);
  await expect(menu).toHaveCount(0);
  await expect(mySheet).toHaveCount(0);
  await expect(twinFace(page)).toHaveAccessibleName(`${target}, 트윈 메뉴 열기`);
  // 새 트윈 무대에 담은 코디(코트 한 벌)가 그대로 입혀져 있다.
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
  await expect(page.getByTestId("stage-piece")).toHaveCount(1);
  await expect(garmentCard(page, COAT)).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: `${EVIDENCE}/D30_다른트윈에입힌뒤_무대.png` });
});

test("「코디 메뉴」 의 「이대로 입히기」 는 그 코디를 무대에 올리고 「이대로 입히기」 흐름을 연다", async ({
  page,
}) => {
  await openCoordi(page);
  const title = await saveCurrentOutfit(page);
  // 무대를 비워 두고, 메뉴의 「이대로 입히기」 가 담은 코디를 다시 올리는지 본다.
  await page
    .getByRole("dialog", { name: "내 코디" })
    .getByRole("button", { name: "닫기" })
    .first()
    .click();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await expect(page.getByRole("button", { name: "입은 옷이 없어요" })).toBeVisible();

  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await page
    .getByRole("dialog", { name: "내 코디" })
    .getByRole("button", { name: `${title} 메뉴`, exact: true })
    .click();
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: /^이대로 입히기/ })
    .click();

  // 가입하지 않은 기기라 무대 단추와 같이 가입 시트가 열린다.
  await expect(
    page.getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "옷 비우기" })).toBeVisible();
});

test("「이대로 입히기」 스위치가 꺼져 무대 단추가 숨으면 「코디 메뉴」 에도 「이대로 입히기」 줄이 없다", async ({
  page,
}) => {
  // 이 브라우저에만 스위치가 꺼진 응답을 준다. 서버 스위치를 바꾸면 나란히 도는 다른 시험이 흔들린다.
  await page.route("**/v1/feature-switches", (route) =>
    route.fulfill({
      json: {
        switches: [
          { key: "generate_look", enabled: false },
          { key: "charge_gold", enabled: true },
        ],
      },
    }),
  );
  await openCoordi(page);
  await expect(page.getByRole("button", { name: "이대로 입히기", exact: true })).toHaveCount(0);
  const title = await saveCurrentOutfit(page);
  await page
    .getByRole("dialog", { name: "내 코디" })
    .getByRole("button", { name: `${title} 메뉴`, exact: true })
    .click();
  const menu = page.getByRole("dialog", { name: title, exact: true });
  await expect(menu.getByRole("button").filter({ hasText: /\S/ })).toHaveText([
    "이름 바꾸기",
    "다른 트윈에 입히기",
    "삭제",
  ]);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D30_코디메뉴_스위치꺼짐.png` });
});

test("만드는 중인 완성 룩이 있으면 「코디 메뉴」 의 「이대로 입히기」 는 무대 코디를 바꾸지 않고 알림만 띄운다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openCoordi(page);
  // 기본 코디를 「내 코디」 에 담아 두고, 무대에는 코트 한 벌만 입힌다.
  const title = await saveCurrentOutfit(page);
  const mySheet = page.getByRole("dialog", { name: "내 코디" });
  await mySheet.getByRole("button", { name: "닫기" }).first().click();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await garmentCard(page, COAT).click();
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();

  // 가입하고 동의한 뒤 무료 장으로 접수하고, 만드는 화면을 닫아 무대로 돌아온다.
  await page.getByRole("button", { name: "이대로 입히기", exact: true }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "완성 룩을 만들기 전에 확인해 주세요" }),
  ).toBeVisible();
  // 가짜 공급사는 지연이 없으면 1초 안에 끝난다. 작업 화면이 첫 조회부터 결과로 열리면 「만드는 중」 이 그려지지 않는다.
  // 메뉴를 누르는 동안 작업이 끝나지 않게 이 계정의 가짜 공급사를 20초 늦춘다.
  const provider = await page.request.post(`${API_URL}/v1/dev/provider`, {
    headers: { Authorization: `Bearer ${await tokenOf(page)}` },
    data: { mode: "succeed", delayMs: 20_000 },
  });
  expect(provider.ok()).toBe(true);
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).click();
  await expect(
    page.getByRole("button", { name: /^(완성 룩 만드는 중|완성된 룩 보기)$/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await mySheet.getByRole("button", { name: `${title} 메뉴`, exact: true }).click();
  await page
    .getByRole("dialog", { name: title, exact: true })
    .getByRole("button", { name: /^이대로 입히기/ })
    .click();

  await expect(page.getByRole("alert")).toContainText("만든 완성 룩을 먼저 확인해 주세요");
  await expect(page).toHaveURL("/fitting/coordi");
  await expect(page.getByRole("dialog", { name: "완성 룩 만들기" })).toHaveCount(0);
  // 무대 코디는 코트 한 벌 그대로다.
  await expect(page.getByTestId("stage-piece")).toHaveCount(1);
  await expect(page.getByRole("button", { name: `무대의 ${COAT}` })).toBeVisible();
});

test("D32: 「트윈」 칸, 「내 트윈」 시트, 「트윈 바꾸기」 시트, 「피팅룸 + 메뉴」 에 새 트윈을 만드는 버튼이 없다", async ({
  page,
}) => {
  const newTwinButtons = page.getByRole("button", { name: /새 트윈|트윈 만들기|트윈 추가/ });

  // 홈 무대 「트윈 바꾸기」 시트는 기본 트윈 여섯만 고른다.
  await page.goto("/");
  await page.getByRole("button", { name: "트윈 바꾸기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "트윈 바꾸기" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "트윈" }).getByRole("radio")).toHaveText(
    PRESET_NAMES,
  );
  await expect(newTwinButtons).toHaveCount(0);
  await expect(page.getByText("새 트윈")).toHaveCount(0);
  // 시트가 아래에서 다 올라온 뒤 찍는다.
  await expect(page.getByRole("radio", { name: "노엘" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D32_트윈바꾸기_새트윈없음.png` });
  await page.getByRole("button", { name: "닫기" }).last().click();
  await expect(page.getByRole("heading", { name: "트윈 바꾸기" })).toHaveCount(0);

  await openCoordi(page);

  // 코디 칸 트윈 얼굴은 「내 트윈」 시트를 연다. 얼굴 여섯은 기본 트윈 여섯이다.
  await twinFace(page).click();
  const myTwin = page.getByRole("dialog", { name: "내 트윈" });
  await expect(myTwin.getByRole("heading", { name: "내 트윈" })).toBeVisible();
  await expect(myTwin.getByRole("group", { name: "트윈 목록" }).getByRole("button")).toHaveCount(
    PRESET_NAMES.length,
  );
  for (const name of PRESET_NAMES)
    await expect(myTwin.getByText(name, { exact: true })).toBeVisible();
  await expect(newTwinButtons).toHaveCount(0);
  await expect(page.getByText("새 트윈")).toHaveCount(0);
  // 시트가 아래에서 다 올라온 뒤 찍는다.
  await expect(myTwin.getByRole("button", { name: "트윈 꾸미기" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(400);
  await imagesLoaded(page);
  await page.screenshot({ path: `${EVIDENCE}/D32_내트윈_새트윈없음.png` });
  await myTwin.getByRole("button", { name: "닫기" }).click();
  await expect(myTwin).toHaveCount(0);

  await plusBadge(page).click();
  await expect(plusMenu(page)).toBeVisible();
  await expect(newTwinButtons).toHaveCount(0);
  await plusBadge(page).click();

  await cells(page).getByRole("tab", { name: "트윈", exact: true }).click();
  await expect(page).toHaveURL("/fitting/twin");
  await expect(newTwinButtons).toHaveCount(0);
  await expect(page.getByText("새 트윈")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D32_트윈칸_새트윈없음.png` });
});
