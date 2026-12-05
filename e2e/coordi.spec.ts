import { expect, test, type Page } from "@playwright/test";

// 기대값은 로드맵 T4 DoD(plan_T4 D1, D5, D7, D8, D9, D14)에서 가져온다. 옷은 설치 파일의 견본 옷이다.
const card = (page: Page, name: string) =>
  page.getByRole("list", { name: "옷 목록" }).getByRole("button", { name, exact: true });

async function openCoordi(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await expect(page.getByRole("button", { name: "옷 목록 크게 올리기" })).toBeVisible();
}

test("기본 제공 아우터를 누르면 입고 다시 누르면 벗고, 옷 비우기는 되돌리기로 돌아온다", async ({
  page,
}) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (!new URL(request.url()).hostname.match(/^(localhost|127\.0\.0\.1)$/))
      outside.push(request.url());
  });
  await openCoordi(page);
  await page.getByRole("button", { name: "옷 비우기" }).click();
  await expect(page.getByRole("alert")).toContainText("옷을 모두 비웠어요");
  await page.getByRole("alert").getByRole("button", { name: "되돌리기" }).click();
  // 코디 무대는 추천 코디와 같은 조합이어도 착장 사진이 아니라 옷 그림을 겹쳐 그린다.
  await expect(page.getByTestId("stage-piece").first()).toBeVisible();
  await expect(page.getByRole("img", { name: "코디를 입은 트윈 사진" })).toHaveCount(0);

  await page.getByRole("button", { name: "옷 비우기" }).click();
  const coat = card(page, "그레이 더블 울 하프코트");
  await coat.click();
  await expect(coat).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "무대의 그레이 더블 울 하프코트" })).toBeVisible();
  await coat.click();
  await expect(coat).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("stage-piece")).toHaveCount(0);
  expect(outside).toEqual([]);
});

test("코디를 바꾸면 최근 줄 맨 앞 카드가 골라진 표시이고 새로고침해도 남으며, 내 코디 첫 칸에 담긴다", async ({
  page,
}) => {
  await openCoordi(page);
  // 코디 묶음은 옷 고르기 상태부터 보인다. 손잡이를 눌러 시트를 올린다.
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  await page.getByRole("button", { name: "추천 코디", exact: true }).click();
  await page.getByRole("list", { name: "추천 코디" }).getByRole("button").nth(1).click();
  await expect(page.getByRole("alert")).toContainText("코디로 바꿨어요");

  await page.getByRole("button", { name: "최근 입혀 본 코디", exact: true }).click();
  const recent = page.getByRole("list", { name: "최근 입혀 본 코디" }).getByRole("button");
  await expect(recent.first()).toHaveAttribute("aria-pressed", "true");
  await expect(recent.first().getByTestId("selected-mark")).toBeVisible();
  await expect(recent.first()).not.toContainText("입는 중");
  const name = await recent.first().getAttribute("aria-label");
  await page.reload();
  await page.getByRole("button", { name: "옷 목록 크게 올리기" }).click();
  await page.getByRole("button", { name: "최근 입혀 본 코디", exact: true }).click();
  await expect(recent.first()).toHaveAccessibleName(name ?? "");
  await expect(recent.first()).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "내 코디" }).click();
  const sheet = page.getByRole("dialog", { name: "내 코디" });
  await sheet.getByRole("button", { name: "지금 코디 담기", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("내 코디에 저장했어요 1/5");
  await expect(sheet.getByRole("button", { name: /코디 입히기$/ })).toHaveCount(1);
});

test("「코디 추천」 의 「내 옷으로만 추천」 은 내 옷이 없으면 맨 앞 층 알림을 띄우고, 「전체 옷장 추천」 은 기본 제공 옷에서 고르며 스토어 범위는 없다", async ({
  page,
}) => {
  await openCoordi(page);
  await page.getByRole("button", { name: "코디 추천", exact: true }).click();
  const scopes = page.getByRole("dialog", { name: "어떤 옷으로 추천할까요?" });
  await expect(scopes.getByRole("button", { name: "내 옷으로만 추천" })).toContainText(
    "옷장 「내 옷」 칸에서만 골라요",
  );
  await expect(scopes.getByRole("button", { name: "전체 옷장 추천" })).toContainText(
    "내 옷, 기본 제공 옷에서 골라요",
  );
  await expect(page.getByText(/찜한 스토어 옷|스토어 전체/)).toHaveCount(0);

  // 내 옷이 없으면 추천 칸을 열지 않고, 시트 위 맨 앞 층에 알림과 「옷 추가」 를 띄운다.
  await scopes.getByRole("button", { name: "내 옷으로만 추천" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("추천할 내 옷이 없어요");
  await expect(scopes).toBeVisible();
  const panel = page.getByRole("region", { name: "지금 코디에 어울리는 옷" });
  await expect(panel).toHaveCount(0);
  await page.screenshot({ path: "docs/plans/evidence/UX2/X11-no-mine-toast.png" });
  // 알림의 「옷 추가」 를 누를 수 있어야 맨 앞 층이다.
  await alert.getByRole("button", { name: "옷 추가" }).click();
  await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toBeVisible();
  await expect(scopes).toHaveCount(0);
  await page.getByRole("button", { name: "닫기" }).first().click();
  await expect(page.getByRole("dialog", { name: "옷을 어떻게 추가할까요?" })).toHaveCount(0);

  // 「전체 옷장 추천」 은 기본 제공 옷에서 고르고, 「기본 제공 옷에서 골랐어요」 글은 없다.
  await page.getByRole("button", { name: "코디 추천", exact: true }).click();
  await scopes.getByRole("button", { name: "전체 옷장 추천" }).click();
  await expect(panel).toContainText("전체 옷장에서 골랐어요");
  await expect(page.getByText("기본 제공 옷에서 골랐어요")).toHaveCount(0);
  expect(await panel.getByRole("button", { name: / 입혀 보기$/ }).count()).toBeGreaterThan(0);
});
