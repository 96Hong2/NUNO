import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";

// 액세서리 「착용 위치」. 기대값은 로드맵 DoD 와 계획 결정에서 가져온다.
// 2차 출시 범위에서만 칸이 보이고 처음 값은 「머리」, 무대는 고른 자리에 그린다.
// 자리 기준은 트윈 몸 점(landmarks.json)이다: 목은 어깨 높이, 손은 손목 높이, 다리는 엉덩이와 발목 사이, 머리는 그보다 위.
// 1차 출시 범위에서 넣은 액세서리는 착용 위치가 없어 무대에 그리지 않는다.
const EVIDENCE = "docs/plans/evidence/T16";
const FIXTURES = "e2e/fixtures/garments";
/** 몸 점 기준에서 벗어나도 되는 폭(사진 높이 비율) */
const TOLERANCE = 0.05;

test.use({ viewport: { width: 390, height: 844 } });

const toast = (page: Page) => page.getByRole("alert");
const spotField = (page: Page) => page.getByRole("group", { name: "착용 위치" });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("화면에 그려지지 않았다");
  return found;
}

/** 그림 비율을 읽은 뒤 자리가 멈출 때까지 기다린 상자 */
async function settledBox(locator: Locator) {
  let last = await box(locator);
  for (let i = 0; i < 20; i += 1) {
    await locator.page().waitForTimeout(250);
    const next = await box(locator);
    if (Math.abs(next.y - last.y) < 0.5 && Math.abs(next.height - last.height) < 0.5) return next;
    last = next;
  }
  return last;
}

/** 트윈 사진 그림 주소에서 트윈 키를 읽어 그 트윈의 몸 점을 연다 */
async function bodyPoints(photoImage: Locator) {
  const src = (await photoImage.getAttribute("src")) ?? "";
  const twin = /twins(?:\/|%2F)(\w+)(?:\/|%2F)base/i.exec(src)?.[1];
  if (!twin) throw new Error(`트윈 사진 주소에서 트윈을 찾지 못했다: ${src}`);
  const { pose } = JSON.parse(
    readFileSync(`apps/mobile/assets/twins/${twin}/landmarks.json`, "utf8"),
  ) as { pose: number[][] };
  const y = (index: number) => pose[index]?.[1] ?? 0;
  return {
    shoulder: (y(11) + y(12)) / 2,
    wrist: Math.min(y(15), y(16)),
    hip: (y(23) + y(24)) / 2,
    ankle: (y(27) + y(28)) / 2,
  };
}

/** 사진 위 옷 상자의 세로 가운데(사진 높이 비율) */
function centerRatio(
  piece: { y: number; height: number },
  photo: { y: number; height: number },
): number {
  return (piece.y + piece.height / 2 - photo.y) / photo.height;
}

/** 옷장 「옷 추가」 에서 견본 사진을 골라 3 / 4 에 와서 이름을 적고 종류를 고른다 */
async function openInfo(page: Page, file: string, name: string, category: string) {
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(file);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("textbox", { name: "이름" }).fill(name);
  await pickCategory(page, category);
}

/** 종류 칩은 같은 칩을 다시 누르면 꺼진다. 다른 칩을 먼저 눌러 사진으로 채운 종류와 상관없이 고른다 */
async function pickCategory(page: Page, category: string) {
  await page
    .getByRole("button", { name: category === "신발" ? "가방" : "신발", exact: true })
    .click();
  await page.getByRole("button", { name: category, exact: true }).click();
}

/** 3 / 4 「다음」 부터 「내 옷에 추가」, 「이 옷으로 코디하기」 까지 */
async function finishAndWear(page: Page) {
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
}

async function addAccessory(page: Page, file: string, name: string, spot: string) {
  await openInfo(page, file, name, "액세서리");
  await spotField(page).getByRole("button", { name: spot, exact: true }).click();
  await finishAndWear(page);
  await expect(page.getByRole("button", { name: `무대의 ${name}` })).toBeVisible();
}

test("D3: 서버 스위치가 켜져 있으면 3 / 4 종류 「액세서리」 아래에 「착용 위치」 칸이 보인다", async ({
  page,
}) => {
  await page.goto("/");
  await openInfo(page, `${FIXTURES}/hood-muffler.jpg`, "후드 머플러", "액세서리");
  await expect(spotField(page)).toBeVisible();
  await expect(spotField(page).getByRole("button")).toHaveText(["머리", "눈", "목", "손", "다리"]);
  await page.screenshot({ path: `${EVIDENCE}/D3-scope-second-spot-field.png` });
});

for (const [scope, label] of [
  ["first", "스위치 응답이 꺼짐"],
  ["unread", "스위치 요청이 끊김"],
] as const) {
  test(`D3: ${label}이면 3 / 4 에서 종류 「액세서리」 를 골라도 「착용 위치」 칸이 없다`, async ({
    page,
  }) => {
    await pinReleaseScope(page, scope);
    await page.goto("/");
    await openInfo(page, `${FIXTURES}/hood-muffler.jpg`, "후드 머플러", "액세서리");
    await expect(page.getByRole("button", { name: "액세서리", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // 범위 값을 읽을 틈을 둔 뒤에도 칸이 없다.
    await page.waitForTimeout(1500);
    await expect(page.getByText("착용 위치")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/D3-scope-${scope}-no-field.png` });
  });
}

test("D7: 「머리」 가 골라져 있고, 「목」 을 고르면 4 / 4 에서 옷이 어깨 높이에 놓이며, 종류를 「상의」 로 바꾸면 칸이 사라진다", async ({
  page,
}) => {
  await page.goto("/");
  await openInfo(page, `${FIXTURES}/hood-muffler.jpg`, "후드 머플러", "액세서리");
  const field = spotField(page);
  await expect(field.getByRole("button", { name: "머리", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await field.getByRole("button", { name: "목", exact: true }).click();
  await expect(field.getByRole("button", { name: "목", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: `${EVIDENCE}/D7-info-neck.png` });

  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "트윈에 맞춰 보세요" })).toBeVisible();
  const garment = page.getByRole("img", { name: "맞춰 보는 옷" }).first();
  // 뒤에 쌓인 화면의 트윈 사진은 보이지 않는다. 이 화면 무대의 트윈 사진만 고른다.
  const photoImage = page.locator('img[src*="base"]:visible').last();
  await expect(photoImage).toBeVisible();
  const points = await bodyPoints(photoImage);
  const photo = await box(photoImage);
  const center = centerRatio(await settledBox(garment), photo);
  expect(Math.abs(center - points.shoulder)).toBeLessThanOrEqual(TOLERANCE);
  await page.screenshot({ path: `${EVIDENCE}/D7-fit-neck.png` });

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await pickCategory(page, "상의");
  await expect(page.getByText("착용 위치")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D7-info-top-no-field.png` });
});

test("D8: 「머리」, 「목」, 「손」, 「다리」 액세서리가 코디 무대의 각 자리에 그려지고, 「내 코디」 로 저장해 다시 불러와도 같은 자리다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await page.goto("/");
  await addAccessory(page, `${FIXTURES}/beads-beanie.jpg`, "비즈 비니", "머리");
  await addAccessory(page, `${FIXTURES}/hood-muffler.jpg`, "후드 머플러", "목");
  await addAccessory(page, `${FIXTURES}/hobo-bag.jpg`, "가죽 장갑", "손");

  const photoImage = page.getByRole("img", { name: "트윈 기본 사진" }).locator("img");
  const points = await bodyPoints(photoImage);
  const centers = async () => {
    const photo = await box(photoImage);
    const of = async (name: string) =>
      centerRatio(await settledBox(page.getByRole("button", { name: `무대의 ${name}` })), photo);
    return {
      head: await of("비즈 비니"),
      neck: await of("후드 머플러"),
      hands: await of("가죽 장갑"),
    };
  };
  const worn = await centers();
  expect(worn.head).toBeLessThan(worn.neck);
  expect(worn.neck).toBeLessThan(worn.hands);
  expect(worn.head).toBeLessThan(points.shoulder - TOLERANCE);
  expect(Math.abs(worn.neck - points.shoulder)).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(worn.hands - points.wrist)).toBeLessThanOrEqual(TOLERANCE);
  await expect(page.getByText("미리보기에 안 보여요")).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D8-stage-head-neck-hands.png` });

  // 「내 코디」 로 저장하고 비운 뒤 다시 불러와도 같은 자리다.
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const my = page.getByRole("dialog", { name: "내 코디" });
  await my.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(toast(page)).toContainText("내 코디에 저장했어요");
  await my.getByRole("button", { name: "닫기" }).first().click();
  await expect(my).toHaveCount(0);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("button", { name: "무대의 후드 머플러" })).toHaveCount(0);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await my
    .getByRole("button", { name: /코디 입히기$/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "무대의 후드 머플러" })).toBeVisible();
  const loaded = await centers();
  for (const key of ["head", "neck", "hands"] as const) {
    expect(Math.abs(loaded[key] - worn[key])).toBeLessThanOrEqual(0.005);
  }
  await page.screenshot({ path: `${EVIDENCE}/D8-stage-saved-reloaded.png` });

  // 액세서리는 셋까지라 넷째 「다리」 를 입히면 먼저 넣은 비니가 빠진다.
  await addAccessory(page, `${FIXTURES}/knit-stripe.jpg`, "니트 레그워머", "다리");
  const photo = await box(photoImage);
  const legs = centerRatio(
    await settledBox(page.getByRole("button", { name: "무대의 니트 레그워머" })),
    photo,
  );
  expect(legs).toBeGreaterThan(points.hip);
  expect(legs).toBeLessThan(points.ankle);
  await page.screenshot({ path: `${EVIDENCE}/D8-stage-legwear.png` });
});

test("D9: 1차 출시 범위에서는 「착용 위치」 칸 없이 담기고, 그 액세서리는 무대에 그리지 않고 「미리보기에 안 보여요」 를 띄운다", async ({
  page,
}) => {
  await pinReleaseScope(page, "first");
  await page.goto("/");
  await openInfo(page, `${FIXTURES}/beads-beanie.jpg`, "비즈 비니", "액세서리");
  await page.waitForTimeout(1500);
  await expect(page.getByText("착용 위치")).toHaveCount(0);
  await finishAndWear(page);
  await expect(toast(page)).toHaveText("비즈 비니는 미리보기에 안 보여요");
  await expect(page.getByRole("button", { name: "무대의 비즈 비니" })).toHaveCount(0);
  await page.screenshot({ path: `${EVIDENCE}/D9-scope-first-hidden.png` });
});

test("D9: 2차 출시 범위에서 「다리」 를 고른 뒤 뒤로 갔다가 다시 3 / 4 로 오면 「다리」 가 남아 있다", async ({
  page,
}) => {
  await page.goto("/");
  await openInfo(page, `${FIXTURES}/knit-stripe.jpg`, "니트 레그워머", "액세서리");
  await spotField(page).getByRole("button", { name: "다리", exact: true }).click();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  // 2 / 4 「다음」 은 누른 뒤 0.6초 동안 다시 받지 않는다(연타 막기).
  await page.waitForTimeout(700);
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await expect(spotField(page).getByRole("button", { name: "다리", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: `${EVIDENCE}/D9-spot-kept-after-back.png` });
});

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;

test("D8: 「목」 액세서리는 「이대로 입히기」 만드는 중 화면과 옷 상세 「치수 수정」 에서도 어깨 높이에 놓인다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await addAccessory(page, `${FIXTURES}/hood-muffler.jpg`, "후드 머플러", "목");

  // 가입, 동의 뒤 가짜 공급사가 늦게 답하게 해 두고 접수한다.
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  const token = await page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  const mode = await page.request.post(`${API_URL}/v1/dev/provider`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { mode: "succeed", delayMs: 60_000 },
  });
  expect(mode.ok()).toBe(true);
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  // 만드는 중 화면의 무대 그림 묶음은 처음 열 때 개발 서버가 따로 묶는다. 캐시가 빈 CI 에서 4초 넘게 걸린다.
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible({
    timeout: 20_000,
  });

  // 새로 열면 접수 때 무대 그림이 없어 입력 목록과 옷장에서 무대를 다시 그린다.
  await page.goto(page.url());
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible();
  const making = page.getByTestId("coordi-stage-box");
  const makingPhoto = making.getByRole("img", { name: "트윈 기본 사진" }).locator("img");
  const muffler = making.getByLabel("무대의 후드 머플러");
  await expect(muffler).toBeVisible();
  const makingPoints = await bodyPoints(makingPhoto);
  const makingCenter = centerRatio(await settledBox(muffler), await box(makingPhoto));
  expect(Math.abs(makingCenter - makingPoints.shoulder)).toBeLessThanOrEqual(TOLERANCE);
  await page.screenshot({ path: `${EVIDENCE}/D8-making-neck.png` });

  // 옷 상세 「입력한 사이즈와 치수」 의 「수정」 으로 연 「치수 수정」 도 목 자리 상자로 맞춘다.
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "후드 머플러", exact: true }).click();
  await expect(page.getByRole("heading", { name: "후드 머플러" })).toBeVisible();
  await page.getByRole("button", { name: "수정", exact: true }).click();
  await expect(page.getByRole("heading", { name: "치수 수정" })).toBeVisible();
  const garment = page.getByRole("img", { name: "맞춰 보는 옷" }).first();
  const photoImage = page.locator('img[src*="base"]:visible').last();
  await expect(photoImage).toBeVisible();
  const points = await bodyPoints(photoImage);
  const center = centerRatio(await settledBox(garment), await box(photoImage));
  expect(Math.abs(center - points.shoulder)).toBeLessThanOrEqual(TOLERANCE);
  await page.screenshot({ path: `${EVIDENCE}/D8-fit-edit-neck.png` });
});
