import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { pinReleaseScope } from "./release-scope";
import { API_URL } from "./server-looks";
import { passSignup } from "./signup";

// 아이폰 실기기 1차 피드백. 기대값은 docs/plans/plan_UX1.md 의 DoD(U 번호)와 「화면 문구」 표에서 가져온다.
const EVIDENCE = "docs/plans/evidence/UX1";
const WJ = "⁠";
const FRESH = { cookies: [], origins: [] };

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("화면에 그려지지 않았다");
  return found;
}

const toast = (page: Page) => page.getByRole("alert");

/**
 * 처음 둘러보기 안에서 from 글자부터 to 글자 끝까지가 몇 줄에 그려졌는지 센다(글자 상자 윗변의 가짓수).
 * e2e 는 DOM 타입 없이 돌아 문자열로 넘긴다.
 */
function tourLines(page: Page, from: string, to: string): Promise<number> {
  return page.evaluate(`(() => {
    const root = document.querySelector('[aria-label="처음 둘러보기"]');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent || "";
      const start = text.indexOf(${JSON.stringify(from)});
      if (start < 0) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, text.indexOf(${JSON.stringify(to)}, start) + ${to.length});
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    }
    return -1;
  })()`);
}

async function labelsOf(items: Locator): Promise<string[]> {
  const labels: string[] = [];
  for (let index = 0; index < (await items.count()); index += 1)
    labels.push((await items.nth(index).getAttribute("aria-label")) ?? "");
  return labels;
}

/** 생년월일부터 3/4 까지 하린, 후드 숏패딩, 코튼 미니로 온다 */
async function toOutfitStep(page: Page) {
  await page.goto("/");
  await passSignup(page);
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("radio", { name: "하린" }).click();
  await page.getByRole("button", { name: "하린으로 시작" }).click();
  await page.getByRole("button", { name: "나중에 고를게요" }).click();
  await expect(page.getByRole("heading", { name: "입고 싶은 옷을 골라 보세요" })).toBeVisible();
}

async function openSaveSheet(page: Page) {
  await page.getByRole("radio", { name: "후드 숏패딩" }).click();
  await page.getByRole("radio", { name: "코튼 미니" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await expect(page.getByRole("heading", { name: "완성 룩이에요" })).toBeVisible();
  await expect(page.getByRole("img", { name: "트윈이 고른 옷을 입은 사진" }).first()).toBeVisible();
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "룩북 저장" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("빈 저장소", () => {
  test.use({ storageState: FRESH, viewport: { width: 390, height: 844 } });

  test("U1, U3, U4, U9, U28: 생년월일 화면 여백과 트윈 사진 크게 보기, 온보딩 문구, 아래 단추 위 알림", async ({
    page,
  }) => {
    await page.goto("/");
    await passSignup(page);
    const title = page.getByRole("heading", { name: "생년월일을 알려 주세요" });
    await expect(title).toBeVisible();
    // U1: 두 줄 제목, 위 여백 52 이상, 1px #E7E6E3 테두리와 반지름 12.
    // 제목 줄 높이(22/30)와 「다음」 높이 50 은 UX3 Y28 의 시안 v3 frame.css 값이고, 제목 묶음과 날짜 칸 사이 24 는 UX3 기획자 지시다.
    const titleBox = await box(title);
    expect(titleBox.y).toBeGreaterThanOrEqual(52);
    expect(Math.round(titleBox.height)).toBe(60);
    const subtitle = page.getByText("생년월일은 프로필에 보이지 않아요", { exact: true });
    await expect(subtitle).toBeVisible();
    await expect(page.getByText("생년월일은 프로필에 보이지 않아요.")).toHaveCount(0);
    const field = page.getByLabel("생년월일");
    const fieldBox = await box(field);
    const subBox = await box(subtitle);
    expect(Math.abs(fieldBox.y - (subBox.y + subBox.height) - 24)).toBeLessThanOrEqual(2);
    await expect(field).toHaveCSS("border-top-width", "1px");
    await expect(field).toHaveCSS("border-top-color", "rgb(231, 230, 227)");
    await expect(field).toHaveCSS("border-top-left-radius", "12px");
    const next = page.getByRole("button", { name: "다음" });
    expect(Math.round((await box(next)).height)).toBe(50);
    await page.screenshot({ path: `${EVIDENCE}/01-birthdate.png` });
    await next.click();

    // U9: 1/4 문구
    await expect(
      page.getByText("트윈은 나를 대신하는 가상 모델이에요", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("트윈, 키, 체형은 피팅룸 트윈 탭에서 바꿀 수 있어요"),
    ).toBeVisible();
    await expect(page.getByText("몸 치수는 입력하지 않아도 돼요")).toBeVisible();
    await expect(page.getByText("트윈은 나 대신 옷을 입어 볼 가상 모델이에요")).toHaveCount(0);
    await expect(page.getByText("나중에 피팅룸 트윈 탭에서 바꿀 수 있어요")).toHaveCount(0);

    // U28: 고르지 않고 누른 알림은 아래 단추보다 위에 뜬다
    const start = page.getByRole("button", { name: "트윈을 골라 주세요" });
    await start.click();
    await expect(toast(page)).toContainText("트윈을 하나 골라 주세요");
    expect((await box(toast(page))).y + (await box(toast(page))).height).toBeLessThan(
      (await box(start)).y,
    );
    await page.screenshot({ path: `${EVIDENCE}/02-twin-toast.png` });

    // U3: 돋보기를 누르면 크게 보기가 열리고 고르지는 않는다
    const harin = page.getByRole("radio", { name: "하린" });
    await page.getByRole("button", { name: "하린 크게 보기" }).click();
    const preview = page.getByRole("dialog", { name: "하린 사진" });
    await expect(preview).toBeVisible();
    await expect(harin).toHaveAttribute("aria-checked", "false");
    await expect(toast(page)).toHaveCount(0);
    // 페이드가 끝난 뒤 잰다.
    await page.waitForTimeout(500);
    // 뒤 화면이 비치지 않는다: 창 바탕은 불투명한 흰색이고, 뒤 화면 「건너뛰기」 자리의 맨 위 요소도 이 창 안이다.
    await expect(preview).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const previewBox = await box(preview);
    expect(previewBox.width).toBe(390);
    expect(previewBox.height).toBe(844);
    const behind = await box(page.getByRole("button", { name: "건너뛰기" }));
    const coveredByPreview = await page.evaluate(
      `document.elementFromPoint(${behind.x + behind.width / 2}, ${behind.y + behind.height / 2})
        .closest('[aria-label="하린 사진"]') !== null`,
    );
    expect(coveredByPreview).toBe(true);
    // 사진 틀은 머리 줄(56) 아래 8, 고르기 단추 위 8 안에 들어가고 가운데에 놓이며 사진 비율(900 / 1205)이다.
    const photo = await box(preview.getByTestId("twin-preview-photo"));
    const pick = await box(preview.getByRole("button", { name: "하린으로 고르기" }));
    expect(photo.y).toBeGreaterThanOrEqual(56 + 8 - 1);
    expect(photo.y + photo.height).toBeLessThanOrEqual(pick.y - 12 - 8 + 1);
    expect(Math.abs(photo.x - (390 - photo.x - photo.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(photo.width / photo.height - 900 / 1205)).toBeLessThan(0.01);
    // 이름과 「닫기」 는 머리 줄 한 줄에 세로 가운데가 같다.
    const nameBox = await box(preview.getByText("하린", { exact: true }));
    const closeBox = await box(preview.getByRole("button", { name: "닫기" }));
    expect(
      Math.abs(nameBox.y + nameBox.height / 2 - (closeBox.y + closeBox.height / 2)),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `${EVIDENCE}/03-twin-preview.png` });
    // U4: 「닫기」, 바깥 누르기는 고르지 않고 닫는다. 「하린으로 고르기」 는 고르고 닫는다
    await preview.getByRole("button", { name: "닫기" }).click();
    await expect(preview).toHaveCount(0);
    await expect(harin).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "하린 크게 보기" }).click();
    await expect(preview).toBeVisible();
    await page.mouse.click(195, 70);
    await expect(preview).toHaveCount(0);
    await expect(harin).toHaveAttribute("aria-checked", "false");
    await page.getByRole("button", { name: "하린 크게 보기" }).click();
    await preview.getByRole("button", { name: "하린으로 고르기" }).click();
    await expect(preview).toHaveCount(0);
    await expect(harin).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "하린으로 시작" }).click();

    // U9: 2/4, 3/4 문구, 3/4 알림 위치
    await expect(
      page.getByText("고른 스타일은 마이 프로필에 해시태그로 보여요", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("고른 해시태그는 마이 프로필에 보여요")).toHaveCount(0);
    await page.getByRole("button", { name: "나중에 고를게요" }).click();
    await expect(page.getByText("아우터와 하의를 하나씩 골라 주세요")).toBeVisible();
    await expect(page.getByText("신발과 가방은 고른 옷에 맞춰 채워 드려요")).toBeVisible();
    const make = page.getByRole("button", { name: "이대로 입히기" });
    await make.click();
    await expect(toast(page)).toHaveText("아우터와 하의를 아직 고르지 않았어요");
    expect((await box(toast(page))).y + (await box(toast(page))).height).toBeLessThan(
      (await box(make)).y,
    );
    await page.screenshot({ path: `${EVIDENCE}/04-outfit-toast.png` });
  });

  test("U6, U7, U8, U26, U10, U11, U13: 룩북 저장 시트, 처음 둘러보기 석 장, 기기 룩에 「AI로 만든 이미지」 없음", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // 2차 출시 범위에서는 로그인한 홈 시트가 「추천」, 「팔로잉」 피드다(T19). 1차 출시 홈 시트를 보려고 범위를 고정한다.
    await pinReleaseScope(page, "first");
    await toOutfitStep(page);
    const sheet = await openSaveSheet(page);

    // U6: 영수증 제목 자리의 「제목」 칸 하나와 「제목 수정」 단추
    const titleInput = sheet.getByRole("textbox", { name: "제목" });
    await expect(titleInput).toHaveCount(1);
    await expect(sheet.getByRole("button", { name: "제목 수정" })).toHaveCount(1);
    // U26: 옷 줄마다 종류 글자
    await expect(sheet.getByText("아우터", { exact: true })).toBeVisible();
    await expect(sheet.getByText("하의", { exact: true })).toBeVisible();
    // U8: 저장 단추 위 「저장할 룩북」 줄, 「모든 룩」 은 단추가 아니다
    await expect(sheet.getByText("저장할 룩북", { exact: true })).toBeVisible();
    await expect(sheet.getByText("모든 룩", { exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "모든 룩" })).toHaveCount(0);
    expect((await box(sheet.getByText("저장할 룩북"))).y).toBeLessThan(
      (await box(sheet.getByRole("button", { name: "룩북에 저장", exact: true }))).y,
    );
    await page.screenshot({ path: `${EVIDENCE}/05-save-sheet.png` });

    // U7: 제목 글자를 누르거나 「제목 수정」 을 누르면 칸에 초점이 간다
    await titleInput.click();
    await expect(titleInput).toBeFocused();
    await sheet.getByText("저장할 룩북").click();
    await expect(titleInput).not.toBeFocused();
    await sheet.getByRole("button", { name: "제목 수정" }).click();
    await expect(titleInput).toBeFocused();
    // 30자 제목은 두 줄(줄 높이 24) 안에 다 보인다
    await titleInput.fill("가".repeat(15) + " " + "나".repeat(14));
    await expect(titleInput).toHaveValue(/^가{15} 나{14}$/);
    expect((await box(titleInput)).height).toBeLessThanOrEqual(48);
    const scrollHeight = Number(
      await page.evaluate(`document.querySelector('[aria-label="제목"]').scrollHeight`),
    );
    expect(scrollHeight).toBeLessThanOrEqual(48);
    await page.screenshot({ path: `${EVIDENCE}/06-save-sheet-30.png` });
    await titleInput.fill("주말 코디");
    await expect(sheet.getByRole("img", { name: "주말 코디 사진" })).toBeVisible();
    await sheet.getByRole("button", { name: "룩북에 저장", exact: true }).click();

    // U10, U11: 처음 둘러보기 석 장
    const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
    await tour.getByRole("button", { name: "둘러보기" }).click();
    await expect(tour).toContainText("1 / 3");
    const first = tour.getByText(`「코디」${WJ}를 누르면 옷을 골라 트윈에 입힐 수 있어요`);
    const second = tour.getByText("겹쳐 입혀 보기는 언제나 무료예요", { exact: true });
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    expect((await box(second)).y).toBeGreaterThanOrEqual(
      (await box(first)).y + (await box(first)).height - 1,
    );
    await page.screenshot({ path: `${EVIDENCE}/07-tour-1of3.png` });
    await tour.getByRole("button", { name: "다음" }).click();
    await expect(tour).toContainText("2 / 3");
    await expect(tour).toContainText(
      `마음에 드는 코디는 「이대로 입히기」${WJ}로 AI 완성 룩을 만들 수 있어요`,
    );
    // 사진 틀(div role=img)과 불러온 뒤 안에 생기는 <img alt> 가 같은 이름이라 틀을 가리킨다.
    await expect(tour.locator('div[role="img"][aria-label="완성 룩 사진 예시"]')).toBeVisible();
    // 예시 사진이 실제로 그려졌다: 사진 파일을 받아 가로 픽셀이 있고, 칸 배경에 그 사진이 깔렸다.
    await expect
      .poll(() =>
        page.evaluate(`(() => {
          const photo = document.querySelector('[aria-label="완성 룩 사진 예시"]');
          const img = photo && photo.querySelector("img");
          const layer = photo && photo.querySelector("div");
          if (!img || !layer || !img.complete) return 0;
          return getComputedStyle(layer).backgroundImage.includes("looks/") ? img.naturalWidth : 0;
        })()`),
      )
      .toBeGreaterThan(0);
    // U13: 처음 둘러보기 작은 사진에 AI 표시 글자가 없다
    await expect(tour.getByText("AI로 만든 이미지")).toHaveCount(0);
    // 본문은 「마음에 드는 코디는」, 「「이대로 입히기」로」, 「AI 완성 룩을 만들 수 있어요」 세 줄이다.
    // 390 과 375 폭 모두에서 줄마다 한 줄 안에 들어가고 「AI 완성 룩」 중간에서 줄이 바뀌지 않는다.
    // 카드 폭은 JS 가 창 폭에서 계산하므로, 카드가 새 폭(창 폭 - 32)으로 다시 그려진 뒤에 잰다.
    // 카드 상자는 예시 사진과 「다음」 을 함께 담은 가장 안쪽 상자다(문서 순서로 마지막).
    const tourCard = tour
      .locator("div")
      .filter({ has: page.locator('div[role="img"][aria-label="완성 룩 사진 예시"]') })
      .filter({ has: page.getByRole("button", { name: "다음" }) })
      .last();
    for (const width of [375, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(async () => Math.round((await box(tourCard)).width)).toBe(width - 32);
      expect(await tourLines(page, "마음에", "있어요")).toBe(3);
      expect(await tourLines(page, "마음에", "코디는")).toBe(1);
      expect(await tourLines(page, "「이대로", `」${WJ}로`)).toBe(1);
      expect(await tourLines(page, "AI", "있어요")).toBe(1);
    }
    await page.screenshot({ path: `${EVIDENCE}/08-tour-2of3.png` });
    await tour.getByRole("button", { name: "다음" }).click();
    await expect(tour).toContainText("3 / 3");
    await expect(tour).toContainText("내 옷 사진을 추가하면 트윈에 입혀 볼 수 있어요");
    // 「트윈에 입혀 볼 수 있어요」 가 한 줄에 있다(「입혀」 와 「볼」 사이에서 줄이 바뀌지 않는다)
    expect(await tourLines(page, "트윈에 입혀", "있어요")).toBe(1);
    await expect(tour.getByRole("button", { name: "시작하기" })).toBeVisible();
    await expect(tour.getByRole("button", { name: "건너뛰기" })).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/09-tour-3of3.png` });
    await tour.getByRole("button", { name: "내 옷 추가" }).click();
    await expect(tour).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.reload();

    // U7, U13: 홈 카드 제목은 「주말 코디」 이고 AI 표시 글자가 없다
    const card = page.getByRole("button", { name: "주말 코디 룩 보기" });
    await expect(card).toBeVisible();
    await expect(card.getByText("AI로 만든 이미지")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/10-home-card.png` });
    await card.click();
    await expect(page.getByRole("img", { name: "주말 코디" }).first()).toBeVisible();
    await expect(page.getByText("AI로 만든 이미지")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/11-look-view.png` });
    await page.goBack();

    // U8: 피팅룸 룩북의 「모든 룩」 에 그 룩이 있다
    await page.getByRole("tab", { name: "피팅룸" }).click();
    await page
      .getByRole("tablist", { name: "피팅룸 칸" })
      .getByRole("tab", { name: "룩북" })
      .click();
    await page.getByRole("button", { name: /^모든 룩 룩북 보기/ }).click();
    await expect(
      page.getByTestId("lookbook-book").getByText("주말 코디", { exact: true }),
    ).toBeVisible();
  });

  test("U7: 제목을 모두 지우고 저장하면 「첫 코디」 로 저장된다", async ({ page }) => {
    // 2차 출시 범위에서는 로그인한 홈 시트가 「추천」, 「팔로잉」 피드다(T19). 1차 출시 홈 시트를 보려고 범위를 고정한다.
    await pinReleaseScope(page, "first");
    await toOutfitStep(page);
    const sheet = await openSaveSheet(page);
    await sheet.getByRole("textbox", { name: "제목" }).fill("");
    await expect(sheet.getByRole("img", { name: "첫 코디 사진" })).toBeVisible();
    await sheet.getByRole("button", { name: "룩북에 저장", exact: true }).click();
    await page
      .getByRole("dialog", { name: "처음 둘러보기" })
      .getByRole("button", { name: "건너뛰기" })
      .click();
    await expect(page.getByRole("button", { name: "첫 코디 룩 보기" })).toBeVisible();
  });
});

async function openCoordi(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
}

const panelOf = (page: Page) => page.getByRole("region", { name: "지금 코디에 어울리는 옷" });

/** 무대 「코디 추천」 을 누르고 범위 시트에서 scope 항목을 고른다 */
async function suggestFrom(page: Page, scope: "내 옷으로만 추천" | "전체 옷장 추천") {
  await page.getByRole("button", { name: "코디 추천", exact: true }).click();
  await page
    .getByRole("dialog", { name: "어떤 옷으로 추천할까요?" })
    .getByRole("button", { name: scope })
    .click();
}

for (const size of [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
]) {
  test(`U15, U16: ${size.width}x${size.height} 에서 옷 목록을 내린 채 「코디 추천」 으로 추천해도 추천 칸이 화면 안에 열린다`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openCoordi(page);
    const list = page.getByRole("list", { name: "옷 목록" });
    await list.getByRole("button").last().scrollIntoViewIfNeeded();
    await suggestFrom(page, "전체 옷장 추천");
    const panel = panelOf(page);
    await expect(panel).toBeVisible();
    const area = await box(panel);
    expect(area.y).toBeGreaterThanOrEqual(0);
    expect(area.y + area.height).toBeLessThanOrEqual(size.height);
    await page.screenshot({ path: `${EVIDENCE}/12-suggest-${size.width}x${size.height}.png` });
    if (size.width !== 390) return;

    // U16: 안내 줄 없음, 간격, 단추 크기, 선의 가로 끝
    await expect(page.getByText("「입혀 보기」를 눌러야 트윈이 입어요")).toHaveCount(0);
    const title = await box(panel.getByText("지금 코디에 어울리는 옷", { exact: true }));
    const sub = await box(panel.getByText("전체 옷장에서 골랐어요", { exact: true }));
    expect(Math.round(sub.y - (title.y + title.height))).toBe(2);
    const retry = await box(panel.getByRole("button", { name: "다시 추천" }));
    const close = await box(panel.getByRole("button", { name: "추천 닫기" }));
    expect(Math.round(retry.height)).toBe(36);
    expect([Math.round(close.width), Math.round(close.height)]).toEqual([36, 36]);
    const firstWear = panel.getByRole("button", { name: / 입혀 보기$/ }).first();
    const photo = await box(firstWear.locator("xpath=..").locator("div").first());
    const headBottom = Math.max(sub.y + sub.height, retry.y + retry.height);
    expect(Math.round(photo.y - headBottom)).toBe(12);
    expect(Math.round(area.x)).toBe(0);
    expect(Math.round(area.width)).toBe(390);
  });
}

test("U22, U23: 내 옷이 없을 때 「전체 옷장 추천」 은 기본 제공 옷에서 추천하고, 「입혀 보기」 는 「입는 중」 으로 바뀌었다가 다시 누르면 벗긴다", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCoordi(page);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(toast(page)).toContainText("옷을 모두 비웠어요");
  await suggestFrom(page, "전체 옷장 추천");
  const panel = panelOf(page);
  await expect(panel).toContainText("전체 옷장에서 골랐어요");
  const wears = panel.getByRole("button", { name: / 입혀 보기$/ });
  expect(await wears.count()).toBeGreaterThanOrEqual(1);
  const names = await labelsOf(wears);
  const wear = wears.first();
  expect(Math.round((await box(wear)).height)).toBe(32);
  const photo = await box(wear.locator("xpath=..").locator("div").first());
  expect([Math.round(photo.width), Math.round(photo.height)]).toEqual([96, 96]);
  await expect(wear).toHaveAttribute("aria-pressed", "false");
  await expect(wear).toHaveText("입혀 보기");
  const label = names[0] ?? "";
  const name = label.replace(/ 입혀 보기$/, "");
  await page.screenshot({ path: `${EVIDENCE}/13-suggest-before-wear.png` });

  await wear.click();
  await expect(page.getByRole("button", { name: `무대의 ${name}` })).toBeVisible();
  await expect(panel.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByRole("button", { name: label })).toHaveText("입는 중");
  expect(await labelsOf(wears)).toEqual(names);
  await page.screenshot({ path: `${EVIDENCE}/14-suggest-wearing.png` });

  await panel.getByRole("button", { name: label }).click();
  await expect(page.getByRole("button", { name: `무대의 ${name}` })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByRole("button", { name: label })).toHaveText("입혀 보기");
  expect(await labelsOf(wears)).toEqual(names);
  // 기본 제공 옷 그림은 단추가 아니다
  await expect(panel.getByRole("button", { name: / 상세$/ })).toHaveCount(0);
});

test("U20: 코디 무대에 「아이보리 퍼 칼라 벨티드 롱패딩」 을 입힌 그림", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCoordi(page);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(toast(page)).toContainText("옷을 모두 비웠어요");
  await expect(toast(page)).toHaveCount(0, { timeout: 8_000 });
  const coat = page
    .getByRole("list", { name: "옷 목록" })
    .getByRole("button", { name: "아이보리 퍼 칼라 벨티드 롱패딩", exact: true });
  await coat.click();
  await expect(
    page.getByRole("button", { name: "무대의 아이보리 퍼 칼라 벨티드 롱패딩" }),
  ).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByTestId("coordi-stage").screenshot({ path: `${EVIDENCE}/web-stage-w02.png` });
});

/** 앨범 사진으로 내 옷 한 벌을 넣고 「이 옷으로 코디하기」 로 코디에 입힌다 */
async function addGarment(page: Page, file: string, name: string, category: string) {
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
  await page.getByRole("textbox", { name: "이름" }).fill(name);
  // 종류 칩은 같은 칩을 다시 누르면 꺼진다. 다른 칩을 먼저 눌러 사진으로 채운 종류와 상관없이 고른다.
  await page
    .getByRole("button", { name: category === "신발" ? "가방" : "신발", exact: true })
    .click();
  await page.getByRole("button", { name: category, exact: true }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "내 옷에 추가", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 옷에 추가했어요" })).toBeVisible();
  await page.getByRole("button", { name: "이 옷으로 코디하기" }).click();
}

test.describe("내 옷을 넣은 저장소", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("U29: 내 옷이 있으면 「내 옷으로만 추천」 이 「내 옷에서 골랐어요」 이고, 추천 칸 그 옷 그림을 누르면 옷 상세가 열리며, 거기서 삭제하면 추천 칸에서 빠진다", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const knit = "스트라이프 니트";
    await addGarment(page, "e2e/fixtures/garments/knit-stripe.jpg", knit, "상의");
    await expect(page.getByRole("button", { name: `무대의 ${knit}` })).toBeVisible();
    await page.getByRole("button", { name: "옷 비우기" }).click();
    await expect(toast(page)).toContainText("옷을 모두 비웠어요");
    await suggestFrom(page, "내 옷으로만 추천");
    const panel = panelOf(page);
    await expect(panel).toContainText("내 옷에서 골랐어요");
    await page.screenshot({ path: `${EVIDENCE}/15-suggest-closet.png` });
    await panel.getByRole("button", { name: `${knit} 상세` }).click();
    await expect(page).toHaveURL(/\/garment\//);
    await expect(page.getByText(knit).filter({ visible: true }).first()).toBeVisible();

    // 상세에서 그 옷을 삭제하고 돌아오면 추천 칸에 지운 옷이 남지 않는다. 남은 추천이 없으면 칸이 닫힌다.
    await page.getByRole("button", { name: "옷 삭제" }).click();
    await page
      .getByRole("dialog", { name: "이 옷을 삭제할까요?" })
      .getByRole("button", { name: "삭제", exact: true })
      .click();
    await expect(page.getByRole("button", { name: "코디 추천", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: `${knit} 상세` })).toHaveCount(0);
    await expect(panelOf(page)).toHaveCount(0);
  });

  test("내 옷을 모두 입고 「내 옷으로만 추천」 을 고르면 「옷 추가」 없이 「더 추천할 내 옷이 없어요」 만 뜨고, 「전체 옷장 추천」 은 칸을 연다", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/");
    const knit = "스트라이프 니트";
    await addGarment(page, "e2e/fixtures/garments/knit-stripe.jpg", knit, "상의");
    await expect(page.getByRole("button", { name: `무대의 ${knit}` })).toBeVisible();

    // 내 옷은 그 니트 한 벌이고 지금 입고 있다.
    await suggestFrom(page, "내 옷으로만 추천");
    const alert = toast(page);
    await expect(alert).toContainText("더 추천할 내 옷이 없어요");
    await expect(alert.getByRole("button", { name: "옷 추가" })).toHaveCount(0);
    await expect(panelOf(page)).toHaveCount(0);
    const scopes = page.getByRole("dialog", { name: "어떤 옷으로 추천할까요?" });
    await expect(scopes).toBeVisible();
    await page.screenshot({ path: "docs/plans/evidence/UX2/X11-all-worn-toast.png" });

    await scopes.getByRole("button", { name: "전체 옷장 추천" }).click();
    await expect(panelOf(page)).toContainText("전체 옷장에서 골랐어요");
    await expect(panelOf(page).getByRole("button", { name: `${knit} 입혀 보기` })).toHaveCount(0);
  });

  test("U27: 무대에 안 그려지는 내 옷 액세서리가 든 「내 코디」 를 고르면 맨 앞 알림이 「되돌리기」 와 함께 한 번 뜨고 무대 아래 줄은 없다", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // 착용 위치 없이 넣은 액세서리만 무대에 안 그려진다. 착용 위치를 고르지 않는 1차 출시 범위로 연다.
    await pinReleaseScope(page, "first");
    await page.goto("/");
    const beanie = "비즈 비니";
    await addGarment(page, "e2e/fixtures/garments/beads-beanie.jpg", beanie, "액세서리");
    await expect(toast(page)).toHaveText(`${beanie}는 미리보기에 안 보여요`);
    await expect(page.getByText("옷 목록에서 확인해요")).toHaveCount(0);
    await page.getByRole("button", { name: "내 코디", exact: true }).click();
    const my = page.getByRole("dialog", { name: "내 코디" });
    await my.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
    await expect(toast(page)).toContainText("내 코디에 저장했어요 1/5");
    await my.getByRole("button", { name: "닫기" }).first().click();
    await expect(my).toHaveCount(0);

    await page.getByRole("button", { name: "옷 비우기" }).click();
    await expect(toast(page)).toContainText("옷을 모두 비웠어요");
    await page.getByRole("button", { name: "내 코디", exact: true }).click();
    await my
      .getByRole("button", { name: /코디 입히기$/ })
      .first()
      .click();
    await expect(toast(page)).toHaveText(`${beanie}는 미리보기에 안 보여요되돌리기`);
    await expect(toast(page).getByRole("button", { name: "되돌리기" })).toBeVisible();
    await expect(page.getByText("옷 목록에서 확인해요")).toHaveCount(0);
    await page.screenshot({ path: `${EVIDENCE}/16-hidden-toast.png` });
  });
});

/** e2e DB 에 관리자 SQL 을 돈다. 계정 삭제 기한은 앱 흐름으로 지날 수 없어 이렇게 옮긴다 */
function sql(query: string): string {
  return execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "postgres",
      "psql",
      "-U",
      "postgres",
      "-d",
      "nuno_e2e",
      "-t",
      "-A",
    ].concat(["-c", query]),
    { encoding: "utf8" },
  ).trim();
}

test.describe("시트 위 맨 앞 알림", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("U30: 「옷장 칸 추가」 가입 시트가 열린 채 「삭제된 계정이에요」 가 뜨면 알림이 시트보다 위에 보이고 시트는 열려 있다", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // 서버 계정을 만들어 기기에 로그인해 두고, 계정 삭제를 신청한 뒤 서버 기한을 지난 시각으로 옮긴다.
    await page.goto("/");
    await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
    const subject = `e2e-ux1-${crypto.randomUUID()}`;
    const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
    expect(login.ok()).toBe(true);
    const { token, userId } = (await login.json()) as { token: string; userId: string };
    await page.evaluate(
      ([value, session]) => {
        localStorage.setItem("nuno.dev-subject", value);
        localStorage.setItem("nuno.session-token", session);
      },
      [subject, token] as const,
    );
    await page.reload();
    await page.getByRole("tab", { name: "마이" }).click();
    await page.getByRole("button", { name: "설정" }).click();
    await page.getByRole("button", { name: "계정 삭제" }).click();
    await page.getByRole("button", { name: "계정 삭제 신청" }).click();
    await page
      .getByRole("dialog", { name: "계정 삭제를 신청할까요?" })
      .getByRole("button", { name: "계정 삭제 신청" })
      .click();
    await expect(toast(page)).toContainText("계정 삭제를 신청했어요");
    // 기한만 지난 시각으로 옮기면 1분마다 도는 worker 의 「계정 삭제 확정」 이 이 계정을 먼저 지울 수 있다.
    // 지워진 계정의 subject 로 로그인하면 새 계정이 생겨 알림이 뜨지 않으므로, 다음 확정 시도 시각을 뒤로 민다.
    sql(
      `UPDATE users SET deletion_due_at = now() - interval '1 minute', deletion_next_attempt_at = now() + interval '1 hour' WHERE id = '${userId}'`,
    );

    // 옷장 100칸을 채우고 「옷 추가」 → 「사진 찍기」 → 「옷장 칸 추가」 로 가입 시트까지 연다.
    await page.waitForFunction(() => "nunoAddBuiltInGarments" in globalThis);
    await page.evaluate(async () => {
      const add = (
        globalThis as unknown as { nunoAddBuiltInGarments: (n: number) => Promise<void> }
      ).nunoAddBuiltInGarments;
      await add(100);
    });
    await page.getByRole("tab", { name: "피팅룸" }).click();
    await page
      .getByRole("tablist", { name: "피팅룸 칸" })
      .getByRole("tab", { name: "옷장" })
      .click();
    await expect(page.getByRole("button", { name: /^내 옷 \d+$/ })).toHaveText(/내 옷 100/, {
      timeout: 30_000,
    });
    await page.getByRole("button", { name: "옷 추가", exact: true }).first().click();
    await page
      .getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })
      .getByRole("button", { name: "사진 찍기" })
      .click();
    await page
      .getByRole("dialog", { name: "옷장 100칸이 다 찼어요" })
      .getByRole("button", { name: "옷장 칸 추가" })
      .click();
    const join = page.getByRole("dialog", { name: "골드를 쓰려면 가입해요" });
    await expect(join).toBeVisible();

    // 가입 시트(RN Modal 안)를 연 채 알림이 뜬다. 시트는 닫히지 않는다.
    await join.getByRole("button", { name: "시험 계정으로 계속하기" }).click();
    await expect(toast(page)).toContainText("삭제된 계정이에요");
    await expect(join).toBeVisible();
    // 알림 한가운데의 맨 위 요소가 알림이다. 알림은 누름을 아래로 넘기게 그려 두었으므로(pointer-events:none)
    // 잴 때만 알림이 누름을 받게 하고, 그 자리에서 맨 위에 그려진 요소를 찾는다.
    const alert = await box(toast(page));
    const topIsToast = await page.evaluate(`(() => {
      const style = document.createElement("style");
      style.textContent = '[role="alert"], [role="alert"] * { pointer-events: auto !important; }';
      document.head.appendChild(style);
      const hit = document.elementFromPoint(${alert.x + alert.width / 2}, ${alert.y + alert.height / 2});
      style.remove();
      return hit !== null && hit.closest('[role="alert"]') !== null;
    })()`);
    expect(topIsToast).toBe(true);
    // 시트가 열려 있으면 알림은 화면 위쪽(top 56)에 떠 시트 내용을 가리지 않는다.
    expect(Math.round(alert.y)).toBe(56);
    expect(alert.y + alert.height).toBeLessThan((await box(join)).y);
    await page.screenshot({ path: `${EVIDENCE}/17-toast-over-sheet.png` });
  });
});
