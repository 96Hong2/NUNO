import { expect, test, type Page } from "@playwright/test";
import { pinSwitch } from "./release-scope";
import { signInWithGold } from "./server-looks";

// 앱을 쓰던 중 서버에 닿지 않게 됐을 때, 읽지 못한 값이 「없음」 이나 「꺼짐」 으로 보이지 않는지 본다.
// 기대값은 docs/plans/plan_UX27.md 의 DoD V1~V6 문장이다. 서버에 닿지 않는 상황은 API 요청을 모두 끊어 만든다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/UX27";
const API = "**/v1/**";
const UNREACHED = "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요";

const offline = (page: Page) => page.route(API, (route) => route.abort("internetdisconnected"));
const online = (page: Page) => page.unroute(API);
const live = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true }).and(page.locator(":not([inert] *)"));
const bottomTab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true });
const toast = (page: Page) => page.getByRole("alert");
/** 끊긴 채 다시 읽은 요청이 실패로 끝날 때까지 기다린다 */
const refused = (page: Page, path: string) =>
  page.waitForEvent("requestfailed", (request) => request.url().includes(path));

test("V1: 동의를 읽지 못하면 「동의하지 않음」 이라고 하지 않고, 다시 이어지면 철회 시트가 뜬다", async ({
  page,
}) => {
  await signInWithGold(page, 10);
  await page.goto("/my");
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  await offline(page);
  const failed = refused(page, "/v1/me");
  await live(page, "설정").click();
  await failed;
  const consent = live(page, /^완성 룩 만들기 동의/);
  await expect(consent).toBeVisible();
  await expect(page.getByText("동의하지 않음")).toHaveCount(0);
  await expect(live(page, /^공개 범위/)).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/V1-settings-offline.png` });
  await consent.click();
  await expect(toast(page)).toHaveText(UNREACHED);
  await expect(page).toHaveURL(/\/settings$/);

  await online(page);
  await consent.click();
  await expect(page.getByRole("dialog", { name: "동의를 철회할까요?" })).toBeVisible();
  await expect(consent).toContainText("동의함");
});

test("V2, V3: 쓰던 중 끊겨도 홈의 버튼과 「내 골드」 카드가 남는다", async ({ page }) => {
  await signInWithGold(page, 10);
  await page.goto("/home");
  const buttons = [live(page, "챌린지"), live(page, "마켓"), live(page, /^장바구니/)];
  for (const button of buttons) await expect(button).toBeVisible();
  const before = await live(page, "룩북").boundingBox();

  await bottomTab(page, "마이").click();
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  await offline(page);
  const home = refused(page, "/v1/challenges/current");
  await bottomTab(page, "홈").click();
  await home;
  for (const button of buttons) await expect(button).toBeVisible();
  expect(await live(page, "룩북").boundingBox()).toEqual(before);

  const gold = refused(page, "/v1/gold");
  await bottomTab(page, "마이").click();
  await gold;
  await expect(live(page, "내 골드 10골드")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/V3-my-offline.png` });
});

test("V3: 골드를 한 번도 읽지 못했으면 카드에 「불러오지 못했어요」 가 보인다", async ({
  page,
}) => {
  await signInWithGold(page, 10);
  await page.route("**/v1/gold", (route) => route.abort("internetdisconnected"));
  await page.goto("/my");
  await expect(live(page, "내 골드 불러오지 못했어요")).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/V3-my-gold-unread.png` });
});

test("V4: 트윈 마켓을 읽지 못하면 장바구니가 비었다고 하지 않는다", async ({ page }) => {
  await signInWithGold(page, 10);
  await page.goto("/twin-market");
  await live(page, "일자 앞머리 담기").click();
  await expect(page.getByText("장바구니 1개 20골드")).toBeVisible();
  await page.route("**/v1/market/items", (route) => route.abort("internetdisconnected"));
  await page.goto("/twin-market");
  await expect(live(page, "다시 불러오기")).toBeVisible();
  await expect(page.getByText("장바구니가 비어 있어요")).toHaveCount(0);
  await page.unroute("**/v1/market/items");
  await live(page, "다시 불러오기").click();
  await expect(page.getByText("장바구니 1개 20골드")).toBeVisible();
});

test("V5: 「이대로 입히기」 를 누른 순간 닿지 않으면 연결 실패를 알리고 동의 화면을 열지 않는다", async ({
  page,
}) => {
  await signInWithGold(page, 10);
  await page.goto("/fitting/coordi");
  await page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: "그레이 더블 울 하프코트", exact: true })
    .click();
  const make = live(page, /^이대로 입히기/);
  await expect(make).toBeVisible();

  // 계정만 끊겨 동의를 읽지 못한 경우
  await page.route("**/v1/me", (route) => route.abort("internetdisconnected"));
  await make.click();
  await expect(toast(page)).toHaveText(UNREACHED);
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await page.unroute("**/v1/me");
  await expect(toast(page)).toHaveCount(0);

  // 스위치까지 모두 끊긴 경우
  await offline(page);
  await make.click();
  await expect(toast(page)).toHaveText(UNREACHED);
  await expect(live(page, /^서버 연결 확인/)).toBeVisible();
});

test("V6: 트윈 마켓 스위치가 꺼진 것을 읽으면 「마켓」 버튼이 없어진다", async ({ page }) => {
  await signInWithGold(page, 10);
  await page.goto("/home");
  await expect(live(page, "마켓")).toBeVisible();
  await bottomTab(page, "마이").click();
  await pinSwitch(page, "twin_market", false);
  await bottomTab(page, "홈").click();
  await expect(live(page, "마켓")).toHaveCount(0);
  await expect(live(page, "챌린지")).toBeVisible();
});
