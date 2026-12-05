import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInWithGold } from "./server-looks";
import { pinReleaseScope } from "./release-scope";

// 기대값은 plan_UX3 의 Y2, Y3, Y24, Y25 와 개선 시안 v3 공통 규칙(머리 줄 44, 칸 줄 44, 행 56, 그룹 모서리 14),
// 06 마이와 설정 시안에서 가져온다. 웹에는 상단 안전 영역이 없어 머리 줄이 화면 맨 위(0)에서 시작한다.
test.use({ viewport: { width: 402, height: 874 } });

const EVIDENCE = "docs/plans/evidence/UX3/A";
const header = (page: Page) => page.locator("h1:not([inert] *)");
const box = async (locator: Locator) => {
  const found = await locator.boundingBox();
  if (!found) throw new Error("화면에 없다");
  return found;
};

test("Y3: 피팅룸 네 칸 모두 「피팅룸」 머리 줄 없이 칸 줄 44 가 화면 맨 위에 있다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸", exact: true }).click();
  const cells = page.getByRole("tablist", { name: "피팅룸 칸" });
  for (const cell of ["코디", "옷장", "트윈", "룩북"]) {
    await cells.getByRole("tab", { name: cell, exact: true }).click();
    await expect(header(page)).toHaveCount(0);
    await expect(page.getByText("피팅룸", { exact: true })).toHaveCount(1); // 하단 탭 이름 하나뿐
    const bar = await box(cells);
    expect(Math.round(bar.y)).toBe(0);
    expect(Math.round(bar.height)).toBe(44);
    await page.screenshot({ path: `${EVIDENCE}/y3-${cell}.png` });
  }
});

test("Y24: 마이 머리 줄은 「마이」 제목 하나와 선 톱니 설정 버튼이고, 「링크 추가」 글자 없이 메뉴 행 숫자가 있다", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await expect(header(page)).toHaveText("마이");
  await expect(header(page)).toHaveCSS("font-size", "22px");
  await expect(page.getByText("마이", { exact: true })).toHaveCount(2); // 머리 줄 제목과 하단 탭 이름
  const gear = page.getByRole("button", { name: "설정" });
  await expect(gear.getByTestId("설정 아이콘")).toBeVisible();
  await expect(gear).not.toContainText("⚙");
  const gearBox = await box(gear);
  expect(Math.round(gearBox.height)).toBe(44);
  expect(Math.round(gearBox.y)).toBe(0);
  await expect(page.getByRole("button", { name: "링크 추가" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "내 트윈 6명" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^내 룩북 \d+권$/ })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/y24-my-guest.png` });

  // 「링크 추가」 는 「프로필 편집」 시트 안에 있다.
  await page.getByRole("button", { name: "프로필 편집" }).click();
  const sheet = page.getByRole("dialog", { name: "프로필 편집" });
  await expect(sheet.getByRole("button", { name: "링크 추가" })).toBeVisible();
});

test("Y24, Y25: 가입 뒤 마이에 「내 골드」 카드와 「내 공유 링크」 행이 있고, 설정은 테두리 없는 흰 그룹에 「계정 삭제」 만 빨간 글자다", async ({
  page,
}) => {
  // 「비공개 베타 테스트 초대」 줄은 1차 출시 범위에서만 보인다(plan_W4D 결정 8).
  await pinReleaseScope(page, "first");
  await signInWithGold(page, 24);
  await page.goto("/my");
  await expect(page.getByRole("button", { name: "내 골드 24골드" })).toBeVisible();
  await expect(page.getByRole("button", { name: "충전", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^내 공유 링크 \d+개$/ })).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/y24-my-signed-in.png` });

  await page.getByRole("button", { name: "설정" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(header(page)).toHaveText("설정");
  const back = page.getByRole("button", { name: "뒤로" });
  expect(Math.round((await box(back)).height)).toBe(44);

  const rows = [
    "완성 룩 만들기 동의",
    "사진 보관 안내",
    "내 공유 링크",
    "차단 목록",
    "개인정보 처리방침",
    "비공개 베타 테스트 초대",
    "구매 내역 복원",
    "로그아웃",
    "계정 삭제",
    "이용약관",
    "사업자 정보",
    "운영자 연락처",
  ];
  for (const row of rows) {
    await expect(page.getByText(row, { exact: true }).filter({ visible: true })).toHaveCount(1);
  }

  const deletion = page.getByText("계정 삭제", { exact: true }).filter({ visible: true });
  await expect(deletion).toHaveCSS("color", "rgb(196, 49, 75)");
  await expect(page.getByText("로그아웃", { exact: true })).toHaveCSS("color", "rgb(23, 21, 23)");
  // 「계정」 그룹 면: 흰 바탕, 테두리 없음, 모서리 14
  const group = page.getByRole("button", { name: "로그아웃" }).locator("..");
  await expect(group).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(group).toHaveCSS("border-top-width", "0px");
  await expect(group).toHaveCSS("border-top-left-radius", "14px");
  await page.screenshot({ path: `${EVIDENCE}/y25-settings.png`, fullPage: true });

  await back.click();
  await expect(page).toHaveURL("/my");
});

test("Y2: 덮는 화면은 머리 줄 44 의 ‹ 를 한 번 눌러 돌아가고, 아래 고정 줄은 위 12, 아래 8 여백이다", async ({
  page,
}) => {
  await signInWithGold(page, 24);
  await page.goto("/my");
  // 내 골드: 제목은 머리 줄 가운데
  await page.getByRole("button", { name: "내 골드 24골드" }).click();
  await expect(header(page)).toHaveText("내 골드");
  const title = await box(header(page));
  expect(Math.round(title.x + title.width / 2)).toBe(201);
  await page.screenshot({ path: `${EVIDENCE}/y2-gold.png` });
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/my");

  // 계정 삭제: 아래 고정 줄 여백
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByText("계정 삭제", { exact: true }).click();
  await expect(header(page)).toHaveText("계정 삭제");
  const submit = page.getByRole("button", { name: "계정 삭제 신청" });
  const bar = submit.locator("..");
  await expect(bar).toHaveCSS("padding-top", "12px");
  await expect(bar).toHaveCSS("padding-bottom", "8px");
  const barBox = await box(bar);
  expect(Math.round(barBox.y + barBox.height)).toBe(874);
  await page.screenshot({ path: `${EVIDENCE}/y2-account-deletion.png` });
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/settings");
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/my");
});

/** 웹 개발 빌드의 안전 영역 흉내(src/ui/dev-safe-area.tsx)를 켜 아이폰 18 Pro 의 위 62, 아래 34 로 잰다 */
async function fakeSafeArea(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("nuno.dev.safeArea", JSON.stringify({ top: 62, bottom: 34 }));
  });
}

test("Y2, Y3: 아이폰 안전 영역을 흉내 내면 머리 줄과 칸 줄이 62 아래 44 이고, 아래 고정 줄은 안전 영역 + 8 위에 있다", async ({
  page,
}) => {
  await fakeSafeArea(page);
  await signInWithGold(page, 24);
  await page.goto("/fitting/closet");
  // 칸 줄 바탕은 상태 표시줄 자리까지 깔고, 칸 글자 줄은 그 아래 44 다.
  const bar = await box(page.getByRole("tablist", { name: "피팅룸 칸" }));
  expect([Math.round(bar.y), Math.round(bar.height)]).toEqual([0, 62 + 44]);
  const cell = await box(page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab").first());
  expect(Math.round(cell.y)).toBe(62);
  await page.screenshot({ path: `${EVIDENCE}/y3-safe-closet.png` });

  await page.goto("/my");
  const gear = await box(page.getByRole("button", { name: "설정" }));
  expect(Math.round(gear.y)).toBe(62);
  await page.screenshot({ path: `${EVIDENCE}/y24-safe-my.png` });

  await page.getByRole("button", { name: "설정" }).click();
  const back = await box(page.getByRole("button", { name: "뒤로" }));
  expect([Math.round(back.y), Math.round(back.width), Math.round(back.height)]).toEqual([
    62, 44, 44,
  ]);
  await page.screenshot({ path: `${EVIDENCE}/y2-safe-settings.png` });

  await page.getByText("계정 삭제", { exact: true }).filter({ visible: true }).click();
  const submit = await box(page.getByRole("button", { name: "계정 삭제 신청" }));
  expect(Math.round(874 - (submit.y + submit.height))).toBe(34 + 8);
  await page.screenshot({ path: `${EVIDENCE}/y2-safe-account-deletion.png` });
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page).toHaveURL("/settings");
});
