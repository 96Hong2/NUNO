import { expect, test, type Locator, type Page } from "@playwright/test";
import { API_URL, lookbookWith, saveLooks, signInWithGold, type SampleWear } from "./server-looks";
import { passSignup } from "./signup";

// 룩북 공개 범위, 대표 룩, 설정 「공개 범위」. 기대값은 plan_T17 DoD D7~D13a 와 PRD v12 「13」, 「18」 에서 가져온다.
// e2e DB 는 스위치 lookbook_visibility 가 켜져 있다. 꺼진 화면(D7)은 이 브라우저에만 꺼진 응답을 준다.

const EVIDENCE = "docs/plans/evidence/T17";
const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });
const toast = (page: Page) => page.getByRole("alert");
const book = (page: Page, title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title} 룩북 보기`) });
const pill = (scope: Page | Locator, title: string) =>
  scope.getByRole("button", { name: new RegExp(`^${title} 공개 범위, `) });
const sheetOf = (page: Page, title: string) =>
  page.getByRole("dialog", { name: `「${title}」 공개 범위` });

const WEARS: SampleWear[] = [
  { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" },
  { key: "w05", name: "아이보리 니트", category: "top" },
  { key: "w10", name: "블랙 와이드 슬랙스", category: "bottom" },
  { key: "w14", name: "베이지 트렌치코트", category: "outer" },
  { key: "w02", name: "화이트 셔츠", category: "top" },
];

async function put(page: Page, token: string, path: string, data: object) {
  const response = await page.request.put(`${API_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });
  expect(response.ok(), `PUT ${path} ${response.status()}`).toBe(true);
  return response.json() as Promise<unknown>;
}

async function openShelf(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(page.getByRole("heading", { name: "룩북", exact: true, level: 2 })).toBeVisible();
}

async function openSettings(page: Page, reload = true) {
  if (reload) await page.goto("/");
  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page.getByText("개인정보와 안전", { exact: true })).toBeVisible();
}

test.use({ viewport: { width: 390, height: 844 } });

test("D7: 스위치가 꺼지면 무대, 알약, 칩, 설정 「공개 범위」 줄이 없다", async ({ page }) => {
  test.setTimeout(120_000);
  // 이 브라우저에만 lookbook_visibility 가 꺼진 응답을 준다. 서버 스위치를 바꾸면 다른 시험이 흔들린다.
  await page.route("**/v1/feature-switches", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { switches: { key: string; enabled: boolean }[] };
    await route.fulfill({
      json: {
        switches: body.switches.map((row) =>
          row.key === "lookbook_visibility" ? { ...row, enabled: false } : row,
        ),
      },
    });
  });
  const token = await signInWithGold(page, 8);
  const looks = await saveLooks(page, token, WEARS.slice(0, 2));
  await lookbookWith(page, token, "겨울 출근", looks);

  await openShelf(page);
  await expect(book(page, "겨울 출근")).toBeVisible();
  await expect(page.getByTestId("featured-stage")).toHaveCount(0);
  await expect(page.getByText(/^대표 룩/)).toHaveCount(0);
  await expect(pill(page, "겨울 출근")).toHaveCount(0);
  await shot(page, "D7-1-shelf-off");

  await book(page, "겨울 출근").click();
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await expect(page.getByRole("button", { name: "룩북에 추가" })).toBeVisible();
  await expect(page.getByRole("button", { name: /대표 룩/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /이 룩 (비공개|공개 중)/ })).toHaveCount(0);
  await expect(pill(page, "겨울 출근")).toHaveCount(0);
  await shot(page, "D7-2-book-off");

  await openSettings(page);
  await expect(page.getByRole("button", { name: /^공개 범위/ })).toHaveCount(0);
  await shot(page, "D7-3-settings-off");
});

test("D8a, D8, D9, D13a: 공개 범위 알약과 시트, 「이 룩 비공개」 칩, 옮기기 안내와 되돌리기", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const token = await signInWithGold(page, 16);
  const looks = await saveLooks(page, token, WEARS.slice(0, 4));
  await lookbookWith(page, token, "겨울 출근", looks.slice(0, 3));
  await lookbookWith(page, token, "주말", looks.slice(3));
  await openShelf(page);

  // D8a: 새 룩북은 「비공개」 이고 알약이 시트를 연다.
  await page.getByRole("button", { name: "새 룩북", exact: true }).click();
  await page.getByLabel("룩북 이름").fill("봄 나들이");
  await page.getByRole("button", { name: "만들기" }).click();
  await expect(toast(page)).toContainText("「봄 나들이」 룩북을 만들었어요");
  await expect(pill(page, "봄 나들이")).toHaveText("비공개");
  await expect(pill(page, "겨울 출근")).toHaveText("비공개");
  await expect(book(page, "모든 룩")).toBeVisible();
  await shot(page, "D8a-1-new-book-private");
  await pill(page, "봄 나들이").click();
  await expect(sheetOf(page, "봄 나들이")).toBeVisible();
  await expect(sheetOf(page, "봄 나들이").getByRole("radio", { name: "비공개" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await shot(page, "D8a-2-sheet");
  await sheetOf(page, "봄 나들이").getByRole("button", { name: "닫기" }).click();

  // D8: 전체 공개는 누르면 바로 저장한다.
  await pill(page, "겨울 출근").click();
  const sheet = sheetOf(page, "겨울 출근");
  await expect(sheet.getByText("이 룩북의 모든 룩을 내 프로필에 보여요")).toBeVisible();
  await expect(sheet.getByText("고른 룩만 내 프로필에 보여요")).toBeVisible();
  await expect(sheet.getByText("나만 봐요", { exact: true })).toBeVisible();
  await sheet.getByRole("radio", { name: "전체 공개" }).click();
  await expect(toast(page)).toHaveText("「겨울 출근」을 전체 공개로 바꿨어요");
  await expect(sheet).toHaveCount(0);
  await expect(pill(page, "겨울 출근")).toHaveText("전체 공개");
  await shot(page, "D8-1-public");

  // 일부 공개: 고르기 전 회색 버튼, 두 칸 고르면 수가 따라온다.
  await pill(page, "겨울 출근").click();
  await sheet.getByRole("radio", { name: "일부 공개" }).click();
  const save = sheet.getByRole("button", { name: /공개할 룩을 골라 주세요|고른 \d개 공개하기/ });
  await expect(save).toHaveText("공개할 룩을 골라 주세요");
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(sheet.getByText("공개할 룩 0 / 3")).toBeVisible();
  await shot(page, "D8-2-partial-empty");
  // 전체 선택과 전체 선택 해제
  await sheet.getByRole("button", { name: "전체 선택" }).click();
  await expect(sheet.getByText("공개할 룩 3 / 3")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "전체 선택 해제" })).toBeVisible();
  await sheet.getByRole("button", { name: "전체 선택 해제" }).click();
  await expect(sheet.getByText("공개할 룩 0 / 3")).toBeVisible();
  await sheet.getByRole("checkbox", { name: "공개할 룩 1" }).click();
  await sheet.getByRole("checkbox", { name: "공개할 룩 2" }).click();
  await expect(sheet.getByText("공개할 룩 2 / 3")).toBeVisible();
  await expect(save).toHaveText("고른 2개 공개하기");
  await shot(page, "D8-3-partial-two");

  // 저장 실패 알림
  await page.route("**/v1/lookbooks/*/visibility", (route) => route.fulfill({ status: 500, json: { error: "x" } }), {
    times: 1,
  });
  await save.click();
  await expect(toast(page)).toContainText("저장하지 못했어요. 다시 시도해 주세요");
  await expect(toast(page).getByRole("button", { name: "다시 시도" })).toBeVisible();
  await shot(page, "D8-4-save-failed");
  await save.click();
  await expect(toast(page)).toHaveText("「겨울 출근」에서 룩 2개를 공개했어요");
  await expect(pill(page, "겨울 출근")).toHaveText("일부 공개");
  await pill(page, "겨울 출근").click();
  await expect(sheet.getByRole("checkbox", { name: "공개할 룩 1" })).toHaveAttribute("aria-checked", "true");
  await expect(sheet.getByRole("checkbox", { name: "공개할 룩 2" })).toHaveAttribute("aria-checked", "true");
  await expect(sheet.getByRole("checkbox", { name: "공개할 룩 3" })).toHaveAttribute("aria-checked", "false");
  await shot(page, "D8-5-reopen");
  await page.reload();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await pill(page, "겨울 출근").click();
  await expect(sheet.getByText("공개할 룩 2 / 3")).toBeVisible();
  await expect(sheet.getByRole("checkbox", { name: "공개할 룩 3" })).toHaveAttribute("aria-checked", "false");
  await shot(page, "D8-6-after-reload");
  await sheet.getByRole("button", { name: "닫기" }).click();

  // D9: 일부 공개 룩북 크게 보기의 칩
  await book(page, "겨울 출근").click();
  const bookScreen = page.getByTestId("lookbook-book");
  await expect(bookScreen).toBeVisible();
  await expect(pill(bookScreen, "겨울 출근")).toHaveText("일부 공개");
  const chipOff = page.getByRole("button", { name: "이 룩 비공개" });
  const chipOn = page.getByRole("button", { name: "이 룩 공개 중" });
  // 고르지 않은 룩(공개할 룩 3)까지 넘긴다.
  for (let i = 0; i < 3 && (await chipOff.count()) === 0; i += 1) {
    await page.getByRole("button", { name: "다음 룩" }).click();
  }
  await expect(chipOff).toBeVisible();
  await shot(page, "D9-1-chip-private");
  await chipOff.click();
  await expect(toast(page)).toHaveText("이 룩을 내 프로필에 보여요");
  await expect(chipOn).toBeVisible();
  await shot(page, "D9-2-chip-public");
  // 칩으로 공개 룩을 모두 꺼도 막지 않고 알약은 「일부 공개」 그대로다. 첫 장부터 차례로 끈다.
  for (let i = 0; i < 3; i += 1) await page.getByRole("button", { name: "이전 룩" }).click();
  for (let i = 0; i < 3; i += 1) {
    if ((await chipOn.count()) > 0) {
      await chipOn.click();
      await expect(chipOff).toBeVisible();
    }
    await page.getByRole("button", { name: "다음 룩" }).click();
  }
  await expect(pill(bookScreen, "겨울 출근")).toHaveText("일부 공개");
  const listed = await page.request.get(
    `${API_URL}/v1/looks?lookbook=${await bookId(page, token, "겨울 출근")}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const rows = ((await listed.json()) as { looks: { isPublic: boolean }[] }).looks;
  expect(rows.filter((row) => row.isPublic)).toHaveLength(0);
  await shot(page, "D9-3-all-off-still-partial");
  // 머리 줄 아래 알약은 같은 시트를 연다.
  await pill(bookScreen, "겨울 출근").click();
  await expect(sheet).toBeVisible();
  await shot(page, "D9-4-header-pill-sheet");
  await sheet.getByRole("radio", { name: "일부 공개" }).click();
  await sheet.getByRole("checkbox", { name: "공개할 룩 1" }).click();
  await sheet.getByRole("button", { name: "고른 1개 공개하기" }).click();
  await expect(toast(page)).toHaveText("「겨울 출근」에서 룩 1개를 공개했어요");

  // D13a: 옮기기 안내와 되돌리기
  for (let i = 0; i < 3 && (await chipOn.count()) === 0; i += 1) {
    await page.getByRole("button", { name: "이전 룩" }).click();
  }
  await expect(chipOn).toBeVisible();
  await page.getByRole("button", { name: "룩북에 추가" }).click();
  const putSheet = page.getByRole("dialog", { name: "룩북에 추가" });
  await putSheet.getByRole("radio", { name: /^주말/ }).click();
  await expect(putSheet).toContainText("옮긴 룩은 「주말」의 공개 범위를 따라요");
  await shot(page, "D13a-1-move-note");
  await putSheet.getByRole("button", { name: "옮기기" }).click();
  await expect(toast(page)).toContainText("「주말」 룩북으로 옮겼어요");
  await toast(page).getByRole("button", { name: "되돌리기" }).click();
  await expect(toast(page)).toContainText("되돌렸어요. 공개와 대표 룩은 다시 설정해 주세요");
  await shot(page, "D13a-2-undo-notice");

  // 비공개 룩북 크게 보기에는 칩이 없다.
  await page.goto("/");
  await openShelf(page);
  await book(page, "주말").click();
  await expect(bookScreen).toBeVisible();
  await expect(pill(bookScreen, "주말")).toHaveText("비공개");
  await expect(page.getByRole("button", { name: /이 룩 (비공개|공개 중)/ })).toHaveCount(0);
  await shot(page, "D9-5-private-no-chip");
});

async function bookId(page: Page, token: string, title: string): Promise<string> {
  const response = await page.request.get(`${API_URL}/v1/lookbooks`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as { books: { id: string; title: string }[] };
  return body.books.find((b) => b.title === title)?.id ?? "";
}

test("D10, D11, D12: 대표 룩 무대, 「대표 룩 고르기」, 「공개하기」, 비공개로 바꾸면 해제", async ({ page }) => {
  test.setTimeout(240_000);
  const token = await signInWithGold(page, 20);
  const looks = await saveLooks(page, token, WEARS);
  const winter = await lookbookWith(page, token, "겨울 출근", looks.slice(0, 4));
  await lookbookWith(page, token, "주말", looks.slice(4));
  await put(page, token, `/v1/lookbooks/${winter}/visibility`, { visibility: "public" });
  await openShelf(page);

  // D10: 빈 무대
  const stage = page.getByTestId("featured-stage");
  await expect(stage.getByText("대표 룩 0 / 3")).toBeVisible();
  await expect(stage.getByText("아직 대표 룩이 없어요")).toBeVisible();
  await expect(stage.getByText("내 프로필에 먼저 보이는 룩이에요")).toBeVisible();
  await shot(page, "D10-1-empty-stage");
  await stage.getByRole("button", { name: "대표 룩 고르기" }).click();
  const picker = page.getByRole("dialog", { name: "대표 룩 고르기" });
  await expect(picker.getByText("0 / 3. 고른 순서대로 내 프로필 맨 위에 보여요")).toBeVisible();
  // 「모든 룩」 은 최근 저장 순이라 맨 앞이 「주말」 의 비공개 룩이다.
  await expect(picker.getByRole("checkbox", { name: "룩 1, 비공개" })).toBeVisible();
  for (const n of [3, 2, 4]) await picker.getByRole("checkbox", { name: `룩 ${n}` }).click();
  await expect(picker.getByRole("checkbox", { name: "룩 3, 1번째" })).toBeVisible();
  await expect(picker.getByRole("checkbox", { name: "룩 2, 2번째" })).toBeVisible();
  await expect(picker.getByRole("checkbox", { name: "룩 4, 3번째" })).toBeVisible();
  await picker.getByRole("checkbox", { name: "룩 5" }).click();
  await expect(toast(page)).toHaveText("지금 등급에서는 대표 룩을 3개까지 추가할 수 있어요");
  await shot(page, "D10-2-picker-three");
  await picker.getByRole("button", { name: "선택 완료" }).click();
  await expect(picker).toHaveCount(0);
  await expect(stage.getByText("대표 룩 3 / 3")).toBeVisible();
  await expect(stage.getByText("AI로 만든 이미지", { exact: true })).toBeVisible();
  await expect(stage.getByText("AI 생성")).toHaveCount(0);
  await expect(stage.getByLabel("1번째 대표 룩")).toBeVisible();
  await shot(page, "D10-3-stage-three");
  // 옆으로 넘기면 점 표시가 따라온다.
  const strip = stage.getByLabel("대표 룩", { exact: true });
  await strip.hover();
  await page.mouse.wheel(360, 0);
  await expect(stage.getByLabel("2번째 대표 룩")).toBeVisible();
  await shot(page, "D10-4-stage-second");
  await page.reload();
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("tablist", { name: "피팅룸 칸" }).getByRole("tab", { name: "룩북" }).click();
  await expect(stage.getByText("대표 룩 3 / 3")).toBeVisible();
  const featured = (await (
    await page.request.get(`${API_URL}/v1/featured-looks`, { headers: { Authorization: `Bearer ${token}` } })
  ).json()) as { looks: { lookId: string }[] };
  expect(featured.looks).toHaveLength(3);
  // 「입은 옷 N」 은 입은 옷 시트를 연다.
  await stage.getByRole("button", { name: /입은 옷 1벌 보기/ }).first().click();
  await expect(page.getByRole("dialog", { name: "입은 옷 1벌" })).toBeVisible();
  await shot(page, "D10-5-worn-sheet");
  await page.goBack();
  await expect(stage.getByText("대표 룩 3 / 3")).toBeVisible();
  // 「내 룩북 전체 보기 >」 는 책장으로 내려간다.
  await stage.getByRole("button", { name: "내 룩북 전체 보기 >" }).click();
  await expect(book(page, "모든 룩")).toBeInViewport();
  await shot(page, "D10-6-scrolled-to-shelf");

  // D11: 비공개 룩 「공개하기」
  await stage.getByRole("button", { name: "대표 룩 고르기" }).click();
  await picker.getByRole("checkbox", { name: "룩 3, 1번째" }).click();
  await picker.getByRole("checkbox", { name: "룩 2, 1번째" }).click();
  await expect(picker.getByText("1 / 3. 고른 순서대로 내 프로필 맨 위에 보여요")).toBeVisible();
  await picker.getByRole("checkbox", { name: "룩 1, 비공개" }).click();
  await expect(toast(page)).toContainText("비공개 룩이에요. 공개하면 대표 룩에 추가할 수 있어요");
  await shot(page, "D11-1-private-notice");
  await toast(page).getByRole("button", { name: "공개하기" }).click();
  await expect(toast(page)).toHaveText("「주말」에서 이 룩을 공개하고 대표 룩에 추가했어요");
  await expect(picker.getByRole("checkbox", { name: "룩 1, 2번째" })).toBeVisible();
  await shot(page, "D11-2-published-picked");
  await picker.getByRole("button", { name: "선택 완료" }).click();
  await expect(stage.getByText("대표 룩 2 / 3")).toBeVisible();
  await expect(pill(page, "주말")).toHaveText("일부 공개");
  await shot(page, "D11-3-weekend-partial");
  // 크게 보기 「대표 룩에 추가」
  await book(page, "겨울 출근").click();
  const add = page.getByRole("button", { name: "대표 룩에 추가" });
  for (let i = 0; i < 4 && (await add.count()) === 0; i += 1) {
    await page.getByRole("button", { name: "다음 룩" }).click();
  }
  await add.click();
  await expect(toast(page)).toHaveText("대표 룩에 추가했어요");
  await expect(page.getByRole("button", { name: "대표 룩이에요" })).toBeVisible();
  await shot(page, "D11-4-book-featured");

  // D12: 대표 룩이 든 「주말」 을 비공개로
  await openShelf(page);
  await expect(stage.getByText("대표 룩 3 / 3")).toBeVisible();
  await pill(page, "주말").click();
  await sheetOf(page, "주말").getByRole("radio", { name: "비공개" }).click();
  await expect(toast(page)).toHaveText("「주말」을 비공개로 바꿨어요. 대표 룩에서도 1개 해제했어요");
  await expect(stage.getByText("대표 룩 2 / 3")).toBeVisible();
  await shot(page, "D12-1-unfeatured");
});

test.describe("D13: 생년월일로 정한 계정 공개 범위", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  async function onboard(page: Page, birthDate: string | null) {
    await page.goto("/");
    await passSignup(page);
    if (birthDate) await page.getByLabel("생년월일").fill(birthDate);
    await page.getByRole("button", { name: "다음" }).click();
    await page.getByRole("button", { name: "건너뛰기" }).click();
    await expect(page.getByRole("tab", { name: "홈" })).toBeVisible();
    const tour = page.getByRole("dialog", { name: "처음 둘러보기" });
    await tour.getByRole("button", { name: "건너뛰기" }).click();
    await expect(tour).toHaveCount(0);
    return page.evaluate(() => localStorage.getItem("nuno.session-token") ?? "");
  }

  const serverVisibility = async (page: Page, token: string) =>
    (
      (await (
        await page.request.get(`${API_URL}/v1/me/visibility`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { visibility: string | null }
    ).visibility;

  test("만 19세 이상이면 「전체 공개」 로 시작한다", async ({ page }) => {
    test.setTimeout(120_000);
    const token = await onboard(page, null);
    await expect.poll(() => serverVisibility(page, token)).toBe("public");
    await openSettings(page, false);
    const card = page.getByText("개인정보와 안전", { exact: true }).locator("xpath=following-sibling::*[1]");
    const row = page.getByRole("button", { name: "공개 범위 전체 공개" });
    await expect(row).toBeVisible();
    // 묶음 맨 앞 줄이다.
    await expect(card.getByRole("button").first()).toHaveAccessibleName("공개 범위 전체 공개");
    await shot(page, "D13-1-adult-public");
  });

  test("가입할 때 공개 범위의 첫 값을 보내지 못했어도 「게시물 올리기」 를 열면 「전체 공개」 가 된다", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const initial = "**/v1/me/visibility/initial";
    await page.route(initial, (route) => route.abort("internetdisconnected"));
    const token = await onboard(page, null);
    expect(await serverVisibility(page, token)).toBeNull();
    await page.unroute(initial);
    await page.goto("/post/new");
    await expect.poll(() => serverVisibility(page, token)).toBe("public");
  });

  test("만 19세 미만이면 「나만 보기」 로 시작하고, 시트에서 바꾸면 줄 값과 서버 값이 바뀐다", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // 오늘 기준 만 15세가 되는 해의 1월 1일. 날짜를 박으면 몇 해 뒤 만 19세가 되어 깨진다.
    const minorBirthDate = `${new Date().getFullYear() - 15}-01-01`;
    const token = await onboard(page, minorBirthDate);
    await expect.poll(() => serverVisibility(page, token)).toBe("only_me");
    await openSettings(page, false);
    await expect(page.getByRole("button", { name: "공개 범위 나만 보기" })).toBeVisible();
    await shot(page, "D13-2-minor-only-me");
    await page.getByRole("button", { name: "공개 범위 나만 보기" }).click();
    const sheet = page.getByRole("dialog", { name: "공개 범위" });
    await expect(sheet.getByText("룩북마다 정한 공개 범위대로 보여요")).toBeVisible();
    await expect(sheet.getByText("룩북 공개 범위와 상관없이 아무에게도 보이지 않아요")).toBeVisible();
    await shot(page, "D13-3-sheet");
    await sheet.getByRole("radio", { name: "전체 공개" }).click();
    await expect(page.getByRole("button", { name: "공개 범위 전체 공개" })).toBeVisible();
    expect(await serverVisibility(page, token)).toBe("public");
    await page.getByRole("button", { name: "공개 범위 전체 공개" }).click();
    await sheet.getByRole("radio", { name: "나만 보기" }).click();
    await expect(page.getByRole("button", { name: "공개 범위 나만 보기" })).toBeVisible();
    expect(await serverVisibility(page, token)).toBe("only_me");

    // 「나만 보기」 인 동안 룩북 공개 범위 시트에 안내 한 줄
    const made = await page.request.post(`${API_URL}/v1/lookbooks`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: "겨울 출근" },
    });
    expect(made.status()).toBe(201);
    await openShelf(page);
    await pill(page, "겨울 출근").click();
    await expect(sheetOf(page, "겨울 출근").getByText("계정 공개 범위가 나만 보기라 지금은 아무에게도 보이지 않아요")).toBeVisible();
    await shot(page, "D13-4-only-me-notice");
  });
});
