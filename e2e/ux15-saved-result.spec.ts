import { expect, test, type Page } from "@playwright/test";

// 알림 목록에서 다시 연 완성 룩의 저장 상태와 입은 옷. 기대값은 docs/plans/plan_UX15.md 의 R1, R2 다.
// 견본 코디를 그대로 만든다. 다시 열었을 때의 입은 옷은 만든 직후 화면에서 읽은 목록과 견준다.
test.use({ viewport: { width: 390, height: 844 } });

const API_URL = `http://localhost:${process.env.NUNO_E2E_API_PORT ?? 8877}`;
const EVIDENCE = "docs/plans/evidence/UX15";

const worn = (page: Page) => page.getByLabel("입은 옷", { exact: true });
const leaveSheet = (page: Page) => page.getByRole("dialog", { name: "저장하지 않고 나갈까요?" });
const saved = (page: Page) => page.getByRole("button", { name: "룩북에 저장했어요" });

/** 가입하고 무대의 견본 코디로 완성 룩을 만든다. 결과 화면의 입은 옷 글자를 돌려준다 */
async function makeLook(page: Page): Promise<string[]> {
  await page.goto("/");
  await page.getByRole("tab", { name: "피팅룸" }).click();
  await page.getByRole("button", { name: "이대로 입히기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩을 만들려면 가입이 필요해요" })
    .getByRole("button", { name: "시험 계정으로 계속하기" })
    .click();
  await page.getByRole("button", { name: "모두 동의하기" }).click();
  await page.getByRole("button", { name: "동의하고 만들기" }).click();
  await page
    .getByRole("dialog", { name: "완성 룩 만들기" })
    .getByRole("button", { name: "무료로 만들기" })
    .click();
  await expect(page.getByAltText("완성 룩 사진")).toBeVisible({ timeout: 20_000 });
  const lines = (await worn(page).innerText()).split("\n").filter(Boolean);
  // 견본 코디는 옷이 여러 벌이다. 제목 한 줄과 옷마다 이름, 옷장 칸이 있다.
  expect(lines.length).toBeGreaterThan(4);
  return lines;
}

/** 홈 종 버튼으로 알림 목록을 열고 완성 룩 알림을 누른다 */
async function openFromNotifications(page: Page) {
  await page.getByRole("tab", { name: "홈" }).click();
  await page.getByRole("button", { name: "알림", exact: true }).click();
  await page
    .getByLabel("알림 목록")
    .getByRole("button", { name: /완성 룩을 만들었어요/ })
    .click();
  await expect(page.getByAltText("완성 룩 사진")).toBeVisible();
}

const wornLines = async (page: Page) => (await worn(page).innerText()).split("\n").filter(Boolean);

test("R1: 룩북에 저장한 완성 룩을 알림에서 다시 열면 저장한 상태와 입은 옷이 그대로이고, 뒤로 가도 확인 시트가 뜨지 않는다", async ({
  page,
}) => {
  const before = await makeLook(page);
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(saved(page)).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  await openFromNotifications(page);
  await expect(saved(page)).toBeVisible();
  await expect(saved(page)).toBeDisabled();
  expect(await wornLines(page)).toEqual(before);
  await page.screenshot({ path: `${EVIDENCE}/R1-reopened-saved.png` });

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByRole("heading", { name: "알림", exact: true, level: 1 })).toBeVisible();
  await expect(leaveSheet(page)).toHaveCount(0);
});

test("R2: 저장하지 않고 로그아웃했다가 다시 로그인해 알림에서 열면 입은 옷이 보이고, 저장한 룩에도 남는다", async ({
  page,
}) => {
  const before = await makeLook(page);
  await page.getByRole("button", { name: "뒤로" }).click();
  await leaveSheet(page).getByRole("button", { name: "나가기" }).click();

  await page.getByRole("tab", { name: "마이" }).click();
  await page.getByRole("button", { name: "설정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page
    .getByRole("dialog", { name: "로그아웃할까요?" })
    .getByRole("button", { name: "로그아웃" })
    .click();
  await expect(page.getByRole("alert")).toContainText("로그아웃했어요");
  const subject = await page.evaluate(() => localStorage.getItem("nuno.dev-subject") ?? "");
  const login = await page.request.post(`${API_URL}/v1/dev/login`, { data: { subject } });
  expect(login.ok()).toBe(true);
  const { token } = (await login.json()) as { token: string };
  await page.evaluate((value) => localStorage.setItem("nuno.session-token", value), token);
  await page.goto("/");

  await openFromNotifications(page);
  await expect(page.getByRole("button", { name: "룩북에 저장", exact: true })).toBeVisible();
  expect(await wornLines(page)).toEqual(before);
  await page.getByRole("button", { name: "룩북에 저장", exact: true }).click();
  await expect(saved(page)).toBeVisible();

  const response = await page.request.get(`${API_URL}/v1/looks`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const { looks } = (await response.json()) as { looks: { wornItems: { name: string }[] }[] };
  expect(looks).toHaveLength(1);
  const names = looks[0]?.wornItems.map((item) => item.name) ?? [];
  expect(before[0]).toBe(`입은 옷 ${names.length}벌`);
  for (const name of names) expect(before).toContain(name);

  // 룩북 크게 보기에도 입은 옷 수가 그대로 나온다.
  await page.getByRole("alert").getByRole("button", { name: "룩북에서 보기" }).click();
  await expect(
    page.getByRole("button", { name: `입은 옷 ${names.length}벌 보기` }).first(),
  ).toBeVisible();
  await page.screenshot({ path: `${EVIDENCE}/R2-lookbook-worn.png` });
});
