import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";

// 「옷 조정」 의 「착용 방식」. 기대값은 plan_UX12 DoD K1~K8 에서 가져온다.
// 상자 자리는 트윈 사진 대비 비율로 잰다. 「옷 조정」 무대와 코디 무대는 크기가 달라 px 로 견주지 않는다.
// 눈 높이는 그 트윈 landmarks.json 의 두 눈(몸 점 2, 5) 높이 평균이다.
const EVIDENCE = "docs/plans/evidence/UX12";
const FIXTURES = "e2e/fixtures/garments";
const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
// 시험 기기의 대표 트윈 하린의 처음 코디에 든 옷
const COAT = "차콜 더플 숏코트";
const BAG = "블랙 스웨이드 벨트 바게트백";
const GLASSES = "블랙 선글라스";
const BAG_CHIPS = [
  "크로스로 메기",
  "한쪽 어깨에 메기",
  "백팩으로 메기",
  "한 손에 들기",
  "두 손으로 들기",
];
const EYEWEAR_CHIPS = ["눈에 쓰기", "머리 위에 올려 쓰기"];

test.use({ viewport: { width: 402, height: 874 } });
test.beforeAll(() => mkdirSync(EVIDENCE, { recursive: true }));

interface PhotoRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 하린 두 눈 높이(사진 높이 비율) */
const EYE_Y = (() => {
  const { pose } = JSON.parse(
    readFileSync("apps/mobile/assets/twins/harin/landmarks.json", "utf8"),
  ) as { pose: number[][] };
  return ((pose[2]?.[1] ?? Number.NaN) + (pose[5]?.[1] ?? Number.NaN)) / 2;
})();

const toast = (page: Page) => page.getByRole("alert");
const coordiStage = (page: Page) => page.getByTestId("coordi-stage-box");
const adjustStage = (page: Page) => page.getByTestId("adjust-stage");
const wearGroup = (page: Page) => page.getByRole("group", { name: "착용 방식" });
const wearChip = (page: Page, name: string) =>
  wearGroup(page).getByRole("button", { name, exact: true });
const pick = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "입은 옷" }).getByRole("radio", { name, exact: true });

/** 무대(stage) 안 옷 상자를 트윈 사진 대비 비율로 낸다. 그림 비율을 읽어 자리가 멈출 때까지 기다린다 */
async function photoRect(stage: Locator, name: string): Promise<PhotoRect> {
  const photo = stage.getByRole("img", { name: "트윈 기본 사진" }).locator("img");
  const piece = stage.getByTestId("stage-piece").and(stage.getByLabel(`무대의 ${name}`, { exact: true }));
  await expect(piece).toBeVisible();
  const measure = async () => {
    const [p, b] = [await photo.boundingBox(), await piece.boundingBox()];
    if (!p || !b) throw new Error("옷 상자나 트윈 사진이 화면에 없어요");
    return {
      x: (b.x - p.x) / p.width,
      y: (b.y - p.y) / p.height,
      width: b.width / p.width,
      height: b.height / p.height,
    };
  };
  let last = await measure();
  for (let i = 0; i < 20; i += 1) {
    await stage.page().waitForTimeout(250);
    const next = await measure();
    if (Math.abs(next.y - last.y) < 0.0005 && Math.abs(next.height - last.height) < 0.0005) {
      return next;
    }
    last = next;
  }
  return last;
}

const middleY = (rect: PhotoRect) => rect.y + rect.height / 2;
const bottomOf = (rect: PhotoRect) => rect.y + rect.height;

function expectSameRect(actual: PhotoRect, expected: PhotoRect, tolerance: number) {
  for (const key of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(actual[key] - expected[key]), key).toBeLessThanOrEqual(tolerance);
  }
}

/** 눈에 쓴 자리: 상자 세로 가운데가 두 눈 높이에서 사진 높이 2% 안 */
function expectOnEyes(rect: PhotoRect) {
  expect(Math.abs(middleY(rect) - EYE_Y)).toBeLessThanOrEqual(0.02);
}

/** 머리 위에 올린 자리: 상자 아래 끝이 두 눈보다 사진 높이 1% 넘게 위이고, 위 끝은 사진 안 */
function expectOnHead(rect: PhotoRect) {
  expect(bottomOf(rect)).toBeLessThan(EYE_Y - 0.01);
  expect(rect.y).toBeGreaterThanOrEqual(0);
}

async function expectPressed(page: Page, labels: readonly string[], pressed: string | null) {
  await expect(wearGroup(page).getByRole("button")).toHaveText([...labels]);
  for (const label of labels) {
    await expect(wearChip(page, label)).toHaveAttribute(
      "aria-pressed",
      label === pressed ? "true" : "false",
    );
  }
}

/** 옷장 「옷 추가」 에서 선글라스 사진을 넣고, 착용 위치 「눈」 으로 담아 코디 무대에 입힌다 */
async function addSunglasses(page: Page, evidence?: string) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "옷장" }).click();
  await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
    .getByRole("button", { name: "앨범에서 고르기" })
    .click();
  await (await chooser).setFiles(`${FIXTURES}/sunglasses.jpg`);
  await expect(page.getByRole("heading", { name: "배경을 지웠어요" })).toBeVisible();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("heading", { name: "어떤 옷인가요?" })).toBeVisible();
  await page.getByRole("textbox", { name: "이름" }).fill(GLASSES);
  // 종류 칩은 같은 칩을 다시 누르면 꺼진다. 다른 칩을 먼저 눌러 사진으로 채운 종류와 상관없이 고른다.
  await page.getByRole("button", { name: "신발", exact: true }).click();
  await page.getByRole("button", { name: "액세서리", exact: true }).click();
  const spot = page.getByRole("group", { name: "착용 위치" });
  await expect(spot.getByRole("button")).toHaveText(["머리", "눈", "목", "손", "다리"]);
  await spot.getByRole("button", { name: "눈", exact: true }).click();
  await expect(spot.getByRole("button", { name: "눈", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  if (evidence) await page.screenshot({ path: `${EVIDENCE}/${evidence}` });
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
  await expect(page.getByRole("button", { name: `무대의 ${GLASSES}` })).toBeVisible();
}

async function openAdjust(page: Page) {
  await page.getByRole("button", { name: "조정하기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "옷 조정" })).toBeVisible();
  await expect(page.getByTestId("adjust-selection")).toBeVisible();
}

async function finishAdjust(page: Page, button: "완료" | "취소") {
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page).toHaveURL(/\/fitting\/coordi/);
  await expect(page.getByRole("heading", { name: "옷 조정" })).toHaveCount(0);
}

test("K1~K5: 선글라스는 「눈」 자리에 놓이고, 「옷 조정」 에서 가방과 아이웨어 착용 방식을 고르고 풀고 되돌린다", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  // K1: 착용 위치 칩 다섯, 코디 무대의 선글라스는 두 눈 높이
  await addSunglasses(page, "K1-spot-eyes.png");
  const worn = await photoRect(coordiStage(page), GLASSES);
  expectOnEyes(worn);
  await page.screenshot({ path: `${EVIDENCE}/K1-coordi-on-eyes.png` });

  // K2: 선글라스를 고르면 칩 둘, 「눈에 쓰기」 가 눌려 있고 다시 눌러도 그대로다.
  await openAdjust(page);
  await pick(page, GLASSES).click();
  await expectPressed(page, EYEWEAR_CHIPS, "눈에 쓰기");
  const coatWithChips = await photoRect(adjustStage(page), COAT);
  await wearChip(page, "눈에 쓰기").click();
  await expectPressed(page, EYEWEAR_CHIPS, "눈에 쓰기");
  expectOnEyes(await photoRect(adjustStage(page), GLASSES));
  await page.screenshot({ path: `${EVIDENCE}/K2-adjust-eyewear-chips.png` });
  // 숏코트를 고르면 칩이 없고 무대 크기는 그대로라 숏코트 상자도 그대로다.
  await pick(page, COAT).click();
  await expect(wearGroup(page)).toHaveCount(0);
  expectSameRect(await photoRect(adjustStage(page), COAT), coatWithChips, 0.002);
  await page.screenshot({ path: `${EVIDENCE}/K2-adjust-coat-no-chips.png` });

  // K3: 「머리 위에 올려 쓰기」 는 이마 위 머리로 올리고, 「완료」 뒤 코디 무대도 같다.
  await pick(page, GLASSES).click();
  await wearChip(page, "머리 위에 올려 쓰기").click();
  await expectPressed(page, EYEWEAR_CHIPS, "머리 위에 올려 쓰기");
  expectOnHead(await photoRect(adjustStage(page), GLASSES));
  await page.screenshot({ path: `${EVIDENCE}/K3-adjust-on-head.png` });
  await finishAdjust(page, "완료");
  const onHead = await photoRect(coordiStage(page), GLASSES);
  expectOnHead(onHead);
  await page.screenshot({ path: `${EVIDENCE}/K3-coordi-on-head.png` });
  // 「눈에 쓰기」 로 바꾸고 「취소」 하면 코디 무대는 그대로 머리 위다.
  await openAdjust(page);
  await pick(page, GLASSES).click();
  await wearChip(page, "눈에 쓰기").click();
  expectOnEyes(await photoRect(adjustStage(page), GLASSES));
  await finishAdjust(page, "취소");
  expectSameRect(await photoRect(coordiStage(page), GLASSES), onHead, 0.005);

  // K4: 바게트백은 칩 다섯, 처음에는 눌린 칩이 없고, 같은 칩을 다시 누르면 풀린다. 가방 자리는 그대로다.
  await openAdjust(page);
  await pick(page, BAG).click();
  await expectPressed(page, BAG_CHIPS, null);
  const bagBefore = await photoRect(adjustStage(page), BAG);
  await wearChip(page, "크로스로 메기").click();
  await expectPressed(page, BAG_CHIPS, "크로스로 메기");
  expectSameRect(await photoRect(adjustStage(page), BAG), bagBefore, 0.002);
  await page.screenshot({ path: `${EVIDENCE}/K4-adjust-bag-cross.png` });
  await wearChip(page, "크로스로 메기").click();
  await expectPressed(page, BAG_CHIPS, null);
  expectSameRect(await photoRect(adjustStage(page), BAG), bagBefore, 0.002);

  // K5: 「초기화」 는 아이웨어를 「눈에 쓰기」 로, 가방을 고르지 않은 처음 값으로 돌린다.
  await wearChip(page, "한 손에 들기").click();
  await pick(page, GLASSES).click();
  await expectPressed(page, EYEWEAR_CHIPS, "머리 위에 올려 쓰기");
  await page.getByRole("button", { name: "초기화" }).click();
  await expectPressed(page, EYEWEAR_CHIPS, "눈에 쓰기");
  expectOnEyes(await photoRect(adjustStage(page), GLASSES));
  await pick(page, BAG).click();
  await expectPressed(page, BAG_CHIPS, "한 손에 들기");
  await page.getByRole("button", { name: "초기화" }).click();
  await expectPressed(page, BAG_CHIPS, null);
  await page.screenshot({ path: `${EVIDENCE}/K5-adjust-reset.png` });
  await finishAdjust(page, "취소");
  expect(errors).toEqual([]);
});

test("K6~K8: 고른 착용 방식이 「이대로 입히기」 입력 목록, 「내 코디」, 룩북 다시 입히기에 남는다", async ({
  page,
}) => {
  test.setTimeout(300_000);
  const jobs: { items: { id: string; slot?: string; layer?: number; wear?: string }[] }[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST" || new URL(request.url()).pathname !== "/v1/generation-jobs") {
      return;
    }
    const body = request.postDataJSON() as { manifest: (typeof jobs)[number] };
    jobs.push(body.manifest);
  });

  await addSunglasses(page);
  await openAdjust(page);
  await pick(page, BAG).click();
  await wearChip(page, "크로스로 메기").click();
  await pick(page, GLASSES).click();
  await wearChip(page, "머리 위에 올려 쓰기").click();
  await finishAdjust(page, "완료");

  // K7: 「내 코디」 에 담고 비운 뒤 다시 입혀도 착용 방식과 머리 위 자리가 남는다. 새로 고쳐도 같다.
  const expectKept = async (evidence: string) => {
    expectOnHead(await photoRect(coordiStage(page), GLASSES));
    await openAdjust(page);
    await pick(page, BAG).click();
    await expectPressed(page, BAG_CHIPS, "크로스로 메기");
    await pick(page, GLASSES).click();
    await expectPressed(page, EYEWEAR_CHIPS, "머리 위에 올려 쓰기");
    expectOnHead(await photoRect(adjustStage(page), GLASSES));
    await page.screenshot({ path: `${EVIDENCE}/${evidence}` });
    await finishAdjust(page, "취소");
  };
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  const my = page.getByRole("dialog", { name: "내 코디" });
  await my.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(toast(page)).toContainText("내 코디에 저장했어요");
  await my.getByRole("button", { name: "닫기" }).first().click();
  await expect(my).toHaveCount(0);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page.getByRole("button", { name: "내 코디", exact: true }).click();
  await my
    .getByRole("button", { name: /코디 입히기$/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: `무대의 ${GLASSES}` })).toBeVisible();
  await expectKept("K7-saved-outfit-rewear.png");
  await page.reload();
  await expect(page.getByRole("button", { name: `무대의 ${GLASSES}` })).toBeVisible();
  await expectKept("K7-after-reload.png");

  // K6: 접수 요청 입력 목록에 착용 방식이 실리고, 만드는 중 화면을 새로 고쳐도 선글라스는 머리 위다.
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
    data: { mode: "succeed", delayMs: 15_000 },
  });
  expect(mode.ok()).toBe(true);
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect.poll(() => jobs.length).toBe(1);
  writeFileSync(`${EVIDENCE}/K6-manifest.json`, `${JSON.stringify(jobs[0], null, 2)}\n`);
  const items = jobs[0]?.items ?? [];
  const bagItem = items.find((item) => item.id === "s:w63");
  const glassesItem = items.find((item) => item.id.startsWith("g:"));
  expect(bagItem?.wear).toBe("cross");
  expect(glassesItem).toMatchObject({ slot: "eyes", wear: "on_head" });
  for (const item of items) {
    if (item !== bagItem && item !== glassesItem) expect(item).not.toHaveProperty("wear");
  }
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible({
    timeout: 20_000,
  });
  // 새로 열면 접수 때 무대 그림이 없어 입력 목록과 옷장에서 무대를 다시 그린다.
  await page.goto(page.url());
  await expect(page.getByRole("progressbar", { name: "만드는 중" })).toBeVisible();
  expectOnHead(await photoRect(coordiStage(page), GLASSES));
  await page.screenshot({ path: `${EVIDENCE}/K6-making-on-head.png` });

  // K8: 결과를 룩북에 저장하고, 비운 무대에 룩북 「트윈에 입혀 보기」 로 다시 입히면 착용 방식이 남는다.
  await expect(page.getByText("AI로 만든 이미지", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("button", { name: "이대로 입히기" })).toBeVisible();
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
  await expect(page.getByRole("heading", { name: "모든 룩" })).toBeVisible();
  await page
    .getByTestId("lookbook-book")
    .getByRole("button", { name: "트윈에 입혀 보기", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "입힐 트윈 선택" })
    .getByRole("button", { name: "하린에게 입히기" })
    .click();
  await expect(toast(page)).toContainText("하린에게 입혔어요");
  await expect(page.getByRole("button", { name: `무대의 ${GLASSES}` })).toBeVisible();
  await expectKept("K8-lookbook-rewear.png");
});
