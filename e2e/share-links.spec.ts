import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { API_URL, keepResult, makeResult, saveLooks, signInWithGold } from "./server-looks";

// 기대값은 로드맵 T9 DoD D1, D4, D26, D27 과 plan_T9 「화면 테스트 시나리오」, 설계 결정 21~26, 결정 K22 다.
// 시험마다 새 브라우저 컨텍스트라 기기 표 share_notice 가 비어 있다. 안내를 이미 본 상태가 필요하면 먼저 「알겠어요」 를 누른다.
test.use({ viewport: { width: 390, height: 844 } });

const EVIDENCE = "docs/plans/evidence/T9";
const ADMIN_URL = `postgres://postgres:nuno-local@localhost:${process.env.NUNO_DB_PORT ?? 54329}/nuno_e2e`;
const COAT = { key: "w21", name: "그레이 더블 울 하프코트", category: "outer" };

const shot = (page: Page, name: string) => page.screenshot({ path: `${EVIDENCE}/${name}.png` });

function ops(...args: string[]): string {
  return execFileSync("pnpm", ["--filter", "api", "ops", ...args], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_ADMIN_URL: ADMIN_URL },
  });
}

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
      "-c",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
}

/** 콘솔 오류와 페이지 오류를 모은다. 시험 끝에 0개여야 한다 */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const shareButton = (page: Page) =>
  page.getByRole("button", { name: "공유 링크 만들기", exact: true });
const noticeHeading = (page: Page) =>
  page.getByRole("heading", { name: /링크를 만들기 전에\s*꼭 알아 두세요/ });
const makeHeading = (page: Page) =>
  page.getByRole("heading", { name: "공유 링크 만들기", level: 1 });
const confirmSheet = (page: Page) => page.getByRole("dialog", { name: "링크를 만들까요?" });
const linkCount = (lookId: string) =>
  Number(sql(`SELECT count(*) FROM share_links WHERE look_id = '${lookId}'`));

/** 저장한 룩 하나를 룩북 크게 보기로 연다 */
async function openSavedLook(page: Page, lookId: string) {
  await page.goto(`/lookbook/all?look=${lookId}`);
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await expect(page.getByRole("button", { name: "다른 룩북에 추가" })).toBeVisible();
}

test("D27: 처음 「공유 링크 만들기」 를 누르면 「링크를 만들기 전에 꼭 알아 두세요」 가 먼저 열리고, 뒤로 나가 다시 누르면 「공유 링크 만들기」 화면이 바로 열린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const [lookId] = await saveLooks(page, token, [COAT]);
  await openSavedLook(page, lookId!);

  await expect(shareButton(page)).toBeEnabled();
  await shareButton(page).click();
  await expect(noticeHeading(page)).toBeVisible();
  const items = page.getByRole("list", { name: "공유 전 안내" }).getByRole("listitem");
  await expect(items).toHaveCount(4);
  await expect(items.getByText("링크는 7일 뒤 자동으로 만료돼요", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "알겠어요" })).toBeVisible();
  await shot(page, "d27-share-notice");

  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await shareButton(page).click();
  await expect(makeHeading(page)).toBeVisible();
  await expect(noticeHeading(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("D1: 안내에서 「알겠어요」 를 누르면 「공유 링크 만들기」 화면이 열리고, 「링크 만료일」 은 「7일」 이 골라져 있으며 「내 트윈에 대보기」, 「내 프로필로 가기」 토글은 없다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const [lookId] = await saveLooks(page, token, [COAT]);
  await openSavedLook(page, lookId!);

  await shareButton(page).click();
  await page.getByRole("button", { name: "알겠어요" }).click();
  await expect(makeHeading(page)).toBeVisible();
  const expiry = page.getByRole("radiogroup", { name: "링크 만료일" });
  await expect(expiry.getByRole("radio")).toHaveCount(3);
  await expect(expiry.getByRole("radio", { name: "7일" })).toHaveAttribute("aria-checked", "true");
  await expect(expiry.getByRole("radio", { name: "1일" })).toHaveAttribute("aria-checked", "false");
  await expect(expiry.getByRole("radio", { name: "30일" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(
    page.getByText("이 링크로는 이 룩 1장만 볼 수 있어요.", { exact: false }),
  ).toBeVisible();
  // 뒤에 남은 룩북 화면에도 같은 이름이 있어 보이는 것만 본다.
  await expect(page.getByText(COAT.name).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("내 트윈에 대보기")).toHaveCount(0);
  await expect(page.getByText("내 프로필로 가기")).toHaveCount(0);
  await expect(page.getByRole("switch")).toHaveCount(0);
  await shot(page, "d1-share-make");

  // 「알겠어요」 로 바꿔 왔으므로 뒤로 가면 룩북 크게 보기다. 다시 누르면 안내 없이 바로 열린다.
  await page.getByRole("button", { name: "뒤로" }).click();
  await shareButton(page).click();
  await expect(makeHeading(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("D4: 「7일」 로 「링크 만들기」 를 누르면 「링크를 만들까요?」 가 뜨고, 「취소」 는 시트만 닫으며, 「만들고 복사하기」 는 링크 하나를 만들어 복사하고 「링크를 복사했어요. 7일 뒤 만료돼요」 를 띄운다", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  const [lookId] = await saveLooks(page, token, [COAT]);
  await openSavedLook(page, lookId!);
  await shareButton(page).click();
  await page.getByRole("button", { name: "알겠어요" }).click();
  await expect(makeHeading(page)).toBeVisible();

  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  const sheet = confirmSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(/7일 뒤 자동으로 만료돼요\.$/)).toBeVisible();
  await shot(page, "d4-share-confirm");
  await sheet.getByRole("button", { name: "취소" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(makeHeading(page)).toBeVisible();
  expect(linkCount(lookId!)).toBe(0);

  // 같은 틱에 세 번 눌러도 시트를 열 때 만든 요청 ID 하나라 링크는 1개다.
  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  await sheet.getByRole("button", { name: "만들고 복사하기" }).click({ clickCount: 3 });
  await expect(
    page.getByRole("alert").filter({ hasText: "링크를 복사했어요. 7일 뒤 만료돼요" }),
  ).toBeVisible();
  await shot(page, "d4-share-copied");
  await expect(sheet).toHaveCount(0);

  const copied = await page.evaluate<string>("navigator.clipboard.readText()");
  expect(copied).toMatch(new RegExp(`^${API_URL}/l/[A-Za-z0-9_-]+$`));
  const linkToken = copied.split("/l/")[1];
  expect(linkCount(lookId!)).toBe(1);
  expect(
    sql(
      `SELECT expires_at - created_at = interval '7 days' FROM share_links WHERE token = '${linkToken}' AND look_id = '${lookId}'`,
    ),
  ).toBe("t");
  expect(errors).toEqual([]);
});

test("완성 룩 결과 화면: 저장 전에는 「공유 링크 만들기」 를 누를 수 없고 「내 룩북에 저장하면 링크를 만들 수 있어요」 가 보이며, 저장하면 눌러 안내 화면이 열린다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  await page.goto(`/generate/${jobId}`);
  await expect(page.getByRole("img", { name: "완성 룩 사진" }).first()).toBeVisible();

  await expect(shareButton(page)).toBeDisabled();
  await expect(page.getByText("내 룩북에 저장하면 링크를 만들 수 있어요")).toBeVisible();
  await shot(page, "d-result-share-before-save");

  await page.getByRole("button", { name: "내 룩북에 저장" }).click();
  await expect(page.getByRole("button", { name: "룩북에 저장했어요" })).toBeVisible();
  await expect(shareButton(page)).toBeEnabled();
  await expect(page.getByText("내 룩북에 저장하면 링크를 만들 수 있어요")).toHaveCount(0);
  await shareButton(page).click();
  await expect(noticeHeading(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("D26: 「공유 링크 만들기」 스위치를 끄면 룩북 크게 보기의 버튼을 누를 수 없고 「지금은 공유 링크를 만들 수 없어요」 가 보이며, 만들기 API 를 바로 불러도 503 switch_off 다", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 4);
  const jobId = await makeResult(page, token, COAT);
  const lookId = await keepResult(page, token, jobId, COAT);
  try {
    expect(ops("switch", "create_share_link", "off", "--reason", "e2e D26")).toContain(
      "create_share_link",
    );
    await openSavedLook(page, lookId);
    await expect(shareButton(page)).toBeDisabled();
    await expect(page.getByText("지금은 공유 링크를 만들 수 없어요")).toBeVisible();
    await shot(page, "d26-share-switch-off");

    const response = await page.request.post(`${API_URL}/v1/share-links`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { lookId, expiresInDays: 7, clientRequestId: crypto.randomUUID() },
    });
    expect(response.status()).toBe(503);
    expect(await response.json()).toEqual({ error: "switch_off" });
    expect(linkCount(lookId)).toBe(0);
  } finally {
    ops("switch", "create_share_link", "on", "--reason", "e2e D26 되돌리기");
  }
  await page.reload();
  await expect(shareButton(page)).toBeEnabled();
  expect(errors).toEqual([]);
});

test("만들기 거절: 신고로 숨긴 결과가 있는 계정이 「만들고 복사하기」 를 누르면 「이 룩은 공유 링크를 만들 수 없어요」 를 띄우고 시트와 「공유 링크 만들기」 화면을 닫으며, 세션이 끊긴 기기는 「로그아웃됐어요」 와 함께 마이로 간다", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const token = await signInWithGold(page, 8);
  const [lookId, hiddenLookId] = await saveLooks(page, token, [COAT, COAT]);
  await openSavedLook(page, lookId!);
  await shareButton(page).click();
  await page.getByRole("button", { name: "알겠어요" }).click();
  await expect(makeHeading(page)).toBeVisible();

  // 다른 결과 하나가 신고로 숨겨지면 서버는 403 report_blocked 를 준다. 다시 보내도 같은 거절이다.
  sql(
    `UPDATE generation_results SET hidden_at = now(), hidden_reason = 'report' WHERE id = (SELECT result_id FROM looks WHERE id = '${hiddenLookId}')`,
  );
  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  const sheet = confirmSheet(page);
  await sheet.getByRole("button", { name: "만들고 복사하기" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "이 룩은 공유 링크를 만들 수 없어요" }),
  ).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(makeHeading(page)).toHaveCount(0);
  await expect(page.getByTestId("lookbook-book")).toBeVisible();
  await shot(page, "d-share-rejected");
  expect(linkCount(lookId!)).toBe(0);

  // 세션을 서버에서 끊으면 401 이다. 기기 세션을 지우고 마이로 간다.
  sql(
    `UPDATE generation_results SET hidden_at = NULL, hidden_reason = NULL WHERE id = (SELECT result_id FROM looks WHERE id = '${hiddenLookId}')`,
  );
  await shareButton(page).click();
  await expect(makeHeading(page)).toBeVisible();
  sql(
    `UPDATE auth_sessions SET revoked_at = now() WHERE user_id = (SELECT user_id FROM looks WHERE id = '${lookId}')`,
  );
  await page.getByRole("button", { name: "링크 만들기", exact: true }).click();
  await sheet.getByRole("button", { name: "만들고 복사하기" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "로그아웃됐어요. 다시 로그인한 뒤 공유 링크를 만들어 주세요" }),
  ).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/my$/);
  await shot(page, "d-share-signed-out");
  expect(linkCount(lookId!)).toBe(0);
  // 브라우저는 일부러 낸 만들기 거절 두 번(403, 401)을 자원 오류로 적는다. 그 밖의 콘솔 오류는 없어야 한다.
  const induced = /^Failed to load resource: the server responded with a status of (403|401) /;
  expect(errors.filter((message) => induced.test(message))).toHaveLength(2);
  expect(errors.filter((message) => !induced.test(message))).toEqual([]);
});
